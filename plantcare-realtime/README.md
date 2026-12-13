# PlantCare AI — Realtime

Aplikasi web terpisah untuk klasifikasi penyakit daun secara **realtime di perangkat**.
Pratinjau kamera memakai TensorFlow Lite (WASM) langsung di browser, tanpa mengirim
frame ke server. Tombol **Analisis detail** mengirim satu frame ke server Flask utama
untuk menghitung peta XAI **Grad-CAM++** pada komoditas yang sedang aktif. Metode XAI
diseragamkan untuk ketiga komoditas; yang berbeda hanya model dan kelasnya. Laporan
individu tetap memakai metode masing-masing (kentang Grad-CAM, terong Grad-CAM++,
cabai membandingkan Grad-CAM dan Grad-CAM++).

## Menjalankan

Cara termudah: jalankan server web utama (folder `web`), lalu pilih
**Deteksi Realtime** di navigasi utama. Server yang sama menyajikan halaman
realtime di `http://127.0.0.1:8000/realtime/`.

```powershell
cd "D:\Semester_7\Capstone Project\website\plantcare-realtime\web"
python app.py
```

Server berjalan di `http://127.0.0.1:8000`. Halaman realtime memakai
`/realtime/` dan API detail memakai `/realtime/api/predict`, jadi tidak perlu
proses server kedua.

Alternatif: menjalankan server realtime terpisah (folder ini) dengan dua proses.

1. Server model dan XAI (folder `web`):

   ```powershell
   cd "D:\Semester_7\Capstone Project\website\plantcare-realtime\web"
   python app.py
   ```

   Server berjalan di `http://127.0.0.1:8000`.

2. Server realtime (folder ini, `plantcare-realtime/plantcare-realtime`):

   ```powershell
   cd "D:\Semester_7\Capstone Project\website\plantcare-realtime\plantcare-realtime"
   python serve.py
   ```

   Buka `http://127.0.0.1:8011`.

`serve.py` menyajikan berkas antarmuka dan meneruskan `/api/*` ke server di port 8000.
Jika server analisis tidak berjalan, pratinjau kamera tetap bekerja; hanya tombol
analisis detail yang menampilkan pesan galat.

Model pratinjau dibaca dari `models/<komoditas>__<arsitektur>/`. Daftar model aktif,
akurasi, dan metode XAI (`xai_method`) berasal dari registry terpusat di
`../config/models.json`; jangan menyunting daftar model secara terpisah di README
atau JavaScript.

## Cara kerja

- **Pratinjau kamera**: `getUserMedia` → canvas 224×224 → TFLite WASM di perangkat.
  Target 10–30 fps, dapat diubah di panel Kinerja.
- **Stabilisasi**: probabilitas dirata-ratakan dari 6 frame terakhir; label utama
  baru dikunci setelah kelas teratas bertahan 3 frame.
- **Kalibrasi & abstention**: probabilitas dilembutkan dengan temperature scaling
  (`softmax(log(p)/T)`, `T = 1,35`), lalu frame ditolak menjadi **Belum yakin** bila
  keyakinan < 55%, margin dua kelas teratas < 0,12, entropi ternormalisasi > 0,72,
  area daun < 12%, gambar buram, atau cahaya di luar rentang. Nilai `T` adalah pilihan
  konservatif, bukan hasil fitting pada set validasi.
- **Kualitas frame**: area daun (rasio piksel tersaturasi), ketajaman (varians
  Laplacian pada grid sampel), dan cahaya (luminance + rasio overexposure) diperiksa
  tiap frame. Peringatan muncul setelah 3 frame bermasalah.
- **Riwayat sesi**: hasil yang terkunci disimpan di memori (maks. 8, hanya selama tab
  terbuka), lengkap dengan thumbnail dan model. Tidak ada data yang dikirim ke server.
- **Analisis detail**: satu frame (center-crop, JPEG) dikirim ke `/api/predict`.
  Server mengembalikan label, seluruh probabilitas, kualitas citra, dan peta
  Grad-CAM++ beserta nama model yang dipakai.

## Model pratinjau

| Komoditas | Model pratinjau & detail | Akurasi | XAI |
|---|---|---|---|
| Cabai | MobileNetV3-Small | 98,17% | Grad-CAM++ |
| Kentang | EfficientNetV2-B0 | 98,85% | Grad-CAM++ |
| Terong | MobileNetV3-Large | 87,34% | Grad-CAM++ |

Pratinjau dan analisis detail memakai bundel yang sama per komoditas supaya label
konsisten. EfficientNetV2-B0 untuk kentang lebih berat di WASM (sekitar 6–10 fps pada
CPU 2 thread), jadi gunakan target fps yang lebih rendah bila perangkat terasa berat.

### Thread WASM

`numThreads` diatur otomatis: `min(2, hardwareConcurrency)`. Menambah thread biasanya
menaikkan fps, tetapi membuat CPU lebih sibuk, perangkat lebih panas, dan baterai lebih
cepat habis. Nilai 2 dipilih karena build TFLite WASM tertentu dapat macet bila dipaksa
4 thread; turunkan ke 1 (atau target fps) bila perangkat terasa berat. Inferensi
multi-thread membutuhkan header COOP/COEP; `serve.py` sudah memasangnya.

## Struktur

```
plantcare-realtime/
├── index.html
├── styles.css
├── app.js
├── serve.py
├── vendor/            # TensorFlow.js, TFLite WASM
├── models/            # model.tflite + labels.json untuk pratinjau
└── README.md

../config/models.json  # registry model, ambang, dan daftar aset evaluasi
../web/app.py          # server inferensi + XAI
../web/artifacts/      # bundel model yang dipakai server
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
- Frame yang terlalu gelap atau buram ditandai di panel **Kualitas frame** dan tidak
  dikunci menjadi label penyakit.

## Catatan keamanan

- Default bind `127.0.0.1`. Jangan set `HOST=0.0.0.0` tanpa reverse proxy,
  autentikasi, dan HTTPS.
- Hanya `index.html`, `app.js`, `styles.css`, `bench.html`, `vendor/*`, dan
  `models/*` yang disajikan. Kode sumber, README, `.git`, dan `__pycache__` diblokir.
- Proxy API dibatasi ke endpoint `health`, `models`, `evaluation`, dan `predict`.
  Batas berkas 8 MB di antarmuka dan backend; proxy memberi kelonggaran 1 MB
  untuk overhead multipart, lalu backend tetap menolak isi berkas > 8 MB.
- Header keamanan: CSP, COOP/COEP/CORP, `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy`, dan `Permissions-Policy`.

## Catatan

- Kamera hanya dapat diakses lewat `localhost` atau HTTPS.
- Frame kamera tidak disimpan. Hanya tombol analisis detail yang mengirim satu frame.
- Hasil adalah bantuan skrining, bukan diagnosis final.
- Untuk menguji kecepatan model, buka `http://127.0.0.1:8011/bench.html`
  (opsional; tidak dipakai aplikasi).
