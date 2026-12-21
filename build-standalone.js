// Sunucusuz, tek dosyalık (botlara karşı) sürüm üretir: dist/lazer-arena.html
const fs = require('fs');
const path = require('path');
const r = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
let html = r('index.html')
  .replace('</title>', '</title>\n<meta name="claude:search" content="Lazer Arena, neon ışıklı bir lazer-tag arena oyunu. Kırmızı ve mavi takımlar yukarıdan görünen bir haritada birbirine lazer atar; camgöbeği aynalar ışını sektirir. Bu sürümde botlara karşı oynanır; klavye-fare ve telefonda dokunmatik joystick desteklenir.">')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${r('style.css')}</style>`)
  .replace(/<script src="vendor\/[^"]+"><\/script>\n|<script src="(net|ar|ai)\.js"><\/script>\n/g, '')
  .replace('<script src="game.js"></script>', () => `<script>window.LAZER_OFFLINE_ONLY = true;</script>\n<script>\n${r('game.js')}</script>`)
  .replace('<script src="client.js"></script>', () => `<script>\n${r('client.js')}</script>`);
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/lazer-arena.html'), html);
console.log('dist/lazer-arena.html oluşturuldu');
