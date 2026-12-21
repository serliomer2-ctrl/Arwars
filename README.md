# Lazer Arena ⚡

Tarayıcıda oynanan neon **lazer-tag** oyunu. İki mod var:

- **Arena (online):** Kırmızı ve Mavi takımlar yukarıdan görünen bir arenada birbirine lazer atar. **Camgöbeği duvarlar aynadır**, lazeri sektirir.
- **AR modu (gerçek dünyada):** Telefonun arka kamerası açılır. Herkes göğsüne basılı bir **yelek marker'ı** takar. Rakibin marker'ını nişangâha getirip ateş edersin, kamera kimi vurduğunu marker'dan anlar.

Sunucu gerekmez: oyun **GitHub Pages** üzerinde çalışır. Online bağlantı **WebRTC (PeerJS)** ile eşler arasında kurulur; odayı kuran oyuncunun tarayıcısı oyunu yönetir.

## GitHub Pages'te yayınlama
1. Bu dosyaları depoya gönder (`index.html` deponun kökünde olmalı).
2. GitHub'da depo → **Settings → Pages**.
3. **Source:** *Deploy from a branch* → dal: `main` (ya da bu dosyaların olduğu dal) → klasör: `/ (root)` → **Save**.
4. 1–2 dakika sonra oyun `https://<kullanıcı-adın>.github.io/<depo-adı>/` adresinde açılır.

Kamera sadece HTTPS'te çalışır; GitHub Pages zaten HTTPS'tir.

## Arena
- **Hızlı Oyun:** herkese açık bir odaya katılır, yoksa kendisi kurar.
- **Arena Odası Kur:** 4 haneli kodu arkadaşlarına gönder, onlar **Katıl** ile gelir.
- 5 dakika ya da 30 skor. 3 isabet = elenme, 3 sn sonra yeniden doğuş.
- Oda 6 kişiden azsa **botlar** boşluğu doldurur. Can paketleri, mini harita, skor tablosu.
- **Bilgisayar:** WASD hareket · fare nişan · tık/Boşluk ateş · Tab skor tablosu
- **Telefon:** sol parmak hareket, sağ parmak nişan ve ateş (yatay tut)

## AR modu
1. **Marker'ları yazdır:** menüdeki *Yelek marker'larını yazdır* bağlantısı (`markers.html`). Her A4 sayfaya bir marker basılır.
2. Herkes kendi numarasının marker'ını **göğsüne** takar ve menüde aynı yelek numarasını seçer.
3. Bir kişi **AR Odası Kur**'a basar, diğerleri kodla **Katıl**'a basar. Ayarlar menüsünden (☰) takım ve yelek değiştirilebilir.
4. Rakibin marker'ı nişangâha gelince nişangâh kırmızı olur, **ATEŞ** ile vur.
   - 4 isabet = elenme, 8 sn sonra geri dönersin (3 sn koruma).
   - Şarjörde 12 atış var. Değiştirmek için ⟳ ya da R tuşu.
   - Maç 10 dakika ya da 25 skor.

İpuçları: aydınlık ortamda oynayın. Marker'lar düz durmalı ve etraflarındaki beyaz kenar kesilmemeli. Kamera marker'ı ne kadar büyük görürse o kadar uzaktan algılar.

## Bilinmesi gerekenler
- Odayı kuran oyuncu çıkarsa oda kapanır. Oda kuran telefonda oyunu açık tutun (sekme arka plana alınırsa oyun yavaşlar).
- Eşleşme için PeerJS'in ücretsiz genel sunucusu kullanılır. Bazı şirket/okul ağları WebRTC'yi engelleyebilir.

## Yerelde deneme
```bash
node dev-server.js
```
Sonra `http://localhost:8080` adresini aç. Kendi PeerJS sunucunla test etmek için adresin sonuna `?peer=localhost:9000` ekle.

`npm run build:standalone` komutu sunucusuz, tek dosyalık (sadece botlara karşı) bir sürüm üretir: `dist/lazer-arena.html`.

## Dosyalar
- `index.html`, `style.css`: menü ve arayüz
- `game.js`: oyun kuralları, fizik, lazer sekmesi, bot yapay zekâsı, AR odası kuralları, marker çizimi
- `net.js`: P2P bağlantı (oda kurma, katılma, hızlı oyun)
- `client.js`: arena istemcisi (çizim, kontroller)
- `ar.js`: AR modu (kamera, marker tespiti, nişan, ateş)
- `markers.html`: yazdırılabilir yelek marker'ları
- `vendor/`: PeerJS 1.5.5 (MIT) ve js-aruco 0.1.0 (MIT)
