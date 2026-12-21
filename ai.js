// Yapay zekâ ile oyuncu tanıma: yüz (face-api) ve kıyafet rengi (COCO-SSD kişi tespiti).
// Modeller sadece gerektiğinde, ilk kullanımda yüklenir.
(() => {
  'use strict';
  const FACE_MAX = 0.55;      // yüz izleri arası mesafe bunun altındaysa aynı kişi
  const FACE_GAP = 0.05;      // en yakın ile ikinci en yakın arası fark
  const CLOTH_MIN = 0.6;      // kıyafet benzerliği (0..1) en az bu
  const CLOTH_GAP = 0.1;
  const WORK = 640;           // analiz çözünürlüğü (uzun kenar)

  let faceReady = false, personModel = null, loading = null;
  const work = document.createElement('canvas');
  const wctx = work.getContext('2d', { willReadFrequently: true });

  const loadScript = (src) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => rej(new Error(src + ' yüklenemedi')); document.head.append(s);
  });

  // need: { face: bool, cloth: bool }, onStep(metin)
  async function load(need, onStep = () => { }) {
    while (loading) await loading.catch(() => { });
    loading = (async () => {
      if (!window.faceapi) { onStep('Yapay zekâ motoru yükleniyor…'); await loadScript('vendor/face-api.js'); }
      const tf = window.faceapi.tf;
      if (!window.tf) window.tf = tf;
      if (tf.getBackend() !== 'webgl') { await tf.setBackend('webgl').catch(() => { }); }
      await tf.ready();
      if (need.face && !faceReady) {
        onStep('Yüz tanıma modeli yükleniyor (≈6,5 MB)…');
        await faceapi.nets.tinyFaceDetector.loadFromUri('models/face');
        await faceapi.nets.faceLandmark68TinyNet.loadFromUri('models/face');
        await faceapi.nets.faceRecognitionNet.loadFromUri('models/face');
        faceReady = true;
      }
      if (need.cloth && !personModel) {
        onStep('Kişi tespit modeli yükleniyor (≈4,5 MB)…');
        if (!window.cocoSsd) await loadScript('vendor/coco-ssd.min.js');
        personModel = await cocoSsd.load({ modelUrl: 'models/person/model.json' });
      }
      onStep('');
    })();
    try { await loading; } finally { loading = null; }
  }

  // ---- Kıyafet renk izi: 12 renk tonu + siyah/gri/beyaz = 15 kutu ----
  function clothSig(x, y, w, h) {
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    w = Math.min(work.width - x, Math.floor(w)); h = Math.min(work.height - y, Math.floor(h));
    if (w < 10 || h < 10) return null;
    const d = wctx.getImageData(x, y, w, h).data, bins = new Array(15).fill(0);
    let n = 0;
    for (let i = 0; i < d.length; i += 8) {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, s = mx ? (mx - mn) / mx : 0;
      if (s > 0.25 && v > 0.2) {
        let hue;
        if (mx === r) hue = ((g - b) / (mx - mn)) % 6; else if (mx === g) hue = (b - r) / (mx - mn) + 2; else hue = (r - g) / (mx - mn) + 4;
        hue = (hue * 60 + 360) % 360;
        bins[Math.floor(hue / 30) % 12]++;
      } else bins[v < 0.25 ? 12 : v < 0.65 ? 13 : 14]++;
      n++;
    }
    return n ? bins.map(c => c / n) : null;
  }
  const clothSim = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]); return s; };
  const faceDist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return Math.sqrt(s); };

  // Görüntüdeki kişileri bul. Sonuç koordinatları kaynak (video) pikselinde.
  // need: { face, cloth }
  async function analyze(src, need) {
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
    if (!sw || !sh) return [];
    const k = Math.min(1, WORK / Math.max(sw, sh));
    work.width = Math.round(sw * k); work.height = Math.round(sh * k);
    wctx.drawImage(src, 0, 0, work.width, work.height);
    const people = [];
    if (need.cloth && personModel) {
      const dets = await personModel.detect(work, 8, 0.45);
      for (const d of dets) if (d.class === 'person') {
        const [x, y, w, h] = d.bbox;
        people.push({ x, y, w, h, face: null, faceBox: null, cloth: clothSig(x + w * 0.28, y + h * 0.22, w * 0.44, h * 0.28) });
      }
    }
    if (need.face && faceReady) {
      const faces = await faceapi.detectAllFaces(work, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 }))
        .withFaceLandmarks(true).withFaceDescriptors();
      for (const f of faces) {
        const b = f.detection.box, cx = b.x + b.width / 2, cy = b.y + b.height / 2;
        let owner = null;
        for (const p of people) if (!p.face && cx > p.x && cx < p.x + p.w && cy > p.y && cy < p.y + p.h * 0.4) { owner = p; break; }
        if (!owner) {
          // kişi kutusu yoksa vücudu yüzden tahmin et
          owner = { x: cx - b.width * 1.6, y: b.y - b.height * 0.3, w: b.width * 3.2, h: b.height * 7, face: null, cloth: null };
          if (need.cloth) owner.cloth = clothSig(cx - b.width * 0.8, b.y + b.height * 1.5, b.width * 1.6, b.height * 1.6);
          people.push(owner);
        }
        owner.face = Array.from(f.descriptor);
        owner.faceBox = { x: b.x, y: b.y, w: b.width, h: b.height };
      }
    }
    // kaynak piksele çevir
    for (const p of people) {
      p.x /= k; p.y /= k; p.w /= k; p.h /= k;
      if (p.faceBox) { p.faceBox.x /= k; p.faceBox.y /= k; p.faceBox.w /= k; p.faceBox.h /= k; }
    }
    return people;
  }

  // Kişiyi kayıtlı oyuncularla eşleştir. ids: Map(id → {face, cloth}); use: { face, cloth }
  // Oyuncunun kendisi de adaydır: kendine benzeyen biri (aynı renk tişört) yanlışlıkla başkası sanılmasın.
  // Sonuç kendisiyse çağıran taraf onu hedef olarak saymaz.
  function identify(person, ids, selfId, use) {
    if (use.face && person.face) {
      let best = null, bd = Infinity, sd = Infinity;
      for (const [id, r] of ids) {
        if (!r.face) continue;
        const d = faceDist(person.face, r.face);
        if (d < bd) { sd = bd; bd = d; best = id; } else if (d < sd) sd = d;
      }
      if (best !== null && bd < FACE_MAX && sd - bd > FACE_GAP) return { id: best, how: 'face' };
    }
    if (use.cloth && person.cloth) {
      let best = null, bs = -1, ss = -1;
      for (const [id, r] of ids) {
        if (!r.cloth) continue;
        const s = clothSim(person.cloth, r.cloth);
        if (s > bs) { ss = bs; bs = s; best = id; } else if (s > ss) ss = s;
      }
      if (best !== null && bs >= CLOTH_MIN && bs - ss > CLOTH_GAP) return { id: best, how: 'cloth' };
    }
    return null;
  }

  // Kayıt: birkaç kareden ortalama yüz izi ve kıyafet izi çıkar (en büyük kişi)
  async function enroll(src, need, frames = 4, onFrame = () => { }) {
    const faces = [], cloths = [];
    for (let i = 0; i < frames; i++) {
      const ppl = await analyze(src, need);
      const main = ppl.sort((a, b) => (b.faceBox ? b.faceBox.w : 0) - (a.faceBox ? a.faceBox.w : 0) || b.w * b.h - a.w * a.h)[0];
      if (main) { if (main.face) faces.push(main.face); if (main.cloth) cloths.push(main.cloth); }
      onFrame(i + 1, frames, main);
      await new Promise(r => setTimeout(r, 150));
    }
    const avg = (arr) => arr.length ? arr[0].map((_, j) => arr.reduce((s, a) => s + a[j], 0) / arr.length) : null;
    return { face: need.face ? avg(faces) : null, cloth: need.cloth ? avg(cloths) : null };
  }

  window.Recog = { load, analyze, identify, enroll, _clothSim: clothSim, _faceDist: faceDist };
})();
