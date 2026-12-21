// AR modu: telefonun arka kamerasıyla gerçek dünyada lazer-tag.
// Oyuncular şu yollardan biriyle tanınır (odayı kuran seçer):
//   both  : yüz + kıyafet (önce yüz, görünmüyorsa kıyafet)
//   face  : sadece yüz
//   cloth : sadece kıyafet rengi
//   marker: göğse takılan basılı yelek marker'ı
(() => {
  'use strict';
  const G = window.LaserGame, AR = G.AR;
  const $ = (id) => document.getElementById(id);
  const RED = '#ff3b5c', BLUE = '#3bb4ff', FRIEND = '#2bff88';
  const idToVest = new Map(AR.IDS.map((id, i) => [id, i + 1]));
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const teamName = (t) => (t === 'red' ? 'Kırmızı' : 'Mavi');
  const teamCol = (t) => (t === 'red' ? RED : BLUE);
  const MODE_NAMES = { both: 'Yüz + kıyafet', face: 'Sadece yüz', cloth: 'Sadece kıyafet', marker: 'Yelek marker' };
  const needOf = (m) => ({ face: m === 'both' || m === 'face', cloth: m === 'both' || m === 'cloth' });

  const video = $('arVideo'), cv = $('arCv'), ctx = cv.getContext('2d');
  const proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });
  let net = null, leave = null, sfx = null, audio = null, myId = null, code = '';
  let roster = new Map(), ids = new Map(), st = null, endInfo = null, idMode = 'marker', hostId = null;
  const me = { hp: AR.HP, alive: true, ammo: AR.AMMO, reloading: false, prot: false, rs: 0 };
  let localAmmo = AR.AMMO, stream = null, facing = 'environment', detector = null, running = false, wakeLock = null;
  let markers = [], lastDetect = 0, people = [], peopleAt = 0, recogBusy = false, recogReady = false, enrolling = false, skipped = false;
  let beams = [], hitFx = 0, firing = false, fireIv = null, lastShot = 0, missMsgUntil = 0;
  let W = 0, H = 0, DPR = 1, session = 0;

  // ---------- Yaşam döngüsü ----------
  function start(o) {
    net = o.net; leave = o.leave; sfx = o.sfx; audio = o.audio;
    myId = o.welcome.id; code = o.welcome.code; idMode = o.welcome.idMode || 'marker';
    hostId = o.welcome.host ? myId : null;
    roster = new Map(); ids = new Map(); st = null; endInfo = null; markers = []; people = []; beams = [];
    Object.assign(me, { hp: AR.HP, alive: true, ammo: AR.AMMO, reloading: false, prot: true, rs: 0 });
    localAmmo = AR.AMMO; enrolling = false; skipped = false; recogReady = false; session++;
    detector = detector || (window.AR && new window.AR.Detector());
    $('ar').classList.remove('hidden');
    $('arCode').textContent = code;
    $('arPanel').classList.add('hidden'); $('arEnroll').classList.add('hidden');
    running = true;
    resize();
    startCamera('environment').then(() => prepareMode());
    try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => { wakeLock = l; }).catch(() => { }); } catch { }
    requestAnimationFrame(loop);
  }

  function stop() {
    running = false; stopFire(); session++;
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    video.srcObject = null;
    if (wakeLock) { wakeLock.release().catch(() => { }); wakeLock = null; }
    $('ar').classList.add('hidden');
  }

  function showMsg(html) { const m = $('arMsg'); m.innerHTML = html; m.classList.toggle('hidden', !html); }

  async function startCamera(face) {
    facing = face;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showMsg('Kamera kullanılamıyor.<small>Sayfayı HTTPS ile (ör. GitHub Pages adresinden) aç.</small>');
      return false;
    }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: face }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (!running) { s.getTracks().forEach(t => t.stop()); return false; }
      stream = s;
      video.srcObject = stream;
      video.classList.toggle('mirror', face === 'user');
      await video.play().catch(() => { });
      return true;
    } catch (e) {
      showMsg('Kameraya izin verilmedi.<small>Tarayıcı ayarlarından kamera iznini aç, sonra tekrar dene.</small><button id="arRetry">Tekrar dene</button>');
      $('arRetry').onclick = () => { showMsg(''); startCamera(face); };
      return false;
    }
  }

  function resize() {
    DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
  }
  addEventListener('resize', () => { if (running) resize(); });

  // Tanıma yöntemine göre modelleri yükle ve gerekiyorsa oyuncuyu kaydet
  async function prepareMode() {
    const s = session;
    recogReady = false; people = [];
    if (idMode === 'marker') { showMsg(''); return; }
    if (!window.Recog) return showMsg('Tanıma modülü yüklenemedi.');
    try {
      await Recog.load(needOf(idMode), (t) => { if (s === session && t) showMsg(t + '<small>İlk seferde biraz sürebilir.</small>'); });
    } catch (e) {
      if (s === session) showMsg('Yapay zekâ modelleri yüklenemedi.<small>' + esc(e.message || e) + '</small><button id="arRetry">Tekrar dene</button>');
      const b = $('arRetry'); if (b) b.onclick = prepareMode;
      return;
    }
    if (s !== session) return;
    showMsg(''); recogReady = true;
    if (needsEnroll()) openEnroll();
  }
  function needsEnroll() {
    const mine = roster.get(myId);
    if (!mine || idMode === 'marker' || skipped) return false;
    const n = needOf(idMode);
    return (n.face && !mine.rf && !n.cloth) || (n.cloth && !mine.rc && !n.face) || (n.face && n.cloth && !mine.rf && !mine.rc);
  }

  // ---------- Kayıt (kendini tanıtma) ----------
  async function openEnroll() {
    if (enrolling) return;
    enrolling = true; stopFire();
    $('arPanel').classList.add('hidden');
    $('arEnroll').classList.remove('hidden');
    const n = needOf(idMode);
    $('enTitle').textContent = 'Kendini tanıt';
    $('enText').innerHTML = n.face && n.cloth
      ? 'Telefonu kolunu uzatarak tut: <b>yüzün</b> ve <b>tişörtünün üst kısmı</b> görünsün. Ya da bir arkadaşın arka kamerayla seni çeksin.'
      : n.face ? 'Telefonu yüzüne tut, <b>yüzün</b> ekranı doldursun.'
        : 'Bir arkadaşın arka kamerayla seni çeksin ya da aynada kendini çek: <b>üst bedenin</b> görünsün.';
    $('enStatus').textContent = '';
    await startCamera(n.face ? 'user' : 'environment');
  }
  async function doEnroll() {
    const n = needOf(idMode);
    const btn = $('enGo'); btn.disabled = true;
    try {
      const r = await Recog.enroll(video, n, 4, (i, total, main) => {
        $('enStatus').textContent = `Taranıyor ${i}/${total}… ${main ? (main.face ? '🙂 yüz ' : '') + (main.cloth ? '👕 kıyafet' : '') : 'kimse görünmüyor'}`;
      });
      const okFace = !n.face || r.face, okCloth = !n.cloth || r.cloth;
      if ((n.face && n.cloth && !r.face && !r.cloth) || (!(n.face && n.cloth) && (!okFace || !okCloth))) {
        $('enStatus').textContent = n.face && !r.face ? 'Yüz bulunamadı. Işığa dön ve tekrar dene.' : 'Kıyafet görünmüyor. Biraz uzaklaş ve tekrar dene.';
        return;
      }
      net.send({ t: 'ident', face: r.face, cloth: r.cloth });
      $('enStatus').textContent = 'Kaydedildi: ' + [r.face && 'yüz ✓', r.cloth && 'kıyafet ✓'].filter(Boolean).join(', ');
      setTimeout(closeEnroll, 700);
    } finally { btn.disabled = false; }
  }
  async function closeEnroll() {
    enrolling = false;
    $('arEnroll').classList.add('hidden');
    await startCamera('environment');
  }
  $('enGo').onclick = doEnroll;
  $('enFlip').onclick = () => startCamera(facing === 'user' ? 'environment' : 'user');
  $('enSkip').onclick = () => { skipped = true; closeEnroll(); };

  // ---------- Marker tespiti ----------
  function toScreen(vw, vh) {
    const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
    const mirror = facing === 'user';
    return (x, y) => ({ x: mirror ? W - (x * s + ox) : x * s + ox, y: y * s + oy, s });
  }
  function detectMarkers() {
    if (!detector || video.readyState < 2 || !video.videoWidth) return [];
    const vw = video.videoWidth, vh = video.videoHeight;
    const k = Math.min(1, 720 / Math.max(vw, vh));
    const pw = Math.round(vw * k), ph = Math.round(vh * k);
    if (proc.width !== pw || proc.height !== ph) { proc.width = pw; proc.height = ph; }
    pctx.drawImage(video, 0, 0, pw, ph);
    let found;
    try { found = detector.detect(pctx.getImageData(0, 0, pw, ph)); } catch { return []; }
    const map = toScreen(vw, vh), out = [];
    for (const m of found) {
      const vest = idToVest.get(m.id);
      if (!vest) continue;
      const pts = m.corners.map(c => map(c.x / k, c.y / k));
      const cx = pts.reduce((a, p) => a + p.x, 0) / 4, cy = pts.reduce((a, p) => a + p.y, 0) / 4;
      const size = Math.max(Math.hypot(pts[0].x - pts[2].x, pts[0].y - pts[2].y), Math.hypot(pts[1].x - pts[3].x, pts[1].y - pts[3].y)) / Math.SQRT2;
      const p = playerByVest(vest);
      out.push({ pid: p ? p.id : null, pts, cx, cy, size });
    }
    return out;
  }
  const playerByVest = (v) => { for (const p of roster.values()) if (p.vest === v) return p; return null; };

  // ---------- Yüz / kıyafet tanıma ----------
  function runRecog() {
    if (recogBusy || !recogReady || enrolling || video.readyState < 2) return;
    recogBusy = true;
    const s = session, vw = video.videoWidth, vh = video.videoHeight;
    Recog.analyze(video, needOf(idMode)).then((ppl) => {
      if (s !== session) return;
      const map = toScreen(vw, vh), use = needOf(idMode);
      people = ppl.map((p) => {
        const a = map(p.x, p.y), b = map(p.x + p.w, p.y + p.h);
        const who = Recog.identify(p, ids, myId, use);
        return { x: Math.min(a.x, b.x), y: a.y, w: Math.abs(b.x - a.x), h: b.y - a.y, pid: who ? who.id : null, how: who ? who.how : null };
      });
      peopleAt = performance.now();
    }).catch(() => { }).finally(() => { recogBusy = false; });
  }

  // Nişangâhın altındaki hedef (marker ya da kişi kutusu)
  function targetAt() {
    const x = W / 2, y = H / 2;
    if (idMode === 'marker') {
      let best = null, bd = Infinity;
      for (const m of markers) {
        if (m.pid === myId) continue;
        const dx = Math.abs(x - m.cx), dy = y - m.cy;
        // marker göğüste: yanlara 1.3, yukarı (baş) 1.8, aşağı 2.2 marker boyu pay
        const inside = dx < m.size * 1.3 && dy > -m.size * 1.8 && dy < m.size * 2.2;
        const d = Math.hypot(dx, dy);
        if (inside && d < bd) { bd = d; best = m; }
      }
      return best;
    }
    if (performance.now() - peopleAt > 1200) return null;
    let best = null, ba = Infinity;
    for (const p of people) {
      if (p.pid === myId) continue;
      if (x > p.x + p.w * 0.12 && x < p.x + p.w * 0.88 && y > p.y && y < p.y + p.h && p.w * p.h < ba) { ba = p.w * p.h; best = p; }
    }
    return best;
  }

  // ---------- Ateş ----------
  function fire() {
    const now = performance.now();
    if (enrolling || !st || st.ph !== 'play' || now - lastShot < AR.CD * 1000 - 20) return;
    if (!me.alive) return;
    if (me.reloading || localAmmo <= 0) { if (localAmmo <= 0 && !me.reloading) reload(); return; }
    lastShot = now;
    if (idMode === 'marker') { markers = detectMarkers(); lastDetect = now; }
    const t = targetAt();
    if (idMode === 'marker') net.send({ t: 'shot', target: t && t.pid ? roster.get(t.pid).vest : 0 });
    else {
      net.send({ t: 'shot', tid: t && t.pid ? t.pid : 0 });
      if (t && !t.pid) missMsgUntil = now + 900;
    }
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
  const vestSel = $('arVest'), modeSel = $('arMode');
  for (let v = 1; v <= AR.MAX; v++) vestSel.add(new Option('Yelek #' + v, v));
  for (const m of AR.MODES) modeSel.add(new Option(MODE_NAMES[m], m));
  vestSel.onchange = () => { net.send({ t: 'vest', vest: +vestSel.value }); try { localStorage.setItem('lazer_vest', vestSel.value); } catch { } };
  modeSel.onchange = () => net.send({ t: 'idmode', idMode: modeSel.value });
  $('arMenu').onclick = () => { $('arPanel').classList.remove('hidden'); renderPanel(); };
  $('arClose').onclick = () => $('arPanel').classList.add('hidden');
  $('arExit').onclick = () => leave('');
  $('arRed').onclick = () => net.send({ t: 'team', team: 'red' });
  $('arBlue').onclick = () => net.send({ t: 'team', team: 'blue' });
  $('arReenroll').onclick = () => { if (recogReady) { skipped = false; openEnroll(); } };

  function renderPanel() {
    const mine = roster.get(myId);
    if (!mine) return;
    $('arRed').classList.toggle('on', mine.team === 'red');
    $('arBlue').classList.toggle('on', mine.team === 'blue');
    modeSel.value = idMode; modeSel.disabled = hostId !== myId;
    $('arModeNote').textContent = hostId === myId ? 'Sadece sen (oda sahibi) değiştirebilirsin.' : 'Yöntemi oda sahibi seçer.';
    const marker = idMode === 'marker';
    $('arVestRow').classList.toggle('hidden', !marker);
    $('arReenroll').classList.toggle('hidden', marker);
    vestSel.value = String(mine.vest);
    const used = new Set([...roster.values()].filter(p => p.id !== myId).map(p => p.vest));
    for (const o of vestSel.options) o.disabled = used.has(+o.value);
    const mc = $('arMyMarker').getContext('2d');
    mc.fillStyle = '#fff'; mc.fillRect(0, 0, 120, 120);
    if (mine.vest) G.drawMarker(mc, mine.vest, 18, 18, 84);
    const n = needOf(idMode);
    const reg = (p) => marker ? '#' + p.vest : (n.face ? (p.rf ? '🙂' : '·') : '') + (n.cloth ? (p.rc ? '👕' : '·') : '') + (!p.rf && !p.rc ? ' ⚠️' : '');
    const list = [...roster.values()].sort((a, b) => a.team.localeCompare(b.team) || b.k - a.k);
    $('arList').innerHTML = `<tr><th>Oyuncu</th><th>${marker ? 'Yelek' : 'Kayıt'}</th><th>V</th><th>E</th></tr>` + list.map(p =>
      `<tr class="${p.id === myId ? 'me' : ''}"><td class="${p.team}">${esc(p.name)}</td><td>${reg(p)}</td><td>${p.k}</td><td>${p.d}</td></tr>`).join('');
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
      hostId = m.host;
      if (m.idMode && m.idMode !== idMode) {
        idMode = m.idMode; skipped = false;
        addFeed('Tanıma yöntemi: <b>' + MODE_NAMES[idMode] + '</b>');
        if (enrolling) closeEnroll();
        prepareMode();
      } else if (recogReady && !enrolling && needsEnroll()) openEnroll();
      const mine = roster.get(myId);
      if (mine) $('arInfo').innerHTML = `<b class="${mine.team}">${esc(mine.name)}</b> · ${teamName(mine.team)}${idMode === 'marker' ? ' · Yelek #' + mine.vest : ''}<br><span>Oda: <b>${esc(code)}</b> · ${roster.size} oyuncu · ${MODE_NAMES[idMode]}</span>`;
      if (!$('arPanel').classList.contains('hidden')) renderPanel();
    } else if (m.t === 'ids') {
      ids = new Map(m.list.map(r => [r.id, { face: r.face, cloth: r.cloth }]));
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

  function label(p, x, y, col, extra) {
    const r = st && st.p.find(q => q[0] === p.id);
    ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    const text = (r && !r[2] ? '💀 ' : '') + p.name + (extra || '');
    ctx.strokeText(text, x, y - 10); ctx.fillStyle = col; ctx.fillText(text, x, y - 10);
    if (r) {
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x - 30, y - 4, 60, 6);
      ctx.fillStyle = r[1] > 50 ? FRIEND : r[1] > 25 ? '#ffcf5c' : RED; ctx.fillRect(x - 30, y - 4, 60 * r[1] / AR.HP, 6);
    }
  }

  function loop(now) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (!enrolling) {
      if (idMode === 'marker') { if (now - lastDetect > 100) { markers = detectMarkers(); lastDetect = now; } }
      else runRecog();
    }
    hitFx = Math.max(0, hitFx - 0.06);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const mine = roster.get(myId);
    const colFor = (p) => !p ? '#999' : mine && p.team === mine.team ? FRIEND : teamCol(p.team);

    const target = me.alive && !enrolling ? targetAt() : null;
    const tp = target && target.pid ? roster.get(target.pid) : null;
    const tEnemy = tp && mine && tp.team !== mine.team;

    if (!enrolling) {
      if (idMode === 'marker') {
        for (const m of markers) {
          const p = m.pid && roster.get(m.pid), col = colFor(p);
          ctx.strokeStyle = col; ctx.lineWidth = m === target ? 5 : 3;
          ctx.beginPath(); m.pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.stroke();
          if (p) label(p, m.cx, Math.min(...m.pts.map(q => q.y)) - 12, col);
        }
      } else if (now - peopleAt < 1200) {
        for (const q of people) {
          const p = q.pid && roster.get(q.pid), col = colFor(p);
          ctx.strokeStyle = col; ctx.lineWidth = q === target ? 5 : 2.5;
          ctx.setLineDash(p ? [] : [8, 8]);
          const r = 14, x0 = q.x, y0 = q.y, x1 = q.x + q.w, y1 = q.y + q.h;
          ctx.beginPath();
          for (const [ax, ay, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
            ctx.moveTo(ax + dx * r * 2, ay); ctx.lineTo(ax, ay); ctx.lineTo(ax, ay + dy * r * 2);
          }
          ctx.stroke(); ctx.setLineDash([]);
          if (p) label(p, q.x + q.w / 2, q.y - 4, col, q.how === 'cloth' ? ' 👕' : '');
          else { ctx.font = '600 14px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#ccc'; ctx.fillText('?', q.x + q.w / 2, q.y - 8); }
        }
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
    $('arCross').className = enrolling ? 'hidden' : (tEnemy ? 'enemy' : tp ? 'friend' : '') + (hitFx > 0 ? ' hitm' : '');
    set('arTarget', enrolling ? '' : tp ? (tEnemy ? '🎯 ' + tp.name : '🤝 ' + tp.name + ' (takım arkadaşı)') : target ? '❔ Tanınmadı' : now < missMsgUntil ? '❔ Tanınmadı' : '');

    // HUD
    if (st) {
      set('arR', String(st.sc[0])); set('arB', String(st.sc[1]));
      set('arTime', Math.floor(st.tl / 60) + ':' + String(st.tl % 60).padStart(2, '0'));
    }
    $('arHp').style.width = (me.hp / AR.HP * 100) + '%';
    set('arAmmo', me.reloading ? 'Şarjör değişiyor…' : '⚡'.repeat(Math.max(0, localAmmo)) + '<span>' + '·'.repeat(Math.max(0, AR.AMMO - localAmmo)) + '</span>', true);
    let dead = '';
    if (enrolling) dead = '';
    else if (endInfo) {
      const w = endInfo.winner;
      dead = (w === 'draw' ? 'Berabere!' : `<span class="${w}">${teamName(w).toUpperCase()} KAZANDI</span>`) +
        `<small>${endInfo.score[0]} — ${endInfo.score[1]} · yeni maç birazdan</small>`;
    } else if (!me.alive) dead = `Elendin<small>${me.rs} sn sonra oyuna dönüyorsun</small>`;
    else if (me.prot) dead = '<small class="prot">🛡️ Koruma aktif</small>';
    set('arDead', dead, true);
    $('arDead').classList.toggle('hidden', !dead);
    $('arDead').classList.toggle('soft', !!dead && me.alive && !endInfo);
    video.classList.toggle('dead', !me.alive && !enrolling);
  }

  window.ARMode = { start, stop, onMsg };
})();
