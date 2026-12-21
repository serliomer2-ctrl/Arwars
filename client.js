(() => {
  'use strict';
  const G = window.LaserGame;
  let C = G.C;
  const RED = '#ff3b5c', BLUE = '#3bb4ff', MIRROR = '#2ff3e0';
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  const offlineOnly = !!window.LAZER_OFFLINE_ONLY;

  // ---------- Durum ----------
  let net = null, myId = null, walls = [], pickPos = [], pickAct = [];
  let roster = new Map(), snaps = [], clockOff = null;
  let phase = 'play', score = [0, 0], timeLeft = 0, endInfo = null, centerMsg = null;
  const me = { x: 0, y: 0, a: 0, sp: -1, alive: false, hp: 100, rs: 0 };
  let fx = [], parts = [], lastFire = new Map(), shake = 0, hitMarker = 0;
  let inGame = false, showBoard = false;

  // ---------- Ses ----------
  let ac = null;
  function audio() { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (ac && ac.state === 'suspended') ac.resume(); }
  function tone(f0, f1, dur, type, vol) {
    if (!ac || vol <= 0.005) return;
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  const sfx = {
    zap: (v) => tone(1400, 180, 0.13, 'sawtooth', 0.06 * v),
    hit: () => tone(300, 60, 0.18, 'square', 0.08),
    marker: () => tone(1800, 1700, 0.05, 'sine', 0.06),
    kill: () => { tone(900, 1800, 0.12, 'triangle', 0.08); setTimeout(() => tone(1200, 2400, 0.15, 'triangle', 0.07), 90); },
    die: () => tone(500, 40, 0.6, 'sawtooth', 0.09),
    pick: () => tone(600, 1500, 0.2, 'sine', 0.08),
  };

  // ---------- Menü ----------
  const nameEl = $('name');
  try { nameEl.value = localStorage.getItem('lazer_name') || ''; } catch { }
  const vestEl = $('vest');
  for (let v = 1; v <= 16; v++) vestEl.add(new Option('Yelek #' + v, v));
  try { vestEl.value = localStorage.getItem('lazer_vest') || '1'; } catch { }
  vestEl.onchange = () => { try { localStorage.setItem('lazer_vest', vestEl.value); } catch { } };
  const idModeEl = $('idMode');
  try { idModeEl.value = localStorage.getItem('lazer_idmode') || 'both'; } catch { }
  const syncVest = () => $('vestRow').classList.toggle('hidden', idModeEl.value !== 'marker');
  idModeEl.onchange = () => { syncVest(); try { localStorage.setItem('lazer_idmode', idModeEl.value); } catch { } };
  syncVest();
  if (offlineOnly) {
    document.querySelectorAll('.online, .arbox').forEach(e => e.classList.add('hidden'));
    $('status').textContent = 'Bu önizlemede sadece botlara karşı oynanır. Online ve AR modları için oyunu GitHub Pages adresinden aç.';
  }
  const getName = () => { const n = nameEl.value.trim() || 'Oyuncu' + Math.floor(Math.random() * 900 + 100); try { localStorage.setItem('lazer_name', n); } catch { } return n; };
  const getCode = () => { const c = $('code').value.trim().toUpperCase(); if (c.length !== 4) { setStatus('4 haneli oda kodunu gir.'); return null; } return c; };
  const arenaRoom = (code, send) => new G.Room(code, send);
  const arRoom = (code, send) => new G.ARRoom(code, send, { idMode: $('idMode').value });
  const common = () => ({ name: getName(), onMsg: (m) => { try { onMsg(m); } catch (err) { console.error(err); } }, onFail: (r) => leave(r.msg), onClose: (msg) => leave(msg) });
  function go(make) { if (net) return; if (!window.Peer) return setStatus('Ağ kütüphanesi yüklenemedi.'); audio(); setStatus('Bağlanılıyor…'); net = make(); }
  $('quick').onclick = () => go(() => Net.quick({ ...common(), makeRoom: arenaRoom }));
  $('create').onclick = () => go(() => Net.host({ ...common(), makeRoom: arenaRoom }));
  $('join').onclick = () => { const code = getCode(); if (code) go(() => Net.join({ ...common(), code, extra: { vest: +vestEl.value } })); };
  $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('join').click(); });
  $('arCreate').onclick = () => go(() => Net.host({ ...common(), makeRoom: arRoom, extra: { vest: +vestEl.value }, maxHumans: 16 }));
  $('solo').onclick = startOffline;
  $('exitBtn').onclick = () => leave('');
  $('boardBtn').onclick = () => { showBoard = !showBoard; };
  function setStatus(s) { $('status').textContent = s; }
  let arActive = false;

  function startOffline() {
    audio();
    let humanId = null;
    const room = new G.Room('SOLO', (to, msg) => {
      if (to === null || to === humanId || msg.t === 'welcome') onMsg(msg);
    });
    const iv = setInterval(() => room.tick(1 / C.TICK), 1000 / C.TICK);
    net = { send: (m) => room.handleInput(humanId, m), close: () => clearInterval(iv) };
    humanId = room.addPlayer(getName(), false);
  }

  function leave(msg) {
    const n = net; net = null;
    if (n) n.close();
    if (arActive) { arActive = false; window.ARMode.stop(); }
    inGame = false; myId = null; snaps = []; fx = []; parts = []; roster.clear(); clockOff = null; endInfo = null;
    $('hud').classList.add('hidden'); $('menu').classList.remove('hidden');
    setStatus(msg || '');
  }

  // ---------- Ağ mesajları ----------
  function onMsg(m) {
    if (!net) return;
    if (m.t === 'welcome' && m.mode === 'ar') {
      arActive = true;
      $('menu').classList.add('hidden');
      return window.ARMode.start({ welcome: m, net, leave, sfx, audio });
    }
    if (arActive) return window.ARMode.onMsg(m);
    switch (m.t) {
      case 'welcome':
        setStatus('');
        myId = m.id; walls = m.walls; C = m.C; pickPos = m.pickups; pickAct = pickPos.map(() => 1);
        me.sp = -1; inGame = true; phase = 'play'; endInfo = null;
        $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
        $('room').innerHTML = m.code === 'SOLO' ? 'Çevrimdışı · botlara karşı' : m.code.startsWith('PUB') ? 'Herkese açık oda' : 'Oda kodu: <b>' + m.code + '</b> · arkadaşlarına gönder';
        flashCenter('Maç başladı!', 'Rakip takımı lazerle vur', 1800);
        break;
      case 'error':
        leave(m.msg);
        break;
      case 'roster':
        roster = new Map(m.list.map(p => [p.id, p]));
        break;
      case 'end':
        endInfo = m; showBoard = true;
        sfx.kill();
        break;
      case 'start':
        endInfo = null; showBoard = false;
        flashCenter('Yeni maç!', '', 1500);
        break;
      case 's': onState(m); break;
    }
  }

  function onState(m) {
    const now = performance.now();
    const off = now - m.tm;
    if (clockOff === null || off < clockOff) clockOff = off; else clockOff += (off - clockOff) * 0.02;
    const ps = new Map();
    for (const r of m.p) ps.set(r[0], { id: r[0], x: r[1], y: r[2], a: r[3], hp: r[4], alive: !!r[5], prot: !!r[6], sp: r[7], rs: r[8] });
    snaps.push({ tm: m.tm, ps });
    if (snaps.length > 40) snaps.shift();
    phase = m.ph; score = m.sc; timeLeft = m.tl; pickAct = m.pk;

    const mine = ps.get(myId);
    if (mine) {
      if (mine.sp !== me.sp || !mine.alive || Math.hypot(mine.x - me.x, mine.y - me.y) > 140) { me.x = mine.x; me.y = mine.y; }
      if (mine.sp !== me.sp) { me.sp = mine.sp; me.a = mine.a; }
      if (me.alive && !mine.alive) { sfx.die(); burst(me.x, me.y, teamCol(myTeam()), 40); }
      me.alive = mine.alive; me.hp = mine.hp; me.rs = mine.rs; me.prot = mine.prot;
    }

    for (const b of m.b) {
      fx.push({ pts: b.pts, tm: b.tm, born: now });
      lastFire.set(b.i, now);
      const ex = b.pts[b.pts.length - 2], ey = b.pts[b.pts.length - 1];
      burst(ex, ey, b.tm === 'red' ? RED : BLUE, 6);
      const d = Math.hypot(b.pts[0] - me.x, b.pts[1] - me.y);
      sfx.zap(b.i === myId ? 1 : Math.max(0, 1 - d / 1400) * 0.6);
    }
    for (const e of m.e) {
      const a = roster.get(e.a), v = roster.get(e.v);
      if (e.k === 'kill') {
        addFeed(a, v);
        if (e.a === myId) { sfx.kill(); hitMarker = 1; }
        const vp = ps.get(e.v);
        if (vp && e.v !== myId) burst(vp.x, vp.y, v ? teamCol(v.team) : '#fff', 30);
      } else if (e.k === 'hit') {
        if (e.v === myId) { sfx.hit(); shake = 10; damageFlash(); }
        if (e.a === myId) { sfx.marker(); hitMarker = 1; }
      } else if (e.k === 'pick' && e.v === myId) sfx.pick();
    }
  }

  // ---------- Yardımcılar ----------
  const teamCol = (t) => (t === 'red' ? RED : BLUE);
  const myTeam = () => (roster.get(myId) || {}).team || 'red';
  function burst(x, y, col, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 260;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.3 + Math.random() * 0.4, t: 0, col });
    }
  }
  function addFeed(a, v) {
    const d = document.createElement('div');
    const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    d.innerHTML = `<span class="${a ? a.team : ''}">${esc(a ? a.name : '?')}</span> ⚡ <span class="${v ? v.team : ''}">${esc(v ? v.name : '?')}</span>`;
    const f = $('feed'); f.prepend(d);
    while (f.children.length > 5) f.lastChild.remove();
    setTimeout(() => d.remove(), 4000);
  }
  let flashTO;
  function damageFlash() { const f = $('flash'); f.classList.add('on'); clearTimeout(flashTO); flashTO = setTimeout(() => f.classList.remove('on'), 60); }
  function flashCenter(title, sub, ms) { centerMsg = { title, sub, until: performance.now() + ms }; }

  // ---------- Girdi ----------
  const keys = new Set();
  let mouse = { x: 0, y: 0, down: false, moved: false };
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    keys.add(e.code);
    if (e.code === 'Tab') { e.preventDefault(); if (!endInfo) showBoard = true; }
    if (e.code === 'Space') e.preventDefault();
  });
  addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Tab' && !endInfo) showBoard = false; });
  addEventListener('blur', () => { keys.clear(); mouse.down = false; });
  cv.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = true; });
  cv.addEventListener('mousedown', (e) => { if (e.button === 0) { mouse.down = true; audio(); } });
  addEventListener('mouseup', () => { mouse.down = false; });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  const sticks = { L: null, R: null };
  const STICK_R = 60;
  cv.addEventListener('touchstart', (e) => {
    e.preventDefault(); audio();
    for (const t of e.changedTouches) {
      const side = t.clientX < innerWidth / 2 ? 'L' : 'R';
      if (!sticks[side]) sticks[side] = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
    }
  }, { passive: false });
  cv.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) for (const k of ['L', 'R']) if (sticks[k] && sticks[k].id === t.identifier) { sticks[k].x = t.clientX; sticks[k].y = t.clientY; }
  }, { passive: false });
  const endTouch = (e) => { for (const t of e.changedTouches) for (const k of ['L', 'R']) if (sticks[k] && sticks[k].id === t.identifier) sticks[k] = null; };
  cv.addEventListener('touchend', endTouch); cv.addEventListener('touchcancel', endTouch);
  const stickVec = (s) => {
    if (!s) return { x: 0, y: 0, m: 0 };
    const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy), m = Math.min(1, d / STICK_R);
    return d < 1 ? { x: 0, y: 0, m: 0 } : { x: dx / d * m, y: dy / d * m, m };
  };

  // ---------- Kamera ----------
  let W = 0, H = 0, DPR = 1, scale = 1, cam = { x: 0, y: 0 };
  function resize() {
    DPR = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
    scale = Math.max(W, H) / 1500;
  }
  addEventListener('resize', resize); resize();
  const toScreen = (x, y) => ({ x: (x - cam.x) * scale + W / 2, y: (y - cam.y) * scale + H / 2 });

  // ---------- Ana döngü ----------
  let last = performance.now(), sendAcc = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (inGame) { update(dt, now); render(now); }
    else renderIdle(now);
    requestAnimationFrame(frame);
  }

  function update(dt, now) {
    // hareket
    let mx = 0, my = 0, fire = false;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    const l = Math.hypot(mx, my); if (l > 0) { mx /= l; my /= l; }
    const sl = stickVec(sticks.L); if (sl.m > 0.1) { mx = sl.x; my = sl.y; }
    const sr = stickVec(sticks.R);
    if (sr.m > 0.2) { me.a = Math.atan2(sr.y, sr.x); fire = sr.m > 0.55; }
    else if (!isTouch && mouse.moved) { const s = toScreen(me.x, me.y); me.a = Math.atan2(mouse.y - s.y, mouse.x - s.x); }
    if (mouse.down || keys.has('Space')) fire = true;

    if (me.alive && phase === 'play') {
      const r = G.resolveCircle(G.clamp(me.x + mx * C.SPEED * dt, 0, C.W), G.clamp(me.y + my * C.SPEED * dt, 0, C.H), C.PR, walls);
      me.x = r.x; me.y = r.y;
    }
    sendAcc += dt;
    if (sendAcc >= 1 / 30 && net) {
      sendAcc = 0;
      net.send({ t: 'input', x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, a: Math.round(me.a * 1000) / 1000, fire: fire && me.alive, sp: me.sp });
    }
    // kamera
    cam.x += (me.x - cam.x) * Math.min(1, dt * 10);
    cam.y += (me.y - cam.y) * Math.min(1, dt * 10);
    shake = Math.max(0, shake - dt * 40);
    hitMarker = Math.max(0, hitMarker - dt * 5);
    for (const p of parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; }
    parts = parts.filter(p => p.t < p.life);
    fx = fx.filter(b => now - b.born < 260);
    updateHud(now);
  }

  function interpPlayers(now) {
    const out = [];
    if (!snaps.length) return out;
    const rt = now - clockOff - 100;
    let a = snaps[snaps.length - 1], b = a;
    for (let i = snaps.length - 1; i > 0; i--) { if (snaps[i - 1].tm <= rt) { a = snaps[i - 1]; b = snaps[i]; break; } }
    const span = b.tm - a.tm, k = span > 0 ? G.clamp((rt - a.tm) / span, 0, 1) : 1;
    for (const pb of b.ps.values()) {
      const pa = a.ps.get(pb.id);
      if (!pa || pa.sp !== pb.sp || pa.alive !== pb.alive) { out.push(pb); continue; }
      out.push({ ...pb, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, a: pa.a + G.angDiff(pa.a, pb.a) * k });
    }
    return out;
  }

  // ---------- Çizim ----------
  function render(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#05060d'; ctx.fillRect(0, 0, W, H);
    const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
    ctx.save();
    ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(scale, scale); ctx.translate(-cam.x, -cam.y);

    // zemin ızgarası
    ctx.fillStyle = '#080a16'; ctx.fillRect(0, 0, C.W, C.H);
    ctx.strokeStyle = 'rgba(80,100,200,0.08)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x <= C.W; x += 80) { ctx.moveTo(x, 0); ctx.lineTo(x, C.H); }
    for (let y = 0; y <= C.H; y += 80) { ctx.moveTo(0, y); ctx.lineTo(C.W, y); }
    ctx.stroke();
    // takım bölgeleri
    let gr = ctx.createLinearGradient(0, 0, 400, 0); gr.addColorStop(0, 'rgba(255,59,92,.10)'); gr.addColorStop(1, 'rgba(255,59,92,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, 400, C.H);
    gr = ctx.createLinearGradient(C.W, 0, C.W - 400, 0); gr.addColorStop(0, 'rgba(59,180,255,.10)'); gr.addColorStop(1, 'rgba(59,180,255,0)');
    ctx.fillStyle = gr; ctx.fillRect(C.W - 400, 0, 400, C.H);

    // can paketleri
    pickPos.forEach(([x, y], i) => {
      if (!pickAct[i]) return;
      const pulse = 1 + Math.sin(now / 200 + i) * 0.12;
      ctx.save(); ctx.translate(x, y); ctx.scale(pulse, pulse);
      ctx.fillStyle = 'rgba(43,255,136,.15)'; ctx.beginPath(); ctx.arc(0, 0, C.PICK_R + 8, 0, 7); ctx.fill();
      ctx.fillStyle = '#2bff88'; ctx.fillRect(-14, -5, 28, 10); ctx.fillRect(-5, -14, 10, 28);
      ctx.restore();
    });

    // duvarlar
    for (const w of walls) {
      if (w.m) {
        ctx.fillStyle = 'rgba(47,243,224,.12)'; ctx.fillRect(w.x - 4, w.y - 4, w.w + 8, w.h + 8);
        ctx.fillStyle = '#0c2d33'; ctx.fillRect(w.x, w.y, w.w, w.h);
        ctx.strokeStyle = MIRROR; ctx.lineWidth = 3; ctx.strokeRect(w.x + 1.5, w.y + 1.5, w.w - 3, w.h - 3);
      } else {
        ctx.fillStyle = '#121731'; ctx.fillRect(w.x, w.y, w.w, w.h);
        ctx.strokeStyle = '#2f3b72'; ctx.lineWidth = 2; ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
      }
    }

    // nişan kılavuzu
    if (me.alive) {
      ctx.strokeStyle = teamCol(myTeam()) + '55'; ctx.lineWidth = 2; ctx.setLineDash([8, 10]);
      ctx.beginPath(); ctx.moveTo(me.x + Math.cos(me.a) * 30, me.y + Math.sin(me.a) * 30);
      ctx.lineTo(me.x + Math.cos(me.a) * 260, me.y + Math.sin(me.a) * 260); ctx.stroke(); ctx.setLineDash([]);
    }

    // lazerler
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const b of fx) {
      const al = 1 - (now - b.born) / 260, col = teamCol(b.tm);
      const path = () => { ctx.beginPath(); ctx.moveTo(b.pts[0], b.pts[1]); for (let i = 2; i < b.pts.length; i += 2) ctx.lineTo(b.pts[i], b.pts[i + 1]); };
      ctx.globalAlpha = al * 0.25; ctx.strokeStyle = col; ctx.lineWidth = 14; path(); ctx.stroke();
      ctx.globalAlpha = al * 0.9; ctx.lineWidth = 5; path(); ctx.stroke();
      ctx.globalAlpha = al; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; path(); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // oyuncular
    const players = interpPlayers(now);
    for (const p of players) {
      const info = roster.get(p.id); if (!info) continue;
      const isMe = p.id === myId;
      const q = isMe ? { ...p, x: me.x, y: me.y, a: me.a, alive: me.alive } : p;
      if (!q.alive) continue;
      drawPlayer(q, info, isMe, now);
    }

    // parçacıklar
    for (const p of parts) { ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.col; ctx.fillRect(p.x - 2, p.y - 2, 4, 4); }
    ctx.globalAlpha = 1;
    ctx.restore();

    drawMinimap(players, now);
    drawSticks();
    if (!isTouch && mouse.moved) drawCrosshair();
  }

  function drawPlayer(p, info, isMe, now) {
    const col = teamCol(info.team);
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = col + '30'; ctx.beginPath(); ctx.arc(0, 0, C.PR + 9, 0, 7); ctx.fill();
    if (p.prot) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 + Math.sin(now / 80) * 0.3) + ')'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(0, 0, C.PR + 12, now / 300, now / 300 + 6.3); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.save(); ctx.rotate(p.a);
    ctx.fillStyle = col; ctx.fillRect(C.PR - 8, -5, 22, 10);
    ctx.fillStyle = '#fff'; ctx.fillRect(C.PR + 10, -2, 4, 4);
    ctx.restore();
    ctx.fillStyle = '#0b0e1c'; ctx.strokeStyle = col; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, C.PR, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 7, 0, 7); ctx.fill();
    if (isMe) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, C.PR + 4, 0, 7); ctx.stroke(); }
    // isim ve can
    ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = isMe ? '#fff' : '#c6ccec'; ctx.fillText(info.name, 0, -C.PR - 18);
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(-20, -C.PR - 12, 40, 5);
    ctx.fillStyle = p.hp > 60 ? '#2bff88' : p.hp > 30 ? '#ffcf5c' : RED; ctx.fillRect(-20, -C.PR - 12, 40 * p.hp / C.HP, 5);
    ctx.restore();
  }

  function drawMinimap(players, now) {
    const mw = isTouch ? 130 : 180, k = mw / C.W, mh = C.H * k;
    const x0 = isTouch ? W - mw - 10 : 12, y0 = isTouch ? 54 : H - mh - 12;
    ctx.save(); ctx.translate(x0, y0);
    ctx.fillStyle = 'rgba(8,10,22,.8)'; ctx.fillRect(0, 0, mw, mh);
    ctx.strokeStyle = '#2a3360'; ctx.strokeRect(0, 0, mw, mh);
    for (const w of walls) { ctx.fillStyle = w.m ? MIRROR + '99' : '#2f3b72'; ctx.fillRect(w.x * k, w.y * k, Math.max(1, w.w * k), Math.max(1, w.h * k)); }
    const mt = myTeam();
    for (const p of players) {
      const info = roster.get(p.id); if (!info || !p.alive) continue;
      const isMe = p.id === myId;
      const visible = info.team === mt || now - (lastFire.get(p.id) || -1e9) < 1200;
      if (!visible) continue;
      const x = (isMe ? me.x : p.x) * k, y = (isMe ? me.y : p.y) * k;
      ctx.fillStyle = isMe ? '#fff' : teamCol(info.team);
      ctx.beginPath(); ctx.arc(x, y, isMe ? 3.5 : 2.5, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function drawSticks() {
    for (const k of ['L', 'R']) {
      const s = sticks[k]; if (!s) continue;
      const v = stickVec(s);
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.ox, s.oy, STICK_R, 0, 7); ctx.stroke();
      ctx.fillStyle = k === 'R' && v.m > 0.55 ? 'rgba(255,90,110,.6)' : 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.arc(s.ox + v.x * STICK_R, s.oy + v.y * STICK_R, 24, 0, 7); ctx.fill();
    }
  }

  function drawCrosshair() {
    const { x, y } = mouse;
    ctx.strokeStyle = hitMarker > 0 ? '#fff' : 'rgba(255,255,255,.8)'; ctx.lineWidth = 2;
    const g = 5 + hitMarker * 6;
    ctx.beginPath();
    ctx.moveTo(x - g - 8, y); ctx.lineTo(x - g, y); ctx.moveTo(x + g, y); ctx.lineTo(x + g + 8, y);
    ctx.moveTo(x, y - g - 8); ctx.lineTo(x, y - g); ctx.moveTo(x, y + g); ctx.lineTo(x, y + g + 8);
    ctx.stroke();
    cv.style.cursor = 'none';
  }

  // menü arka planı: süzülen lazerler
  const idleBeams = [];
  function renderIdle(now) {
    cv.style.cursor = 'default';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#05060d'; ctx.fillRect(0, 0, W, H);
    if (Math.random() < 0.05) idleBeams.push({ y: Math.random() * H, dir: Math.random() < 0.5 ? 1 : -1, born: now, col: Math.random() < 0.5 ? RED : BLUE });
    for (let i = idleBeams.length - 1; i >= 0; i--) {
      const b = idleBeams[i], t = (now - b.born) / 1200;
      if (t > 1) { idleBeams.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - t; ctx.strokeStyle = b.col; ctx.lineWidth = 3;
      const x = b.dir > 0 ? t * W * 1.5 : W - t * W * 1.5;
      ctx.beginPath(); ctx.moveTo(x - 200 * b.dir, b.y); ctx.lineTo(x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- HUD ----------
  const hudCache = {};
  const setTxt = (id, v) => { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } };
  const setHtml = (id, v) => { if (hudCache[id] !== v) { hudCache[id] = v; $(id).innerHTML = v; } };
  function updateHud(now) {
    setTxt('sR', String(score[0])); setTxt('sB', String(score[1]));
    setTxt('timer', Math.floor(timeLeft / 60) + ':' + String(timeLeft % 60).padStart(2, '0'));
    $('hp').style.width = (me.hp / C.HP * 100) + '%';
    setTxt('hpTxt', String(me.hp));
    let center = '';
    if (endInfo) {
      const w = endInfo.winner;
      center = w === 'draw' ? 'Berabere!' : `<span class="${w}">${w === 'red' ? 'KIRMIZI' : 'MAVİ'} TAKIM KAZANDI</span>`;
      center += `<small>${w === myTeam() ? 'Tebrikler! 🎉' : w === 'draw' ? '' : 'Bir dahakine…'} Yeni maç birazdan başlıyor</small>`;
    } else if (!me.alive && me.sp > 0) center = `Elendin<small>Yeniden doğuş: ${me.rs}</small>`;
    else if (centerMsg && now < centerMsg.until) center = `${centerMsg.title}<small>${centerMsg.sub}</small>`;
    setHtml('center', center);
    $('board').classList.toggle('hidden', !showBoard);
    if (showBoard) setHtml('board', boardHtml());
  }
  function boardHtml() {
    const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    let h = '<h2><span class="red">' + score[0] + '</span> — <span class="blue">' + score[1] + '</span></h2><table><tr><th>Oyuncu</th><th class="n">Vuruş</th><th class="n">Elenme</th></tr>';
    for (const team of ['red', 'blue']) {
      const list = [...roster.values()].filter(p => p.team === team).sort((a, b) => b.k - a.k || a.d - b.d);
      for (const p of list) h += `<tr class="${p.id === myId ? 'me' : ''}"><td class="${team}">${esc(p.name)}</td><td class="n">${p.k}</td><td class="n">${p.d}</td></tr>`;
    }
    return h + '</table>';
  }

  requestAnimationFrame(frame);
})();
