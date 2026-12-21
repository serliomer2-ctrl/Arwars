// Ortak oyun mantığı: odayı kuran tarayıcıda (host) ve çevrimdışı modda çalışır.
(function (root) {
  'use strict';

  const C = {
    W: 2400, H: 1600,        // arena boyutu
    PR: 20,                  // oyuncu yarıçapı
    SPEED: 280,              // px/sn
    HP: 100,
    DMG: 34,                 // 3 isabet = elenme
    FIRE_CD: 0.3,            // atış aralığı (sn)
    RESPAWN: 3,
    PROTECT: 1.5,            // doğuş koruması
    BOUNCES: 3,              // aynalardan maksimum sekme
    RANGE: 1700,
    TICK: 30,
    MATCH: 300,              // maç süresi (sn)
    WIN: 30,                 // kazanmak için takım skoru
    MIN_PLAYERS: 6,          // eksikse botlarla doldur
    MAX_HUMANS: 10,
    PICK_R: 22,
    PICK_HEAL: 50,
    PICK_RESPAWN: 15,
    END_PAUSE: 8,
  };

  function buildMap() {
    const W = C.W, H = C.H, T = 40;
    const walls = [];
    const add = (x, y, w, h, m) => walls.push({ x, y, w, h, m: !!m });
    add(0, 0, W, T); add(0, H - T, W, T); add(0, 0, T, H); add(W - T, 0, T, H);
    // sol yarı; sağa simetrik kopyalanır. m=1 → ayna (lazeri sektirir)
    const half = [
      [300, 250, 60, 300, 0],
      [300, 1050, 60, 300, 0],
      [560, 770, 200, 60, 1],
      [700, 180, 240, 50, 0],
      [700, 1370, 240, 50, 0],
      [900, 480, 50, 200, 1],
      [900, 920, 50, 200, 1],
      [520, 480, 120, 40, 0],
      [520, 1080, 120, 40, 0],
    ];
    for (const [x, y, w, h, m] of half) { add(x, y, w, h, m); add(W - x - w, y, w, h, m); }
    add(W / 2 - 40, H / 2 - 160, 80, 320, 1);       // merkez ayna sütunu
    add(W / 2 - 150, 300, 300, 50, 0);
    add(W / 2 - 150, H - 350, 300, 50, 0);
    return walls;
  }

  const PICKUPS = [
    [C.W / 2, 200], [C.W / 2, C.H - 200], [470, 800], [C.W - 470, 800],
  ];

  const SPAWNS = {
    red: [200, 500, 800, 1100, 1400].map(y => [120, y]),
    blue: [200, 500, 800, 1100, 1400].map(y => [C.W - 120, y]),
  };

  const BOT_NAMES = ['Nova', 'Vega', 'Orion', 'Lyra', 'Atlas', 'Zeta', 'Kuzgun', 'Şimşek', 'Yıldız', 'Kor', 'Poyraz', 'Tayfun'];

  // ---------- Geometri ----------
  function rayRect(ox, oy, dx, dy, r) {
    let tmin = -Infinity, tmax = Infinity, nx = 0, ny = 0;
    if (Math.abs(dx) < 1e-9) { if (ox < r.x || ox > r.x + r.w) return null; }
    else {
      let t1 = (r.x - ox) / dx, t2 = (r.x + r.w - ox) / dx, n = -1;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; n = 1; }
      if (t1 > tmin) { tmin = t1; nx = n; ny = 0; }
      if (t2 < tmax) tmax = t2;
    }
    if (Math.abs(dy) < 1e-9) { if (oy < r.y || oy > r.y + r.h) return null; }
    else {
      let t1 = (r.y - oy) / dy, t2 = (r.y + r.h - oy) / dy, n = -1;
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; n = 1; }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = n; }
      if (t2 < tmax) tmax = t2;
    }
    if (tmax < tmin || tmin < 1e-6) return null;
    return { t: tmin, nx, ny, w: r };
  }

  function rayCircle(ox, oy, dx, dy, cx, cy, r) {
    const fx = ox - cx, fy = oy - cy;
    const b = fx * dx + fy * dy, c = fx * fx + fy * fy - r * r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0 ? t : null;
  }

  function resolveCircle(x, y, r, walls) {
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const w of walls) {
        const cx = Math.max(w.x, Math.min(x, w.x + w.w));
        const cy = Math.max(w.y, Math.min(y, w.y + w.h));
        const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-9) { const d = Math.sqrt(d2); x = cx + dx / d * r; y = cy + dy / d * r; }
        else {
          const l = x - w.x, rr = w.x + w.w - x, t = y - w.y, b = w.y + w.h - y;
          const m = Math.min(l, rr, t, b);
          if (m === l) x = w.x - r; else if (m === rr) x = w.x + w.w + r;
          else if (m === t) y = w.y - r; else y = w.y + w.h + r;
        }
        moved = true;
      }
      if (!moved) break;
    }
    return { x, y };
  }

  function hasLOS(ax, ay, bx, by, walls) {
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
    if (d < 1) return true;
    for (const w of walls) { const h = rayRect(ax, ay, dx / d, dy / d, w); if (h && h.t < d) return false; }
    return true;
  }

  function traceLaser(ox, oy, ang, walls, players, team) {
    let dx = Math.cos(ang), dy = Math.sin(ang), left = C.RANGE, hit = null;
    const pts = [ox, oy];
    for (let b = 0; b <= C.BOUNCES; b++) {
      let best = left, bw = null;
      for (const w of walls) { const h = rayRect(ox, oy, dx, dy, w); if (h && h.t < best) { best = h.t; bw = h; } }
      let bt = best, bp = null;
      for (const p of players) {
        if (!p.alive || p.team === team) continue;
        const t = rayCircle(ox, oy, dx, dy, p.x, p.y, C.PR);
        if (t !== null && t < bt) { bt = t; bp = p; }
      }
      if (bp) { pts.push(ox + dx * bt, oy + dy * bt); hit = bp; break; }
      ox += dx * best; oy += dy * best; pts.push(ox, oy); left -= best;
      if (!bw || !bw.w.m || left <= 0) break;
      if (bw.nx) dx = -dx; else dy = -dy;
      ox += dx * 0.01; oy += dy * 0.01;
    }
    return { pts: pts.map(v => Math.round(v)), hit };
  }

  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- Oda / maç simülasyonu ----------
  class Room {
    // send(to, msg): to = oyuncu id'si ya da null (herkese)
    constructor(code, send, opts = {}) {
      this.code = code;
      this.send = send;
      this.walls = buildMap();
      this.players = new Map();
      this.time = 0;
      this.nextId = 1;
      this.beams = [];
      this.events = [];
      this.score = { red: 0, blue: 0 };
      this.phase = 'play';
      this.phaseEnd = C.MATCH;
      this.pickups = PICKUPS.map(([x, y]) => ({ x, y, active: true, t: 0 }));
      this.fillBots = opts.bots !== false;
      this.isPublic = !!opts.isPublic;
      this.rosterDirty = true;
    }

    humanCount() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
    humansIn(team) { let n = 0; for (const p of this.players.values()) if (!p.bot && p.team === team) n++; return n; }
    teamSize(team) { let n = 0; for (const p of this.players.values()) if (p.team === team) n++; return n; }

    addPlayer(name, bot = false) {
      const id = this.nextId++;
      let team;
      if (bot) team = this.teamSize('red') <= this.teamSize('blue') ? 'red' : 'blue';
      else {
        // insanları takımlara eşit dağıt (arkadaşlar birbirine karşı oynayabilsin)
        const hr = this.humansIn('red'), hb = this.humansIn('blue');
        team = hr < hb ? 'red' : hb < hr ? 'blue' : (this.teamSize('red') <= this.teamSize('blue') ? 'red' : 'blue');
      }
      const p = {
        id, team, bot,
        name: String(name || 'Oyuncu').replace(/[<>]/g, '').slice(0, 16) || 'Oyuncu',
        x: 0, y: 0, a: 0, hp: C.HP, alive: false, respawnAt: 0, kills: 0, deaths: 0,
        lastShot: -9, protectUntil: 0, sp: 0, lastMoveT: 0,
        input: { mx: 0, my: 0, a: 0, fire: false }, ai: {},
      };
      this.players.set(id, p);
      this.spawn(p);
      this.rosterDirty = true;
      if (!bot) {
        this.send(id, {
          t: 'welcome', id, code: this.code, walls: this.walls, C,
          pickups: this.pickups.map(k => [k.x, k.y]),
        });
        this.balanceBots();
      }
      return id;
    }

    removePlayer(id) {
      if (!this.players.delete(id)) return;
      this.rosterDirty = true;
      this.balanceBots();
    }

    balanceBots() {
      const bots = () => [...this.players.values()].filter(p => p.bot);
      const h = this.humanCount();
      const target = this.fillBots ? Math.max(C.MIN_PLAYERS, h + (h % 2)) : h;
      while (this.players.size < target) {
        const used = new Set(bots().map(b => b.name));
        const nm = BOT_NAMES.find(n => !used.has('🤖 ' + n)) || 'Bot';
        this.addPlayer('🤖 ' + nm, true);
      }
      while (this.players.size > target) {
        const big = this.teamSize('red') >= this.teamSize('blue') ? 'red' : 'blue';
        const b = bots().find(p => p.team === big) || bots()[0];
        if (!b) break;
        this.players.delete(b.id);
      }
      // takım dengesi: kalabalık takımdaki botu diğer tarafa aktar
      for (let i = 0; i < 10; i++) {
        const r = this.teamSize('red'), bl = this.teamSize('blue');
        if (Math.abs(r - bl) <= 1) break;
        const big = r > bl ? 'red' : 'blue';
        const b = bots().find(p => p.team === big);
        if (!b) break;
        b.team = big === 'red' ? 'blue' : 'red';
        this.spawn(b);
      }
      this.rosterDirty = true;
    }

    spawn(p) {
      let best = null, bestD = -1;
      for (const [x, y] of SPAWNS[p.team]) {
        let nd = Infinity;
        for (const q of this.players.values()) if (q.alive && q.team !== p.team && q !== p) nd = Math.min(nd, Math.hypot(q.x - x, q.y - y));
        nd += Math.random() * 200;
        if (nd > bestD) { bestD = nd; best = [x, y]; }
      }
      p.x = best[0]; p.y = best[1] + (Math.random() - 0.5) * 60;
      p.a = p.team === 'red' ? 0 : Math.PI;
      p.input.a = p.a;
      p.hp = C.HP; p.alive = true; p.protectUntil = this.time + C.PROTECT;
      p.sp++; p.lastMoveT = this.time; p.ai = {};
    }

    handleInput(id, m) {
      const p = this.players.get(id);
      if (!p || p.bot || !m || m.t !== 'input') return;
      if (Number.isFinite(m.a)) p.input.a = m.a;
      p.input.fire = !!m.fire;
      if (!p.alive || this.phase !== 'play') return;
      if (m.sp !== p.sp) return; // eski doğuştan kalan konum
      if (Number.isFinite(m.x) && Number.isFinite(m.y)) {
        let dx = m.x - p.x, dy = m.y - p.y;
        const d = Math.hypot(dx, dy);
        const maxStep = C.SPEED * Math.max(0, this.time - p.lastMoveT) * 1.4 + 12;
        if (d > maxStep) { dx *= maxStep / d; dy *= maxStep / d; }
        const r = resolveCircle(clamp(p.x + dx, 0, C.W), clamp(p.y + dy, 0, C.H), C.PR, this.walls);
        p.x = r.x; p.y = r.y; p.lastMoveT = this.time;
      }
    }

    tick(dt) {
      this.time += dt;
      const now = this.time;
      if (this.phase === 'end') {
        if (now >= this.phaseEnd) this.reset();
      } else {
        for (const p of this.players.values()) {
          if (!p.alive) { if (now >= p.respawnAt) this.spawn(p); continue; }
          if (p.bot) {
            this.botThink(p, dt);
            const r = resolveCircle(p.x + p.input.mx * C.SPEED * dt, p.y + p.input.my * C.SPEED * dt, C.PR, this.walls);
            p.x = r.x; p.y = r.y;
          }
          p.a = p.input.a;
          if (p.input.fire && now - p.lastShot >= C.FIRE_CD) { p.lastShot = now; this.fire(p); }
          for (let i = 0; i < this.pickups.length; i++) {
            const k = this.pickups[i];
            if (k.active && p.hp < C.HP && Math.hypot(p.x - k.x, p.y - k.y) < C.PR + C.PICK_R) {
              p.hp = Math.min(C.HP, p.hp + C.PICK_HEAL);
              k.active = false; k.t = now + C.PICK_RESPAWN;
              this.events.push({ k: 'pick', v: p.id });
            }
          }
        }
        for (const k of this.pickups) if (!k.active && now >= k.t) k.active = true;
        if (now >= this.phaseEnd) this.endMatch();
      }
      this.broadcast();
    }

    fire(p) {
      if (this.time < p.protectUntil) p.protectUntil = this.time; // ateş edince koruma kalkar
      const tr = traceLaser(p.x, p.y, p.a, this.walls, this.players.values(), p.team);
      this.beams.push({ i: p.id, tm: p.team, pts: tr.pts });
      const v = tr.hit;
      if (!v || this.time < v.protectUntil) return;
      v.hp -= C.DMG;
      if (v.hp <= 0) {
        v.hp = 0; v.alive = false; v.deaths++; v.respawnAt = this.time + C.RESPAWN;
        p.kills++; this.score[p.team]++;
        this.events.push({ k: 'kill', a: p.id, v: v.id });
        this.rosterDirty = true;
        if (this.score[p.team] >= C.WIN) this.endMatch();
      } else {
        this.events.push({ k: 'hit', a: p.id, v: v.id });
      }
    }

    endMatch() {
      if (this.phase === 'end') return;
      this.phase = 'end';
      this.phaseEnd = this.time + C.END_PAUSE;
      const s = this.score;
      const winner = s.red > s.blue ? 'red' : s.blue > s.red ? 'blue' : 'draw';
      for (const p of this.players.values()) p.input.fire = false;
      this.send(null, { t: 'end', winner, score: [s.red, s.blue] });
    }

    reset() {
      this.score = { red: 0, blue: 0 };
      this.phase = 'play';
      this.phaseEnd = this.time + C.MATCH;
      for (const k of this.pickups) k.active = true;
      for (const p of this.players.values()) { p.kills = 0; p.deaths = 0; this.spawn(p); }
      this.rosterDirty = true;
      this.send(null, { t: 'start' });
    }

    broadcast() {
      if (this.rosterDirty) {
        this.rosterDirty = false;
        this.send(null, {
          t: 'roster',
          list: [...this.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, k: p.kills, d: p.deaths, bot: p.bot })),
        });
      }
      const ps = [];
      for (const p of this.players.values()) {
        ps.push([p.id, Math.round(p.x), Math.round(p.y), Math.round(p.a * 100) / 100, p.hp, p.alive ? 1 : 0,
          this.time < p.protectUntil ? 1 : 0, p.sp, p.alive ? 0 : Math.max(0, Math.ceil(p.respawnAt - this.time))]);
      }
      this.send(null, {
        t: 's', tm: Math.round(this.time * 1000), tl: Math.max(0, Math.ceil(this.phaseEnd - this.time)),
        sc: [this.score.red, this.score.blue], ph: this.phase, p: ps, b: this.beams, e: this.events,
        pk: this.pickups.map(k => (k.active ? 1 : 0)),
      });
      this.beams = [];
      this.events = [];
    }

    // ---------- Bot yapay zekâsı ----------
    randomPoint() {
      for (let i = 0; i < 30; i++) {
        const x = 80 + Math.random() * (C.W - 160), y = 80 + Math.random() * (C.H - 160);
        const ok = this.walls.every(w => x < w.x - 30 || x > w.x + w.w + 30 || y < w.y - 30 || y > w.y + w.h + 30);
        if (ok) return { x, y };
      }
      return { x: C.W / 2, y: C.H / 2 + 300 };
    }

    botThink(p, dt) {
      const ai = p.ai, now = this.time;
      let target = null, td = Infinity;
      for (const q of this.players.values()) {
        if (!q.alive || q.team === p.team) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < td && d < 1100 && hasLOS(p.x, p.y, q.x, q.y, this.walls)) { td = d; target = q; }
      }
      if (!(ai.errT > now)) { ai.err = (Math.random() - 0.5) * 0.2; ai.errT = now + 0.5; }
      let mx = 0, my = 0, want;
      if (target) {
        if (ai.tgt !== target.id) { ai.tgt = target.id; ai.react = now + 0.35 + Math.random() * 0.35; }
        want = Math.atan2(target.y - p.y, target.x - p.x) + ai.err;
        if (!(ai.strafeT > now)) { ai.strafeDir = Math.random() < 0.5 ? -1 : 1; ai.strafeT = now + 0.6 + Math.random() * 1.2; }
        const ux = (target.x - p.x) / td, uy = (target.y - p.y) / td;
        const fwd = td > 550 ? 0.7 : td < 280 ? -0.6 : 0;
        mx = ux * fwd - uy * ai.strafeDir * 0.8;
        my = uy * fwd + ux * ai.strafeDir * 0.8;
      } else {
        ai.tgt = null;
        if (!ai.wp || Math.hypot(ai.wp.x - p.x, ai.wp.y - p.y) < 60 || now > ai.wpT) {
          const enemies = [...this.players.values()].filter(q => q.alive && q.team !== p.team);
          if (enemies.length && Math.random() < 0.6) {
            const e = enemies[Math.floor(Math.random() * enemies.length)];
            ai.wp = { x: clamp(e.x + (Math.random() - 0.5) * 400, 80, C.W - 80), y: clamp(e.y + (Math.random() - 0.5) * 400, 80, C.H - 80) };
          } else ai.wp = this.randomPoint();
          ai.wpT = now + 4;
        }
        const dx = ai.wp.x - p.x, dy = ai.wp.y - p.y, d = Math.hypot(dx, dy) || 1;
        mx = dx / d; my = dy / d;
        want = Math.atan2(my, mx);
        // takılma tespiti
        if (ai.lx !== undefined && Math.hypot(p.x - ai.lx, p.y - ai.ly) < 1.5) {
          ai.stuck = (ai.stuck || 0) + dt;
          if (ai.stuck > 0.4) { ai.wp = this.randomPoint(); ai.wpT = now + 4; ai.stuck = 0; }
        } else ai.stuck = 0;
      }
      ai.lx = p.x; ai.ly = p.y;
      const diff = angDiff(p.input.a, want);
      const turn = 7 * dt;
      p.input.a += clamp(diff, -turn, turn);
      p.input.fire = !!target && now > ai.react && Math.abs(angDiff(p.input.a, want)) < 0.12;
      const l = Math.hypot(mx, my);
      p.input.mx = l > 1 ? mx / l : mx; p.input.my = l > 1 ? my / l : my;
    }
  }

  // ---------- AR modu: gerçek dünyada, kamerayla oynanan lazer-tag ----------
  // Her oyuncu göğsüne basılı bir marker (yelek numarası) takar. Kamera marker'ı
  // nişangâhın üstünde görürse isabet sayılır. Konum yok; sadece can, mermi, skor.
  const AR = {
    HP: 100, DMG: 25, CD: 0.25, AMMO: 12, RELOAD: 2, RESPAWN: 8, PROTECT: 3,
    MATCH: 600, WIN: 25, MAX: 16, END_PAUSE: 10,
    // tanıma yöntemi: yüz + kıyafet, sadece yüz, sadece kıyafet ya da yelek marker'ı
    MODES: ['both', 'face', 'cloth', 'marker'],
    FACE_LEN: 128, CLOTH_LEN: 15,
    // yelek numarası (1..16) → ArUco marker id'si (dönmeye karşı güvenli, birbirinden ≥5 bit farklı)
    IDS: [1, 4, 10, 15, 16, 21, 27, 30, 34, 39, 40, 45, 51, 54, 57, 60],
  };

  class ARRoom {
    constructor(code, send, opts = {}) {
      this.code = code; this.send = send; this.mode = 'ar';
      this.idMode = AR.MODES.includes(opts.idMode) ? opts.idMode : 'both';
      this.hostId = null; this.idsDirty = false;
      this.players = new Map(); this.time = 0; this.nextId = 1;
      this.score = { red: 0, blue: 0 }; this.events = [];
      this.phase = 'play'; this.phaseEnd = AR.MATCH;
      this.rosterDirty = true; this.sendAcc = 0;
    }
    humanCount() { return this.players.size; }
    teamSize(t) { let n = 0; for (const p of this.players.values()) if (p.team === t) n++; return n; }
    freeVest(want) {
      const used = new Set([...this.players.values()].map(p => p.vest));
      if (want >= 1 && want <= AR.MAX && !used.has(want)) return want;
      for (let v = 1; v <= AR.MAX; v++) if (!used.has(v)) return v;
      return 0;
    }
    addPlayer(name, bot, extra = {}) {
      const id = this.nextId++;
      const p = {
        id, bot: false, name: String(name || 'Oyuncu').replace(/[<>]/g, '').slice(0, 16) || 'Oyuncu',
        team: extra.team === 'red' || extra.team === 'blue' ? extra.team : (this.teamSize('red') <= this.teamSize('blue') ? 'red' : 'blue'),
        vest: this.freeVest(+extra.vest), hp: AR.HP, alive: true, respawnAt: 0, protectUntil: this.time + AR.PROTECT,
        ammo: AR.AMMO, reloadUntil: 0, lastShot: -9, kills: 0, deaths: 0, face: null, cloth: null,
      };
      if (this.hostId === null) this.hostId = id;
      this.players.set(id, p);
      this.rosterDirty = true; this.idsDirty = true;
      this.send(id, { t: 'welcome', id, code: this.code, mode: 'ar', idMode: this.idMode, host: id === this.hostId, AR });
      return id;
    }
    removePlayer(id) { if (this.players.delete(id)) { this.rosterDirty = true; this.idsDirty = true; } }
    handleInput(id, m) {
      const p = this.players.get(id);
      if (!p || !m) return;
      const now = this.time;
      if (m.t === 'team' && (m.team === 'red' || m.team === 'blue') && m.team !== p.team) {
        p.team = m.team; this.rosterDirty = true;
      } else if (m.t === 'vest') {
        const v = +m.vest;
        if (v >= 1 && v <= AR.MAX && ![...this.players.values()].some(q => q !== p && q.vest === v)) { p.vest = v; this.rosterDirty = true; }
      } else if (m.t === 'ident') {
        // yüz izi (128 sayı) ve kıyafet renk dağılımı; sadece bu odadaki oyunculara gider
        const ok = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
        if (m.face === null || ok(m.face, AR.FACE_LEN)) p.face = m.face && m.face.map(v => Math.round(v * 1000) / 1000);
        if (m.cloth === null || ok(m.cloth, AR.CLOTH_LEN)) p.cloth = m.cloth && m.cloth.map(v => Math.round(v * 1000) / 1000);
        this.idsDirty = true; this.rosterDirty = true;
      } else if (m.t === 'idmode') {
        if (id === this.hostId && AR.MODES.includes(m.idMode)) { this.idMode = m.idMode; this.rosterDirty = true; }
      } else if (m.t === 'reload') {
        if (p.alive && p.ammo < AR.AMMO && now >= p.reloadUntil) p.reloadUntil = now + AR.RELOAD;
      } else if (m.t === 'shot') {
        if (this.phase !== 'play' || !p.alive || now < p.reloadUntil || p.ammo <= 0 || now - p.lastShot < AR.CD * 0.8) return;
        p.lastShot = now; p.ammo--;
        if (p.ammo === 0) p.reloadUntil = now + AR.RELOAD;
        if (now < p.protectUntil) p.protectUntil = now;
        this.events.push({ k: 'shot', a: p.id });
        const v = this.idMode === 'marker'
          ? [...this.players.values()].find(q => q.vest === +m.target)
          : this.players.get(+m.tid);
        if (!v || v === p || !v.alive || v.team === p.team || now < v.protectUntil) return;
        v.hp -= AR.DMG;
        if (v.hp <= 0) {
          v.hp = 0; v.alive = false; v.deaths++; v.respawnAt = now + AR.RESPAWN;
          p.kills++; this.score[p.team]++; this.rosterDirty = true;
          this.events.push({ k: 'kill', a: p.id, v: v.id });
          if (this.score[p.team] >= AR.WIN) this.endMatch();
        } else this.events.push({ k: 'hit', a: p.id, v: v.id });
      }
    }
    tick(dt) {
      this.time += dt;
      const now = this.time;
      if (this.phase === 'end') { if (now >= this.phaseEnd) this.reset(); }
      else {
        for (const p of this.players.values()) {
          if (!p.alive && now >= p.respawnAt) this.revive(p);
          if (p.reloadUntil && now >= p.reloadUntil) { p.reloadUntil = 0; p.ammo = AR.AMMO; }
        }
        if (now >= this.phaseEnd) this.endMatch();
      }
      this.sendAcc += dt;
      if (this.sendAcc >= 0.1 || this.events.length || this.rosterDirty) { this.sendAcc = 0; this.broadcast(); }
    }
    revive(p) { p.alive = true; p.hp = AR.HP; p.ammo = AR.AMMO; p.reloadUntil = 0; p.protectUntil = this.time + AR.PROTECT; }
    endMatch() {
      if (this.phase === 'end') return;
      this.phase = 'end'; this.phaseEnd = this.time + AR.END_PAUSE;
      const s = this.score;
      this.send(null, { t: 'end', winner: s.red > s.blue ? 'red' : s.blue > s.red ? 'blue' : 'draw', score: [s.red, s.blue] });
    }
    reset() {
      this.score = { red: 0, blue: 0 }; this.phase = 'play'; this.phaseEnd = this.time + AR.MATCH;
      for (const p of this.players.values()) { p.kills = 0; p.deaths = 0; this.revive(p); }
      this.rosterDirty = true;
      this.send(null, { t: 'start' });
    }
    broadcast() {
      if (this.rosterDirty) {
        this.rosterDirty = false;
        this.send(null, {
          t: 'roster', idMode: this.idMode, host: this.hostId,
          list: [...this.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, vest: p.vest, k: p.kills, d: p.deaths, rf: !!p.face, rc: !!p.cloth })),
        });
      }
      if (this.idsDirty) {
        this.idsDirty = false;
        this.send(null, { t: 'ids', list: [...this.players.values()].map(p => ({ id: p.id, face: p.face, cloth: p.cloth })) });
      }
      const now = this.time;
      this.send(null, {
        t: 'as', tm: Math.round(now * 1000), tl: Math.max(0, Math.ceil(this.phaseEnd - now)), ph: this.phase,
        sc: [this.score.red, this.score.blue], e: this.events,
        p: [...this.players.values()].map(p => [p.id, p.hp, p.alive ? 1 : 0, now < p.protectUntil ? 1 : 0, p.ammo,
          p.reloadUntil > now ? 1 : 0, p.alive ? 0 : Math.ceil(p.respawnAt - now)]),
      });
      this.events = [];
    }
  }

  // ArUco marker desenini çiz (yazdırma ve ekranda gösterme için). 1 = beyaz hücre.
  const MARKER_WORDS = [[1, 0, 0, 0, 0], [1, 0, 1, 1, 1], [0, 1, 0, 0, 1], [0, 1, 1, 1, 0]];
  function markerBits(id) { return [0, 1, 2, 3, 4].map(i => MARKER_WORDS[(id >> (2 * (4 - i))) & 3]); }
  function drawMarker(ctx, vest, x, y, size) {
    const bits = markerBits(AR.IDS[vest - 1]), c = size / 7;
    ctx.fillStyle = '#000'; ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#fff';
    const R = Math.round;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      if (!bits[i][j]) continue;
      const x0 = R(x + (j + 1) * c), y0 = R(y + (i + 1) * c);
      ctx.fillRect(x0, y0, R(x + (j + 2) * c) - x0, R(y + (i + 2) * c) - y0);
    }
  }

  const api = { C, Room, AR, ARRoom, markerBits, drawMarker, buildMap, resolveCircle, rayRect, traceLaser, angDiff, clamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LaserGame = api;
})(typeof self !== 'undefined' ? self : this);
