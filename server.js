// Lazer Arena — çevrimiçi çok oyunculu sunucu
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { C, Room } = require('./shared/game.js');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const STATIC = {
  '/': 'public/index.html',
  '/index.html': 'public/index.html',
  '/client.js': 'public/client.js',
  '/style.css': 'public/style.css',
  '/shared/game.js': 'shared/game.js',
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const file = STATIC[url];
  if (!file) { res.writeHead(404); return res.end('Bulunamadı'); }
  fs.readFile(path.join(ROOT, file), (err, data) => {
    if (err) { res.writeHead(500); return res.end('Hata'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const rooms = new Map(); // code -> { room, sockets: Map<playerId, ws> }

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

function createRoom(isPublic) {
  const code = makeCode();
  const entry = { sockets: new Map() };
  entry.room = new Room(code, (to, msg) => {
    const data = JSON.stringify(msg);
    if (to === null) { for (const ws of entry.sockets.values()) if (ws.readyState === 1) ws.send(data); }
    else { const ws = entry.sockets.get(to); if (ws && ws.readyState === 1) ws.send(data); }
  }, { isPublic });
  rooms.set(code, entry);
  return entry;
}

const wss = new WebSocketServer({ server, maxPayload: 4096 });

wss.on('connection', (ws) => {
  let entry = null, pid = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join' && !entry) {
      if (m.mode === 'create') entry = createRoom(false);
      else if (m.mode === 'join') {
        entry = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!entry) return ws.send(JSON.stringify({ t: 'error', msg: 'Oda bulunamadı.' }));
      } else {
        entry = [...rooms.values()].find(e => e.room.isPublic && e.room.humanCount() < 8) || createRoom(true);
      }
      if (entry.room.humanCount() >= C.MAX_HUMANS) {
        entry = null;
        return ws.send(JSON.stringify({ t: 'error', msg: 'Oda dolu.' }));
      }
      // socket kaydını welcome mesajından önce yapabilmek için id'yi önceden tahmin et
      const nextId = entry.room.nextId;
      entry.sockets.set(nextId, ws);
      pid = entry.room.addPlayer(m.name, false);
      if (pid !== nextId) { entry.sockets.delete(nextId); entry.sockets.set(pid, ws); }
      return;
    }
    if (entry && pid) entry.room.handleInput(pid, m);
  });

  ws.on('close', () => {
    if (!entry) return;
    entry.sockets.delete(pid);
    entry.room.removePlayer(pid);
    if (entry.room.humanCount() === 0) rooms.delete(entry.room.code);
  });
});

// oyun döngüsü
const dt = 1 / C.TICK;
setInterval(() => { for (const e of rooms.values()) e.room.tick(dt); }, 1000 / C.TICK);

// kopan bağlantıları temizle
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 15000);

server.listen(PORT, () => console.log(`Lazer Arena http://localhost:${PORT} adresinde çalışıyor`));
