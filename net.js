// P2P ağ katmanı (WebRTC / PeerJS). Sunucu gerekmez: odayı kuran oyuncunun
// tarayıcısı oyunu simüle eder, diğerleri ona bağlanır. GitHub Pages'te çalışır.
(() => {
  'use strict';
  const PREFIX = 'lazerarena-v1-';
  const TICK = 30;

  // Test için kendi PeerJS sunucun: ?peer=localhost:9000
  function peerOpts() {
    const q = new URLSearchParams(location.search).get('peer');
    if (!q) return { debug: 0 };
    const [host, port] = q.split(':');
    return { host, port: +port || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost', debug: 0 };
  }

  const randCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

  const errText = (e) => ({
    'peer-unavailable': 'Oda bulunamadı. Kodu kontrol et.',
    'network': 'İnternet bağlantısı yok ya da eşleşme sunucusuna ulaşılamıyor.',
    'server-error': 'Eşleşme sunucusuna ulaşılamıyor. Biraz sonra tekrar dene.',
    'browser-incompatible': 'Tarayıcın WebRTC desteklemiyor.',
    'socket-error': 'Eşleşme sunucusu bağlantısı koptu.',
  }[e && e.type] || 'Bağlantı hatası: ' + ((e && (e.type || e.message)) || e));

  // ---- Host: odayı bu tarayıcıda çalıştır ----
  // makeRoom(code, send) → Room/ARRoom; onMsg: yerel oyuncuya gelen mesajlar
  function host({ makeRoom, name, extra, onMsg, onFail, fixedId, maxHumans = 10 }) {
    let tries = 0, peer, room, iv, localId = null, closed = false;
    const conns = new Map(); // oyuncu id → DataConnection

    const start = () => {
      const code = fixedId || randCode();
      peer = new Peer(PREFIX + code, peerOpts());
      peer.on('open', () => {
        room = makeRoom(code, (to, msg) => {
          if (to === null || to === localId || (msg.t === 'welcome' && localId === null)) onMsg(msg);
          if (to === null) { for (const c of conns.values()) if (c.open) c.send(msg); }
          else { const c = conns.get(to); if (c && c.open) c.send(msg); }
        });
        localId = room.addPlayer(name, false, extra);
        let last = performance.now();
        // arka planda sekme yavaşlasa bile gerçek geçen süreyi simüle et
        iv = setInterval(() => {
          const now = performance.now();
          let steps = Math.min(15, Math.round((now - last) / (1000 / TICK)));
          last += steps * (1000 / TICK);
          if (now - last > 1000) last = now;
          while (steps-- > 0) room.tick(1 / TICK);
        }, 1000 / TICK);
      });
      peer.on('connection', (c) => {
        let pid = null;
        c.on('data', (m) => {
          if (!m || typeof m !== 'object') return;
          if (m.t === 'join' && pid === null) {
            if (room.humanCount() >= maxHumans) { c.send({ t: 'error', msg: 'Oda dolu.' }); setTimeout(() => c.close(), 300); return; }
            const predicted = room.nextId;
            conns.set(predicted, c);
            pid = room.addPlayer(m.name, false, m);
            if (pid !== predicted) { conns.delete(predicted); conns.set(pid, c); }
          } else if (pid !== null) room.handleInput(pid, m);
        });
        c.on('close', () => { if (pid !== null) { conns.delete(pid); room.removePlayer(pid); pid = null; } });
      });
      peer.on('error', (e) => {
        if (e.type === 'unavailable-id') {
          peer.destroy();
          if (fixedId) return onFail({ taken: true });
          if (++tries < 5) return start();
        }
        if (e.type === 'peer-unavailable') return; // kopan bir misafir, önemsiz
        if (!closed && !room) onFail({ msg: errText(e) });
      });
      peer.on('disconnected', () => { if (!closed) peer.reconnect(); });
    };
    start();
    return {
      send: (m) => room && localId !== null && room.handleInput(localId, m),
      close: () => { closed = true; clearInterval(iv); for (const c of conns.values()) c.close(); peer && peer.destroy(); },
    };
  }

  // ---- Misafir: bir odaya bağlan ----
  function join({ code, name, extra, onMsg, onFail, onClose }) {
    let closed = false, opened = false, conn;
    const peer = new Peer(peerOpts());
    const timer = setTimeout(() => { if (!opened && !closed) { closed = true; peer.destroy(); onFail({ msg: 'Odaya bağlanılamadı (zaman aşımı).' }); } }, 15000);
    peer.on('open', () => {
      conn = peer.connect(PREFIX + code, { serialization: 'json', reliable: true });
      conn.on('open', () => { opened = true; clearTimeout(timer); conn.send({ ...extra, t: 'join', name }); });
      conn.on('data', (m) => {
        if (m && m.t === 'error') { closed = true; peer.destroy(); return onFail({ msg: m.msg, full: m.msg === 'Oda dolu.' }); }
        onMsg(m);
      });
      conn.on('close', () => { if (!closed) { closed = true; peer.destroy(); onClose('Oda sahibi oyundan çıktı ya da bağlantı koptu.'); } });
    });
    peer.on('error', (e) => {
      if (closed) return;
      closed = true; clearTimeout(timer); peer.destroy();
      if (opened) onClose(errText(e)); else onFail({ msg: errText(e), missing: e.type === 'peer-unavailable' });
    });
    return {
      send: (m) => { if (conn && conn.open) conn.send(m); },
      close: () => { closed = true; clearTimeout(timer); peer.destroy(); },
    };
  }

  // ---- Hızlı oyun: herkese açık oda numaralarını sırayla dene ----
  function quick({ makeRoom, name, onMsg, onFail, onClose }) {
    let n = 1, cur = null;
    const tryNext = () => {
      if (n > 6) return onFail({ msg: 'Açık oda bulunamadı. Biraz sonra tekrar dene.' });
      const id = 'PUB' + n;
      // önce mevcut açık odaya katılmayı dene; yoksa odayı biz kuralım
      cur = join({
        code: id, name, extra: {}, onMsg, onClose,
        onFail: (r) => {
          if (r.missing) {
            cur = host({ makeRoom, name, onMsg, fixedId: id, onFail: (h) => { if (h.taken) { tryNext(); } else onFail(h); } });
          } else if (r.full) { n++; tryNext(); }
          else onFail(r);
        },
      });
    };
    tryNext();
    return { send: (m) => cur && cur.send(m), close: () => cur && cur.close() };
  }

  window.Net = { host, join, quick };
})();
