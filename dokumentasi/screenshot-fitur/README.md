# Tangkapan Layar Fitur — PlantCare AI

Folder ini berisi **32 tangkapan layar asli** aplikasi web PlantCare AI (`web/`, disajikan oleh `app.py`) yang mencakup setiap fitur utama beserta keadaan pentingnya. Berkas dinamai dengan nomor urut agar mudah dirujuk dari laporan atau presentasi.

- **Tanggal pengambilan:** 22 Desember 2026
- **Sumber:** `http://127.0.0.1:8000/` (server Flask lokal; `python app.py` dari folder `web/`)
- **Peramban:** Chrome headless (`--headless=new`), profil baru tanpa ekstensi, skala 1×
- **Ukuran desktop:** 1440×1000 px; panel realtime 1440×1320 px; halaman panjang (Panduan, Batasan Model) disamakan dengan tinggi konten agar sidebar tampil penuh
- **Ukuran ponsel:** 390×844 px (emulasi perangkat mobile)
- **Tema:** terang sebagai bawaan; mode gelap diaktifkan lewat tombol tema di topbar
- **Kamera realtime:** kamera palsu Chrome (`--use-fake-device-for-media-stream`) dengan video uji daun cabai; inferensi berjalan on-device memakai TensorFlow.js + TFLite WebAssembly (1 thread)
- **Hasil verifikasi:** 0 error konsol, 0 exception, dan tanpa overflow horizontal (termasuk tampilan ponsel)

## Daftar berkas

### A. Dashboard dan navigasi

| Berkas | Fitur / keadaan | Rute | Ukuran |
| --- | --- | --- | --- |
| `01-dashboard-terang.png` | Dashboard mode terang: statistik model (3 model, akurasi per komoditas: Cabai 98,2%, Kentang 99,3%, Terong 87,3%; 15 kelas), tiga kartu komoditas, sidebar, dan footer | `#/dashboard` | 1440×1000 |
| `02-dashboard-gelap.png` | Dashboard mode gelap (palet hijau Material 3), tema tersimpan di `localStorage` | `#/dashboard` | 1440×1000 |
| `03-dashboard-ponsel.png` | Dashboard pada layar ponsel 390 px | `#/dashboard` | 390×844 |
| `04-menu-ponsel.png` | Menu navigasi ponsel terbuka (tombol menu + scrim) | `#/dashboard` | 390×844 |

### B. Deteksi lewat foto

| Berkas | Fitur / keadaan | Rute | Ukuran |
| --- | --- | --- | --- |
| `05-deteksi-cabai-idle.png` | Halaman Deteksi Daun Cabai kondisi awal: ruang pindai kosong, hasil belum ada | `#/deteksi/cabai` | 1440×909 |
| `06-deteksi-cabai-hasil.png` | Hasil analisis foto daun cabai (`testing_cabai.jpg`): *Bercak Bakteri* 96,6% ("Gejala terdeteksi"), model MobileNetV3-Small | `#/deteksi/cabai` | 1440×1000 |
| `07-deteksi-kentang-hasil.png` | Hasil analisis foto daun kentang (`testing_kentang.jpg`): *Daun Sehat* 59,7% ("Sehat"), model EfficientNetV2-B0 | `#/deteksi/kentang` | 1440×1000 |
| `08-deteksi-terong-hasil.png` | Hasil analisis foto daun terong (`testing_terong.jpg`): *Bercak Daun Cercospora* 99,9% ("Gejala terdeteksi"), model MobileNetV3-Large | `#/deteksi/terong` | 1440×1000 |
| `09-hasil-probabilitas-dan-saran.png` | Probabilitas semua kelas beserta saran tindak lanjut dan catatan keyakinan rendah | `#/deteksi/cabai` | 1440×1000 |
| `10-hasil-laporan-diunduh.png` | Unduh laporan PNG setelah diklik (toast "Laporan PNG diunduh.") | `#/deteksi/cabai` | 1440×1000 |
| `11-hasil-salin-ringkasan.png` | Salin ringkasan hasil ke papan klip (toast "Ringkasan disalin ke papan klip.") | `#/deteksi/cabai` | 1440×1000 |
| `12-hasil-umpan-balik.png` | Formulir "Hasil kurang tepat?" terbuka dan terisi (kelas benar *Bercak Daun Cercospora* + catatan) | `#/deteksi/cabai` | 1440×1000 |
| `13-hasil-umpan-balik-terkirim.png` | Konfirmasi umpan balik terkirim: "Terima kasih. Laporan 3 tersimpan — total 3 laporan. Foto tidak ikut dikirim." | `#/deteksi/cabai` | 1440×1000 |
| `14-hasil-ponsel.png` | Hasil deteksi pada layar ponsel (tanpa overflow horizontal) | `#/deteksi/cabai` | 390×844 |

### C. Deteksi realtime kamera (on-device)

