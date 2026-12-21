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
Telefonun arka kamerasıyla gerçek dünyada oynanır. Odayı kuran kişi oyuncuların **nasıl tanınacağını** seçer (oyun sırasında ☰ menüsünden değiştirebilir):

| Yöntem | Nasıl çalışır | İyi yanı | Zayıf yanı |
|---|---|---|---|
| **Yüz + kıyafet** (önerilen) | Önce yüze bakar, yüz görünmüyorsa kıyafet rengine | En esnek yöntem | İki model birden yüklenir (≈11 MB) |
| **Sadece yüz** | Selfie ile kaydedilen yüzle karşılaştırır | Ekipman gerekmez | Arkası dönük kişi vurulamaz, menzil kısa |
| **Sadece kıyafet** | Kaydedilen tişört renkleriyle karşılaştırır | Arkadan da çalışır | Aynı renk giyinenler karıştırılabilir |
| **Yelek marker'ı** | Göğse takılan basılı desen | En güvenilir, en hafif | Yazıcı gerekir (`markers.html`) |

1. Bir kişi **AR Odası Kur**'a basar, diğerleri kodla **Katıl**'a basar.
2. Odaya giren herkes **kendini bir kez tanıtır**: telefonu kolunu uzatarak tutar ve *Tara ve kaydet*'e basar. Yüzü ve tişörtünün üst kısmı görünmeli. Kıyafeti daha iyi kaydetmek için bir arkadaş arka kamerayla da çekebilir.
3. Rakip nişangâhın üstüne gelince adı görünür ve nişangâh kırmızı olur. **ATEŞ** ile vur.
   - 4 isabet = elenme, 8 sn sonra geri dönersin (3 sn koruma).
   - Şarjörde 12 atış var. Değiştirmek için ⟳ ya da R tuşu.
   - Maç 10 dakika ya da 25 skor.

İpuçları: aydınlık ortamda oynayın. Kıyafet modunda takım arkadaşlarının birbirinden farklı renkler giymesi tanımayı kolaylaştırır.

**Gizlilik:** yüz ve kıyafet bilgisi sayısal bir iz olarak sadece odadaki oyuncuların telefonlarına gider. Fotoğraf gönderilmez ve hiçbir yere kaydedilmez. Tanıma tamamen telefonda çalışır.

## Bilinmesi gerekenler
- Odayı kuran oyuncu çıkarsa oda kapanır. Oda kuran telefonda oyunu açık tutun (sekme arka plana alınırsa oyun yavaşlar).
- Eşleşme için PeerJS'in ücretsiz genel sunucusu kullanılır. Bazı şirket/okul ağları WebRTC'yi engelleyebilir.
- Yüz ve kıyafet tanıma ilk açılışta yapay zekâ modellerini indirir (en fazla ≈11 MB, sonra tarayıcı önbelleğinden gelir). Eski telefonlarda tanıma yavaş olabilir; o durumda "Yelek marker'ı" yöntemi daha akıcıdır.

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
- `ar.js`: AR modu (kamera, kayıt ekranı, nişan, ateş)
- `ai.js`: yapay zekâ ile oyuncu tanıma (yüz izi, kişi tespiti, kıyafet renk izi)
- `models/`: yüz tanıma (face-api) ve kişi tespiti (COCO-SSD, 8 bit sıkıştırılmış) modelleri
- `markers.html`: yazdırılabilir yelek marker'ları
- `vendor/`: PeerJS 1.5.5 (MIT), js-aruco 0.1.0 (MIT), face-api 1.7.15 (MIT), COCO-SSD 2.2.3 (Apache-2.0)
