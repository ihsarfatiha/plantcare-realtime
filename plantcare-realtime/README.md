# PlantCare AI — Realtime

Aplikasi web terpisah untuk klasifikasi penyakit daun secara **realtime di perangkat**.
Pratinjau kamera memakai TensorFlow Lite (WASM) langsung di browser, tanpa mengirim
frame ke server. Tombol **Analisis detail** mengirim satu frame ke server Flask utama
untuk menghitung **Grad-CAM++**.

## Menjalankan

Butuh dua proses.

1. Server model dan Grad-CAM++ (folder `web/web`):

   ```powershell
   cd "C:\CP - BERSAMA\web\web"
   python app.py
   ```

   Server berjalan di `http://127.0.0.1:8000`.

2. Server realtime (folder ini):

   ```powershell
   cd "C:\CP - BERSAMA\web-realtime"
   python serve.py
   ```

   Buka `http://127.0.0.1:8011`.

`serve.py` menyajikan berkas statis dan meneruskan `/api/*` ke server di port 8000.
Jika server analisis tidak berjalan, pratinjau kamera tetap bekerja; hanya tombol
analisis detail yang menampilkan pesan galat.

## Cara kerja

- **Pratinjau kamera**: `getUserMedia` → canvas 224×224 → TFLite WASM di perangkat.
  Target 10–30 fps, dapat diubah di panel Kinerja.
- **Stabilisasi**: probabilitas dirata-ratakan dari 6 frame terakhir; label utama
  baru dikunci setelah kelas teratas bertahan 3 frame.
- **Analisis detail**: satu frame (center-crop, JPEG) dikirim ke `/api/predict`.
  Server mengembalikan label, seluruh probabilitas, dan peta Grad-CAM++.

## Model pratinjau

| Komoditas | Model pratinjau | Akurasi | Catatan |
|---|---|---|---|
| Cabai | MobileNetV3-Small | 98,17% | model aktif |
| Kentang | MobileNetV3-Small | 97,57% | pratinjau cepat; detail memakai EfficientNetV2-B0 (98,85%) |
| Terong | MobileNetV3-Large | 87,34% | rata-rata 5-fold |

EfficientNetV2-B0 untuk kentang membutuhkan sekitar 178 ms per frame di WASM
(±5,6 fps), sehingga tidak cocok untuk pratinjau 10–30 fps. Model tersebut tetap
dipakai saat analisis detail di server.

## Struktur

```
web-realtime/
├── index.html
├── styles.css
├── app.js
├── serve.py
├── vendor/            # TensorFlow.js, TFLite WASM
└── models/            # model.tflite + labels.json untuk pratinjau
```

## Jika kamera hitam

- Buka dropdown **Kamera** di bawah pratinjau, lalu pilih kamera utama
  (biasanya berlabel **Integrated Camera**, **USB Video Device**, atau nama webcam),
  bukan **IR Camera**, **Windows Hello**, atau **Virtual Camera**.
- Aplikasi otomatis menghindari kamera berlabel IR/Windows Hello/Virtual dan
  beralih ke kamera utama bila tersedia.
- Jika hanya ada satu kamera: periksa penutup fisik kamera, buka
  **Windows Settings → Privacy & security → Camera**, dan tutup aplikasi lain
  yang sedang memakai kamera (Teams, Zoom, Camera).
- Frame yang terlalu gelap ditandai **Gambar gelap**; aplikasi tidak menampilkan
  label penyakit dari frame hitam.

## Catatan

- Kamera hanya dapat diakses lewat `localhost` atau HTTPS.
- Frame kamera tidak disimpan. Hanya tombol analisis detail yang mengirim satu frame.
- Hasil adalah bantuan skrining, bukan diagnosis final.
- Untuk menguji kecepatan model, buka `http://127.0.0.1:8011/bench.html`
  (opsional; tidak dipakai aplikasi).
