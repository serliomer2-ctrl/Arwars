// AR modu: telefonun arka kamerası + göğse takılan ArUco marker ile gerçek dünyada lazer-tag.
(() => {
  'use strict';
  const G = window.LaserGame, AR = G.AR;
  const $ = (id) => document.getElementById(id);
  const RED = '#ff3b5c', BLUE = '#3bb4ff', FRIEND = '#2bff88';
  const idToVest = new Map(AR.IDS.map((id, i) => [id, i + 1]));
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const teamName = (t) => (t === 'red' ? 'Kırmızı' : 'Mavi');
  const teamCol = (t) => (t === 'red' ? RED : BLUE);

  const video = $('arVideo'), cv = $('arCv'), ctx = cv.getContext('2d');
  const proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });
  let net = null, leave = null, sfx = null, audio = null, myId = null, code = '';
  let roster = new Map(), st = null, endInfo = null;
  const me = { hp: AR.HP, alive: true, ammo: AR.AMMO, reloading: false, prot: false, rs: 0 };
  let localAmmo = AR.AMMO, stream = null, detector = null, running = false, wakeLock = null;
  let markers = [], lastDetect = 0, beams = [], hitFx = 0, firing = false, fireIv = null, lastShot = 0;
  let W = 0, H = 0, DPR = 1;

  // ---------- Yaşam döngüsü ----------
  function start(o) {
    net = o.net; leave = o.leave; sfx = o.sfx; audio = o.audio;
    myId = o.welcome.id; code = o.welcome.code;
    roster = new Map(); st = null; endInfo = null; markers = []; beams = [];
    Object.assign(me, { hp: AR.HP, alive: true, ammo: AR.AMMO, reloading: false, prot: true, rs: 0 });
    localAmmo = AR.AMMO;
    detector = detector || (window.AR && new window.AR.Detector());
    $('ar').classList.remove('hidden');
    $('arCode').textContent = code;
    $('arPanel').classList.add('hidden');
    running = true;
    resize();
    startCamera();
    try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { wakeLock = l; }).catch(() => { }); } catch { }
    requestAnimationFrame(loop);
  }

  function stop() {
    running = false; stopFire();
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    video.srcObject = null;
    if (wakeLock) { wakeLock.release().catch(() => { }); wakeLock = null; }
    $('ar').classList.add('hidden');
  }

  function showMsg(html) { const m = $('arMsg'); m.innerHTML = html; m.classList.toggle('hidden', !html); }

  async function startCamera() {
    showMsg('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return showMsg('Kamera kullanılamıyor.<small>Sayfayı HTTPS ile (ör. GitHub Pages adresinden) aç.</small>');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (!running) { stream.getTracks().forEach(t => t.stop()); stream = null; return; }
      video.srcObject = stream;
      await video.play().catch(() => { });
    } catch (e) {
      showMsg('Kameraya izin verilmedi.<small>Tarayıcı ayarlarından kamera iznini aç, sonra tekrar dene.</small><button id="arRetry">Tekrar dene</button>');
      $('arRetry').onclick = startCamera;
    }
  }

  function resize() {
    DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
  }
  addEventListener('resize', () => { if (running) resize(); });

  // ---------- Marker tespiti ----------
  function detect() {
    if (!detector || video.readyState < 2 || !video.videoWidth) return [];
    const vw = video.videoWidth, vh = video.videoHeight;
    const k = Math.min(1, 720 / Math.max(vw, vh));
    const pw = Math.round(vw * k), ph = Math.round(vh * k);
    if (proc.width !== pw || proc.height !== ph) { proc.width = pw; proc.height = ph; }
    pctx.drawImage(video, 0, 0, pw, ph);
    let found;
    try { found = detector.detect(pctx.getImageData(0, 0, pw, ph)); } catch { return []; }
    // video ekrana object-fit: cover ile yerleşiyor → koordinatları ekran pikseline çevir
    const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
    const out = [];
    for (const m of found) {
      const vest = idToVest.get(m.id);
      if (!vest) continue;
      const pts = m.corners.map(c => ({ x: c.x / k * s + ox, y: c.y / k * s + oy }));
      const cx = pts.reduce((a, p) => a + p.x, 0) / 4, cy = pts.reduce((a, p) => a + p.y, 0) / 4;
      const size = Math.max(Math.hypot(pts[0].x - pts[2].x, pts[0].y - pts[2].y), Math.hypot(pts[1].x - pts[3].x, pts[1].y - pts[3].y)) / Math.SQRT2;
      out.push({ vest, pts, cx, cy, size });
    }
    return out;
  }

  const playerByVest = (v) => { for (const p of roster.values()) if (p.vest === v) return p; return null; };

  // Nişangâh hedefin üstünde mi? Marker'ın etrafında gövde payı bırak (yardımcı nişan).
  function targetAt(list) {
    const x = W / 2, y = H / 2;
    let best = null, bd = Infinity;
    for (const m of list) {
      if (playerByVest(m.vest) && playerByVest(m.vest).id === myId) continue;
      const dx = Math.abs(x - m.cx), dy = y - m.cy;
      // marker göğüste: yanlara 1.3, yukarı (baş) 1.8, aşağı 2.2 marker boyu pay
      const inside = dx < m.size * 1.3 && dy > -m.size * 1.8 && dy < m.size * 2.2;
      const d = Math.hypot(dx, dy);
      if (inside && d < bd) { bd = d; best = m; }
    }
    return best;
  }

  // ---------- Ateş ----------
  function fire() {
    const now = performance.now();
    if (!st || st.ph !== 'play' || now - lastShot < AR.CD * 1000 - 20) return;
    if (!me.alive) return;
    if (me.reloading || localAmmo <= 0) { if (localAmmo <= 0 && !me.reloading) reload(); return; }
    lastShot = now;
    markers = detect(); lastDetect = now;
    const t = targetAt(markers);
    net.send({ t: 'shot', target: t ? t.vest : 0 });
    localAmmo--;
    sfx.zap(1);
    beams.push({ born: now, x: W / 2, y: H / 2 });
    try { navigator.vibrate && navigator.vibrate(15); } catch { }
  }
  function reload() { if (me.alive && !me.reloading && localAmmo < AR.AMMO) { net.send({ t: 'reload' }); me.reloading = true; sfx.pick(); } }
  function startFire(e) { if (e) e.preventDefault(); audio(); firing = true; fire(); clearInterval(fireIv); fireIv = setInterval(() => { if (firing) fire(); }, AR.CD * 1000); }
  function stopFire() { firing = false; clearInterval(fireIv); }

  const fb = $('arFire');
  fb.addEventListener('pointerdown', startFire);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => fb.addEventListener(ev, stopFire));
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); audio(); fire(); });
  $('arReload').onclick = reload;
  addEventListener('keydown', (e) => {
    if (!running || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); startFire(); }
    if (e.code === 'KeyR') reload();
  });
  addEventListener('keyup', (e) => { if (running && e.code === 'Space') stopFire(); });

  // ---------- Ayarlar paneli ----------
  const vestSel = $('arVest');
  for (let v = 1; v <= AR.MAX; v++) vestSel.add(new Option('Yelek #' + v, v));
  vestSel.onchange = () => { net.send({ t: 'vest', vest: +vestSel.value }); try { localStorage.setItem('lazer_vest', vestSel.value); } catch { } };
  $('arMenu').onclick = () => { $('arPanel').classList.remove('hidden'); renderPanel(); };
  $('arClose').onclick = () => $('arPanel').classList.add('hidden');
  $('arExit').onclick = () => leave('');
  $('arRed').onclick = () => net.send({ t: 'team', team: 'red' });
  $('arBlue').onclick = () => net.send({ t: 'team', team: 'blue' });

  function renderPanel() {
    const mine = roster.get(myId);
    if (!mine) return;
    $('arRed').classList.toggle('on', mine.team === 'red');
    $('arBlue').classList.toggle('on', mine.team === 'blue');
    vestSel.value = String(mine.vest);
    const used = new Set([...roster.values()].filter(p => p.id !== myId).map(p => p.vest));
    for (const o of vestSel.options) o.disabled = used.has(+o.value);
    const mc = $('arMyMarker').getContext('2d');
    mc.fillStyle = '#fff'; mc.fillRect(0, 0, 120, 120);
    if (mine.vest) G.drawMarker(mc, mine.vest, 18, 18, 84);
    const list = [...roster.values()].sort((a, b) => a.team.localeCompare(b.team) || b.k - a.k);
    $('arList').innerHTML = '<tr><th>Oyuncu</th><th>Yelek</th><th>V</th><th>E</th></tr>' + list.map(p =>
      `<tr class="${p.id === myId ? 'me' : ''}"><td class="${p.team}">${esc(p.name)}</td><td>#${p.vest}</td><td>${p.k}</td><td>${p.d}</td></tr>`).join('');
  }

  // ---------- Ağ mesajları ----------
  function addFeed(html) {
    const d = document.createElement('div'); d.innerHTML = html;
    const f = $('arFeed'); f.prepend(d);
    while (f.children.length > 4) f.lastChild.remove();
    setTimeout(() => d.remove(), 4000);
  }
  function flash() { const f = $('arFx'); f.classList.remove('hit'); void f.offsetWidth; f.classList.add('hit'); }

  function onMsg(m) {
    if (m.t === 'roster') {
      roster = new Map(m.list.map(p => [p.id, p]));
      const mine = roster.get(myId);
      if (mine) $('arInfo').innerHTML = `<b class="${mine.team}">${esc(mine.name)}</b> · ${teamName(mine.team)} · Yelek #${mine.vest}<br><span>Oda kodu: <b>${esc(code)}</b> · ${roster.size} oyuncu</span>`;
      if (!$('arPanel').classList.contains('hidden')) renderPanel();
    } else if (m.t === 'as') {
      st = m;
      const r = m.p.find(x => x[0] === myId);
      if (r) {
        const wasAlive = me.alive, wasReload = me.reloading;
        me.hp = r[1]; me.alive = !!r[2]; me.prot = !!r[3]; me.ammo = r[4]; me.reloading = !!r[5]; me.rs = r[6];
        if (wasReload && !me.reloading) localAmmo = me.ammo;
        if (me.ammo > localAmmo || !wasAlive) localAmmo = me.ammo;
        if (performance.now() - lastShot > 600) localAmmo = me.ammo;
      }
      for (const e of m.e) {
        const a = roster.get(e.a), v = roster.get(e.v);
        if (e.k === 'hit') {
          if (e.v === myId) { sfx.hit(); flash(); try { navigator.vibrate && navigator.vibrate(120); } catch { } }
          if (e.a === myId) { sfx.marker(); hitFx = 1; }
        } else if (e.k === 'kill') {
          addFeed(`<span class="${a ? a.team : ''}">${esc(a ? a.name : '?')}</span> ⚡ <span class="${v ? v.team : ''}">${esc(v ? v.name : '?')}</span>`);
          if (e.v === myId) { sfx.die(); flash(); try { navigator.vibrate && navigator.vibrate([200, 80, 300]); } catch { } }
          if (e.a === myId) { sfx.kill(); hitFx = 1; }
        }
      }
    } else if (m.t === 'end') {
      endInfo = m; sfx.kill();
    } else if (m.t === 'start') {
      endInfo = null; localAmmo = AR.AMMO;
    } else if (m.t === 'error') leave(m.msg);
  }

  // ---------- Çizim döngüsü ----------
  const cache = {};
  const set = (id, v, html) => { if (cache[id] !== v) { cache[id] = v; $(id)[html ? 'innerHTML' : 'textContent'] = v; } };

  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (now - lastDetect > 100) { markers = detect(); lastDetect = now; }
    hitFx = Math.max(0, hitFx - 0.06);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const target = me.alive ? targetAt(markers) : null;
    const tp = target && playerByVest(target.vest);
    const mine = roster.get(myId);
    const tEnemy = tp && mine && tp.team !== mine.team;

    // tespit edilen oyuncular
    const alive = new Map(st ? st.p.map(r => [r[0], r]) : []);
    for (const m of markers) {
      const p = playerByVest(m.vest);
      const col = !p ? '#888' : mine && p.team === mine.team ? FRIEND : teamCol(p.team);
      ctx.strokeStyle = col; ctx.lineWidth = m === target ? 5 : 3;
      ctx.beginPath(); m.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.stroke();
      if (!p) continue;
      const r = alive.get(p.id);
      const top = Math.min(...m.pts.map(q => q.y)) - 12;
      ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)';
      const label = (r && !r[2] ? '💀 ' : '') + p.name;
      ctx.strokeText(label, m.cx, top - 10); ctx.fillStyle = col; ctx.fillText(label, m.cx, top - 10);
      if (r) {
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(m.cx - 30, top - 4, 60, 6);
        ctx.fillStyle = r[1] > 50 ? FRIEND : r[1] > 25 ? '#ffcf5c' : RED; ctx.fillRect(m.cx - 30, top - 4, 60 * r[1] / AR.HP, 6);
      }
    }

    // lazer ışınları
    beams = beams.filter(b => now - b.born < 160);
    const col = mine ? teamCol(mine.team) : RED;
    for (const b of beams) {
      const al = 1 - (now - b.born) / 160;
      for (const sx of [W * 0.18, W * 0.82]) {
        ctx.globalAlpha = al * 0.35; ctx.strokeStyle = col; ctx.lineWidth = 16;
        ctx.beginPath(); ctx.moveTo(sx, H + 10); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.globalAlpha = al; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(sx, H + 10); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // nişangâh
    const cross = $('arCross');
    cross.className = (tEnemy ? 'enemy' : tp ? 'friend' : '') + (hitFx > 0 ? ' hitm' : '');
    set('arTarget', tp ? (tEnemy ? '🎯 ' + tp.name : '🤝 ' + tp.name + ' (takım arkadaşı)') : '');

    // HUD
    if (st) {
      set('arR', String(st.sc[0])); set('arB', String(st.sc[1]));
      set('arTime', Math.floor(st.tl / 60) + ':' + String(st.tl % 60).padStart(2, '0'));
    }
    $('arHp').style.width = (me.hp / AR.HP * 100) + '%';
    set('arAmmo', me.reloading ? 'Şarjör değişiyor…' : '⚡'.repeat(Math.max(0, localAmmo)) + '<span>' + '·'.repeat(Math.max(0, AR.AMMO - localAmmo)) + '</span>', true);
    let dead = '';
    if (endInfo) {
      const w = endInfo.winner;
      dead = (w === 'draw' ? 'Berabere!' : `<span class="${w}">${teamName(w).toUpperCase()} KAZANDI</span>`) +
        `<small>${endInfo.score[0]} — ${endInfo.score[1]} · yeni maç birazdan</small>`;
    } else if (!me.alive) dead = `Elendin<small>${me.rs} sn sonra oyuna dönüyorsun</small>`;
    else if (me.prot) dead = '<small class="prot">🛡️ Koruma aktif</small>';
    set('arDead', dead, true);
    $('arDead').classList.toggle('hidden', !dead);
    $('arDead').classList.toggle('soft', !!dead && me.alive && !endInfo);
    video.classList.toggle('dead', !me.alive);
  }

  window.ARMode = { start, stop, onMsg, _detect: detect };
})();
