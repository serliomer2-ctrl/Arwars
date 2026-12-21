# Lazer Arena ⚡

Tarayıcıda oynanan, çevrimiçi çok oyunculu neon **lazer-tag** oyunu. Kırmızı ve Mavi takımlar arenada birbirine lazer atar; **camgöbeği duvarlar aynadır** ve lazeri sektirir (en fazla 3 sekme). Kurulum gerektirmez: telefon ve bilgisayar tarayıcısında açılır.

## Özellikler
- **Çevrimiçi oyun**: Hızlı Oyun (açık odaya katıl), Oda Kur (4 haneli kodu arkadaşlarına gönder), Odaya Katıl
- **Takım maçı**: 5 dakika ya da 30 skor; 3 isabet = elenme, 3 sn sonra yeniden doğuş (1,5 sn koruma)
- **Botlar**: oda 6 kişiden azsa botlar boşlukları doldurur, gerçek oyuncu gelince çekilir
- **Can paketleri**, mini harita (düşman ateş edince görünür), skor tablosu, ses efektleri
- **Mobil**: sol parmak hareket, sağ parmak nişan/ateş (telefonu yatay tut)
- **Çevrimdışı mod**: sunucu olmadan botlara karşı

## Kontroller (bilgisayar)
WASD / ok tuşları hareket · Fare nişan · Sol tık veya Boşluk ateş · Tab skor tablosu

## Çalıştırma
```bash
npm install
npm start
```
Sonra tarayıcıda `http://localhost:3000` adresini aç. Aynı Wi‑Fi'daki telefonlardan `http://<bilgisayarın-IP'si>:3000` ile katılabilirsiniz.

## İnternette yayınlama
Herhangi bir Node.js barındırma hizmetinde (Render, Railway, Fly.io vb.) çalışır: başlatma komutu `npm start`, port `PORT` ortam değişkeninden okunur. WebSocket desteği gerekir (bu hizmetlerin hepsinde var).

## Tek dosyalık çevrimdışı sürüm
```bash
npm run build:standalone
```
`dist/lazer-arena.html` dosyası sunucusuz, botlara karşı oynanır.

## Yapı
- `shared/game.js` — oyun kuralları, fizik, lazer sekmesi, bot yapay zekâsı (sunucu ve tarayıcı ortak kullanır)
- `server.js` — HTTP + WebSocket sunucusu, odalar, 30 Hz oyun döngüsü
- `public/` — istemci (canvas çizim, girdi, ara değerleme, arayüz)