| Berkas | Fitur / keadaan | Rute | Ukuran |
| --- | --- | --- | --- |
| `15-realtime-idle.png` | Panel "Deteksi realtime kamera" sebelum kamera dimulai: ruang pratinjau, probabilitas, kualitas frame, kinerja, riwayat sesi (kosong) | `#/deteksi/cabai` | 1440×1320 |
| `16-realtime-kamera-aktif.png` | Kamera aktif (cabai): label "Belum yakin" 49,5% (keyakinan < 55%), probabilitas 6 kelas, kualitas frame, kinerja (±13–14 fps, ±15–16 ms, WASM 1 thread), riwayat sesi | `#/deteksi/cabai` | 1440×1320 |
| `17-realtime-analisis-detail.png` | Dialog "Analisis detail · Grad-CAM++" untuk satu frame kamera (dikirim ke `/api/predict` hanya saat tombol ditekan) | `#/deteksi/cabai` | 1440×1000 |
| `18-realtime-terong-terkunci.png` | Kamera aktif (terong): label terkunci *Bercak Daun Cercospora* 90,6% ("Terkunci") dan 1 hasil tersimpan di riwayat sesi | `#/deteksi/terong` | 1440×1320 |
| `19-realtime-mode-gelap.png` | Panel realtime dengan kamera aktif pada mode gelap | `#/deteksi/terong` | 1440×1320 |
| `20-realtime-ponsel.png` | Panel realtime pada layar ponsel 390 px | `#/deteksi/terong` | 390×844 |

### D. Riwayat

| Berkas | Fitur / keadaan | Rute | Ukuran |
| --- | --- | --- | --- |
| `21-riwayat-kosong.png` | Halaman Riwayat saat belum ada entri (keadaan kosong) | `#/riwayat` | 1440×1000 |
| `22-riwayat-daftar.png` | Daftar riwayat berisi 3 hasil deteksi (cabai, kentang, terong) | `#/riwayat` | 1440×1000 |
| `23-riwayat-filter-cabai.png` | Filter komoditas Cabai aktif ("1 dari 3" entri) | `#/riwayat` | 1440×1000 |
| `24-riwayat-detail.png` | Modal detail satu entri riwayat (foto, label, keyakinan, probabilitas) | `#/riwayat` | 1440×1000 |
| `25-riwayat-ekspor-csv.png` | Ekspor riwayat ke CSV (toast "3 entri diekspor ke CSV.") | `#/riwayat` | 1440×1000 |

### E. Panduan, Batasan Model, dan Bantuan

| Berkas | Fitur / keadaan | Rute | Ukuran |
| --- | --- | --- | --- |
| `26-panduan.png` | Halaman Panduan: tiga langkah utama dan kartu "Memakai kamera realtime" (halaman penuh) | `#/panduan` | 1440×1164 |
| `27-batasan-model.png` | Halaman Batasan Model: enam kartu batasan (termasuk tiga batas pratinjau kamera realtime) dan kartu cara membaca angka akurasi (halaman penuh) | `#/batasan` | 1440×1143 |
| `28-bantuan-faq.png` | Halaman Bantuan: FAQ dengan butir "Bagaimana cara memakai kamera realtime?" terbuka | `#/bantuan` | 1440×1000 |
| `29-bantuan-form-banding.png` | Formulir banding hasil terisi (nama, komoditas, hasil model, kelas benar, alasan) | `#/bantuan` | 1440×1000 |
| `30-bantuan-banding-terkirim.png` | Status "Banding terkirim. Terima kasih." dan catatan draf bertambah (1 catatan tersimpan) | `#/bantuan` | 1440×1000 |
| `31-bantuan-form-pesan.png` | Formulir pesan terisi (nama, surel, topik, isi pesan) | `#/bantuan` | 1440×1000 |
| `32-bantuan-pesan-terkirim.png` | Status "Pesan terkirim. Terima kasih." dan catatan draf bertambah (2 catatan tersimpan) | `#/bantuan` | 1440×1000 |

## Catatan pengambilan

- **Foto contoh** yang diunggah pada tangkapan layar analisis adalah `web/assets/testing_cabai.jpg` (340×340), `web/assets/testing_kentang.jpg` (2500×2500), dan `web/assets/testing_terong.jpg` (960×1280). Hasil klasifikasi, probabilitas, dan peta Grad-CAM++ merupakan keluaran model yang sesungguhnya, tetapi bukan data pengguna nyata. Gambar latar kartu di Dashboard tetap memakai `daun_cabai.jpg`, `daun_kentang.jpg`, dan `daun_terong.jpg`.
- **Data uji sementara:** daftar riwayat (3 entri), umpan balik (3 laporan), dan catatan bantuan (2 draf) dibuat selama sesi pengambilan tangkapan layar. Riwayat foto tersimpan di `localStorage` profil peramban uji; sesi kamera realtime (`Riwayat sesi`) hanya tersimpan di memori halaman dan hilang saat dimuat ulang.
- **Label kamera:** pada kartu Kinerja, nilai "Kamera utama" diisi saat pengambilan tangkapan layar karena perangkat kamera palsu Chrome melaporkan path berkas video uji sebagai nama perangkat. Selain itu tidak ada fitur yang dimanipulasi.
- **Notifikasi unduhan/ekspor:** tangkapan layar laporan (PNG, salin ringkasan, ekspor CSV) memperlihatkan toast sesaat setelah aksi dijalankan; berkas unduhan ditempatkan di folder sementara.
- **Formulir banding dan pesan** pada halaman Bantuan baru menyimpan draf ke `localStorage` dan menampilkan status terkirim di antarmuka (integrasi backend belum dibuat; lihat `TODO(backend)` di `web/app.js`).
- **Dialog analisis detail realtime** memakai `/api/predict` dan menampilkan hasil Grad-CAM++ untuk frame yang dipilih saat tombol "Analisis detail" ditekan.
