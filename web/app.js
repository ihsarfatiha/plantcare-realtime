/* PlantCare AI — antarmuka klasifikasi penyakit daun.
   Dua mode:
   - live : server Flask mengembalikan hasil model TensorFlow Lite
   - demo : tidak ada model terpasang, hasil contoh ditandai jelas sebagai demo
*/

const MAKS_BYTE = 5 * 1024 * 1024;
const KUNCI_RIWAYAT = "plantcare.riwayat.v1";

const KOMODITAS = {
  cabai: {
    nama: "Cabai",
    latin: "Capsicum annuum L.",
    kelasDemo: [
      "Anthracnose",
      "Bacterial_Spot",
      "Cercospora_Leaf_Spot",
      "Curl_Virus",
      "Healthy_Leaf",
      "Leaf_Curl_Disease",
    ],
    garisKelas:
      "Anthracnose · Bacterial_Spot · Cercospora_Leaf_Spot · Curl_Virus · Healthy_Leaf · Leaf_Curl_Disease",
  },
  kentang: {
    nama: "Kentang",
    latin: "Solanum tuberosum L.",
    kelasDemo: ["Early_Blight", "Healthy", "Late_Blight"],
    garisKelas: "Early_Blight · Healthy · Late_Blight",
  },
  terong: {
    nama: "Terong",
    latin: "Solanum melongena L.",
    kelasDemo: [
      "Alternaria Leaf Spot",
      "Cercospora Leaf Spot",
      "Downy mildew",
      "Healthy",
      "Phomopsis Blight",
      "Powdery mildew",
    ],
    garisKelas:
      "Alternaria Leaf Spot · Cercospora Leaf Spot · Downy mildew · Healthy · Phomopsis Blight · Powdery mildew",
  },
};

const MODEL_BAWAAN = {
  cabai: {
    tag: "cabai__MobileNetV3-Small",
    commodity: "cabai",
    arch: "MobileNetV3-Small",
    acc: 0.981672394043528,
    f1_macro: 0.9824877710108835,
    precision_macro: 0.9865447827180541,
    recall_macro: 0.9788237857223526,
    classes: [
      "Anthracnose",
      "Bacterial_Spot",
      "Cercospora_Leaf_Spot",
      "Curl_Virus",
      "Healthy_Leaf",
      "Leaf_Curl_Disease",
    ],
    mode: "float32",
    size_mb: 3.58,
  },
  kentang: {
    tag: "kentang__EfficientNetV2-B0",
    commodity: "kentang",
    arch: "EfficientNetV2-B0",
    acc: 0.9938650306748467,
    f1_macro: 0.9933860394083384,
    precision_macro: 0.992567287784679,
    recall_macro: 0.9942994505494506,
    classes: ["Early_Blight", "Healthy", "Late_Blight"],
    mode: "float32",
    size_mb: 22.36,
  },
  terong: {
    tag: "terong__MobileNetV3-Large",
    commodity: "terong",
    arch: "MobileNetV3-Large",
    acc: 0.8887043189368771,
    f1_macro: 0.889205188582359,
    precision_macro: 0.889778108409589,
    recall_macro: 0.8888562091503267,
    classes: [
      "Alternaria Leaf Spot",
      "Cercospora Leaf Spot",
      "Downy mildew",
      "Healthy",
      "Phomopsis Blight",
      "Powdery mildew",
    ],
    mode: "float32",
    size_mb: 11.39,
  },
};

const PANDUAN = {
  sehat: {
    state: "Sehat",
    tanda: [
      "Tidak ada lesi nekrotik yang dominan pada citra.",
      "Warna daun relatif merata, tanpa bercak melingkar atau tepi mengering.",
      "Tulang daun dan permukaan tampak utuh pada bagian yang terlihat.",
    ],
    langkah: [
      "Lanjutkan pemantauan rutin dua sampai tiga kali seminggu.",
      "Jaga sirkulasi udara kanopi dan hindari daun basah terlalu lama.",
      "Ambil foto ulang bila muncul bercak baru, dari sisi atas dan bawah daun.",
    ],
  },
  bercak: {
    state: "Gejala terdeteksi",
    tanda: [
      "Bercak berbatas jelas, sebagian dengan pusat lebih terang dan tepi gelap.",
      "Sebaran lesi pada helai daun, kadang disertai klorosis di sekitarnya.",
      "Pola ini umum pada infeksi jamur atau bakteri penyebab bercak daun.",
    ],
    langkah: [
      "Pangkas daun bergejala dan buang ke luar area tanam, jangan ditimbun di bedengan.",
      "Kurangi kebasahan daun: siram pagi hari langsung ke pangkal, bukan ke kanopi.",
      "Konsultasikan bahan aktif dan dosis dengan penyuluh sebelum aplikasi.",
    ],
  },
  hawar: {
    state: "Gejala terdeteksi",
    tanda: [
      "Lesi membesar cepat, terlihat basah atau cokelat kehitaman.",
      "Bagian tepi daun mengering dan menggulung pada serangan lanjut.",
      "Pola ini perlu ditangani cepat karena dapat menyebar antar tanaman.",
    ],
    langkah: [
      "Pisahkan atau pangkas bagian bergejala segera, sanitasi alat potong antar tanaman.",
      "Hentikan penyiraman di atas kanopi dan perbaiki drainase bedengan.",
      "Minta konfirmasi penyuluh atau laboratorium sebelum memilih bahan pengendalian.",
    ],
  },
  virus: {
    state: "Gejala terdeteksi",
    tanda: [
      "Daun menggulung, belang hijau-kuning, atau permukaan tidak rata.",
      "Pertumbuhan tunas tampak kerdil dibanding tanaman sebelahnya.",
      "Pola seperti ini sering berkaitan dengan virus dan vektor serangga.",
    ],
    langkah: [
      "Cabut dan musnahkan tanaman yang gejalanya sudah jelas agar tidak menjadi sumber infeksi.",
      "Periksa sisi bawah daun untuk kutu kebul atau aphid, vektor utama virus.",
      "Gunakan benih bersertifikat dan pasang perangkap kuning pada pemantauan berikutnya.",
    ],
  },
  bakteri: {
    state: "Gejala terdeteksi",
    tanda: [
      "Bercak kecil bersudut, kadang dikelilingi halo kekuningan.",
      "Lesi dapat menyatu dan membuat permukaan daun tampak mengering.",
      "Pola ini mengarah pada kelompok penyakit bakteri daun.",
    ],
    langkah: [
      "Hindari memindahkan daun basah antar bedengan; bakteri menyebar lewat percikan air.",
      "Sanitasi alat dan tangan setelah menangani tanaman bergejala.",
      "Konsultasikan kebutuhan bakterisida dengan penyuluh, bukan berdasarkan aplikasi otomatis.",
    ],
  },
  jamur: {
    state: "Gejala terdeteksi",
    tanda: [
      "Lapisan putih, abu-abu, atau tepung pada permukaan daun.",
      "Bercak menyebar pada area lembap dengan sirkulasi udara buruk.",
      "Pola ini umum pada kelompok cendawan daun.",
    ],
    langkah: [
      "Kurangi kelembapan mikro di kanopi dengan penjarangan dan pemangkasan daun tua.",
      "Hindari penyiraman sore atau malam yang memperpanjang kebasahan daun.",
      "Konfirmasi jenis cendawan dengan penyuluh sebelum memilih fungisida.",
    ],
  },
  hama: {
    state: "Perlu pemeriksaan",
    tanda: [
      "Bercak kecil tidak teratur, disertai daun pucat atau mengering.",
      "Kemungkinan ada jaring halus, telur, atau koloni pada sisi bawah daun.",
      "Model hanya dilatih pada kelas penyakit daun, bukan semua jenis hama.",
    ],
    langkah: [
      "Periksa sisi bawah daun dengan kaca pembesar pada pagi hari.",
      "Catat bagian tanaman yang terserang sebelum memutuskan pengendalian.",
      "Mintakan identifikasi hama kepada penyuluh; hasil model bukan diagnosis hama.",
    ],
  },
  umum: {
    state: "Gejala terdeteksi",
    tanda: [
      "Model menemukan kemiripan dengan kelas penyakit pada data latih.",
      "Kemiripan visual tidak selalu berarti infeksi yang sama.",
      "Periksa tanaman di lapangan untuk memastikan gejala yang tampak.",
    ],
    langkah: [
      "Ambil foto ulang dengan latar polos dan satu daun memenuhi bingkai.",
      "Bandingkan dengan tanaman sehat di sekitar bedengan yang sama.",
      "Konfirmasi dengan penyuluh pertanian sebelum mengambil tindakan pengendalian.",
    ],
  },
};

const el = {
  modeChip: document.getElementById("modeChip"),
  modeChipText: document.getElementById("modeChipText"),
  topbarNote: document.getElementById("topbarNote"),
  dashModeChip: document.getElementById("dashModeChip"),
  engineDot: document.getElementById("engineDot"),
  engineTitle: document.getElementById("engineTitle"),
  engineText: document.getElementById("engineText"),

  statModel: document.getElementById("statModel"),
  statModelFoot: document.getElementById("statModelFoot"),
  statAcc: document.getElementById("statAcc"),
  statAccUnit: document.getElementById("statAccUnit"),
  statClasses: document.getElementById("statClasses"),
  statScans: document.getElementById("statScans"),
  todayLabel: document.getElementById("todayLabel"),

  moduleGrid: document.getElementById("moduleGrid"),
  historyList: document.getElementById("historyList"),
  clearHistory: document.getElementById("clearHistory"),
  distBar: document.getElementById("distBar"),
  distLegend: document.getElementById("distLegend"),
  distributionNote: document.getElementById("distributionNote"),

  cropKicker: document.getElementById("cropKicker"),
  cropTitle: document.getElementById("cropTitle"),
  cropSub: document.getElementById("cropSub"),
  cropAcc: document.getElementById("cropAcc"),
  cropModel: document.getElementById("cropModel"),
  cropClassesLine: document.getElementById("cropClassesLine"),

  dropzone: document.getElementById("dropzone"),
  preview: document.getElementById("preview"),
  scannerEmpty: document.getElementById("scannerEmpty"),
  scanline: document.getElementById("scanline"),
  hudMeta: document.getElementById("hudMeta"),
  fileInput: document.getElementById("fileInput"),
  fileChip: document.getElementById("fileChip"),
  fileRow: document.getElementById("fileRow"),
  fileName: document.getElementById("fileName"),
  fileDetail: document.getElementById("fileDetail"),
  hint: document.getElementById("hint"),
  analyze: document.getElementById("analyze"),
  analyzeText: document.getElementById("analyzeText"),
  reset: document.getElementById("reset"),
  clearFile: document.getElementById("clearFile"),

  resultPanel: document.getElementById("resultPanel"),
  resultChip: document.getElementById("resultChip"),
  emptyResult: document.getElementById("emptyResult"),
  result: document.getElementById("result"),
  verdictState: document.getElementById("verdictState"),
  verdictLabel: document.getElementById("verdictLabel"),
  verdictLatin: document.getElementById("verdictLatin"),
  verdictNote: document.getElementById("verdictNote"),
  verdictScore: document.getElementById("verdictScore"),
  ringValue: document.getElementById("ringValue"),
  camGrid: document.getElementById("camGrid"),
  camAsli: document.getElementById("camAsli"),
  camPanas: document.getElementById("camPanas"),
  probs: document.getElementById("probs"),
  adviceSigns: document.getElementById("adviceSigns"),
  adviceSteps: document.getElementById("adviceSteps"),
  caveat: document.getElementById("caveat"),
  scanAgain: document.getElementById("scanAgain"),
  copySummary: document.getElementById("copySummary"),

  toast: document.getElementById("toast"),
  toastText: document.getElementById("toastText"),
  menuBtn: document.getElementById("menuBtn"),
  scrim: document.getElementById("scrim"),
  sidebar: document.getElementById("sidebar"),
  navLinks: Array.from(document.querySelectorAll(".nav a")),
};

const KELILING = 2 * Math.PI * 52;

const state = {
  rute: "dashboard",
  crop: "cabai",
  file: null,
  url: null,
  width: 0,
  height: 0,
  mode: "demo",
  models: { ...MODEL_BAWAAN },
  sibuk: false,
  hasil: null,
  riwayat: muatRiwayat(),
};

/* --------------------------------------------------------------- utilitas */

function potong(teks, n) {
  return teks.length > n ? teks.slice(0, n - 1) + "…" : teks;
}

function angka(n, desimal = 1) {
  return Number(n).toLocaleString("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: desimal,
  });
}

function angkaTetap(n, desimal = 2) {
  return Number(n).toLocaleString("id-ID", {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  });
}

function aman(teks) {
  return String(teks).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

let jamToast = null;
function toast(teks) {
  el.toastText.textContent = teks;
  el.toast.hidden = false;
  clearTimeout(jamToast);
  jamToast = setTimeout(() => { el.toast.hidden = true; }, 2600);
}

/* ---------------------------------------------------------------- riwayat */

function muatRiwayat() {
  try {
    const isi = JSON.parse(localStorage.getItem(KUNCI_RIWAYAT) || "[]");
    return Array.isArray(isi) ? isi.slice(0, 40) : [];
  } catch {
    return [];
  }
}

function simpanRiwayat() {
  try {
    localStorage.setItem(KUNCI_RIWAYAT, JSON.stringify(state.riwayat.slice(0, 40)));
  } catch { /* penyimpanan penuh atau mode privat */ }
}

function catatRiwayat(hasil) {
  state.riwayat.unshift({
    t: Date.now(),
    crop: state.crop,
    label: hasil.label,
    conf: hasil.confidence,
    model: hasil.model,
  });
  state.riwayat = state.riwayat.slice(0, 40);
  simpanRiwayat();
  gambarDashboard();
}

/* ----------------------------------------------------------------- router */

function ruteSekarang() {
  const hash = location.hash.replace(/^#\/?/, "");
  if (!hash) return { nama: "dashboard" };
  const bagian = hash.split("/").filter(Boolean);
  if (bagian[0] === "deteksi" && KOMODITAS[bagian[1]]) {
    return { nama: "deteksi", crop: bagian[1] };
  }
  if (["panduan", "batasan", "dashboard"].includes(bagian[0])) {
    return { nama: bagian[0], sub: bagian[1] };
  }
  return { nama: "dashboard" };
}

function tampilkanRute() {
  const rute = ruteSekarang();
  const pindahKomoditas = rute.nama === "deteksi" && rute.crop !== state.crop;

  state.rute = rute.nama;
  if (rute.crop) state.crop = rute.crop;
  if (pindahKomoditas) bersihkanBerkas(false);

  document.querySelectorAll(".view").forEach((v) => {
    v.hidden = v.dataset.view !== rute.nama;
  });

  el.navLinks.forEach((a) => {
    const aktif = a.dataset.nav === (rute.nama === "deteksi" ? rute.crop : rute.nama);
    if (aktif) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });

  const judul = {
    dashboard: "Dashboard",
    panduan: "Panduan",
    batasan: "Batasan model",
  };
  document.title = rute.nama === "deteksi"
    ? `Deteksi daun ${KOMODITAS[state.crop].nama} — PlantCare AI`
    : `${judul[rute.nama] || "Dashboard"} — PlantCare AI`;

  if (rute.nama === "deteksi") gambarKepalaDeteksi();

  tutupNav();
  window.scrollTo({ top: 0, behavior: "instant" });
}

window.addEventListener("hashchange", tampilkanRute);

/* --------------------------------------------------------------- mode/model */

async function periksaServer() {
  if (new URLSearchParams(location.search).get("demo") === "1") return setMode("demo");
  if (location.protocol === "file:") return setMode("demo");

  try {
    const kontrol = new AbortController();
    const batas = setTimeout(() => kontrol.abort(), 2500);
    const res = await fetch("api/health", { signal: kontrol.signal });
    clearTimeout(batas);
    if (!res.ok) throw new Error("server tidak siap");
    const data = await res.json();
    if (!data.models || data.models.length === 0) return setMode("demo", data.commodities || {});
    setMode("live", data.commodities || {});
  } catch {
    setMode("demo");
  }
}

function setMode(mode, models = {}) {
  state.mode = mode;
  state.models = Object.keys(models).length ? { ...MODEL_BAWAAN, ...models } : { ...MODEL_BAWAAN };

  const aktifModels = state.models;
  const jumlah = Object.keys(aktifModels).length;
  const akurasi = Object.values(aktifModels).map((m) => Number(m.acc) || 0).filter(Boolean);
  const rata = akurasi.length ? akurasi.reduce((a, b) => a + b, 0) / akurasi.length : 0;

  el.modeChip.classList.remove("is-demo", "is-busy");
  el.engineDot.classList.remove("is-live", "is-demo");

  if (mode === "live") {
    el.modeChip.classList.add("is-live");
    el.modeChipText.textContent = "Engine AI aktif";
    el.topbarNote.textContent = `${jumlah} model terpasang · MobileNetV3 & EfficientNetV2 B0`;
    el.engineDot.classList.add("is-live");
    el.engineTitle.textContent = "Engine AI aktif";
    el.engineText.textContent = `${jumlah} komoditas siap menganalisis`;
    el.dashModeChip.lastElementChild.textContent = "Model siap";
  } else {
    el.modeChip.classList.add("is-demo");
    el.modeChipText.textContent = "Mode pratinjau (tanpa server)";
    el.topbarNote.textContent = "Mode pratinjau · Jalankan app.py untuk inferensi TFLite";
    el.engineDot.classList.add("is-demo");
    el.engineTitle.textContent = "Mode pratinjau";
    el.engineText.textContent = "Jalankan python app.py untuk inferensi live";
    el.dashModeChip.lastElementChild.textContent = "Data contoh";
  }

  const live = mode === "live";
  el.statModel.textContent = String(live ? jumlah : 0);
  el.statModelFoot.textContent = live
    ? `${Object.keys(aktifModels).map((k) => KOMODITAS[k]?.nama || k).join(", ")}`
    : "Server model tidak terjangkau";
  el.statAcc.textContent = live && rata ? `${angka(rata * 100)}%` : "—";
  el.statAccUnit.textContent = "";
  el.statClasses.textContent = String(
    Object.values(aktifModels).reduce((n, m) => n + (m.classes?.length || 0), 0)
  );

  gambarDashboard();
  gambarKepalaDeteksi();
}

/* --------------------------------------------------------------- dashboard */

const IKON = { cabai: "#i-leaf", kentang: "#i-potato", terong: "#i-eggplant" };

function gambarDashboard() {
  el.todayLabel.textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date());

  el.statScans.textContent = String(state.riwayat.length);

  document.querySelectorAll(".module").forEach((kartu) => {
    const kunci = kartu.dataset.commodity;
    const info = KOMODITAS[kunci];
    const model = state.models[kunci];
    const badge = kartu.querySelector("[data-badge]");
    const daftar = kartu.querySelector("[data-classes]");

    const kelas = model?.classes?.length ? model.classes : info.kelasDemo;
    const maks = 4;
    daftar.innerHTML = kelas.slice(0, maks)
      .map((k) => `<li>${aman(k)}</li>`)
      .join("") + (kelas.length > maks ? `<li class="is-more">+${kelas.length - maks}</li>` : "");

    if (state.mode === "live" && model && model.acc) {
      badge.textContent = `akurasi uji ${angka(model.acc * 100)}%`;
      badge.classList.remove("is-demo");
    } else {
      badge.textContent = "mode demo";
      badge.classList.add("is-demo");
    }
  });

  gambarRiwayat();
}

function gambarRiwayat() {
  el.clearHistory.hidden = state.riwayat.length === 0;

  if (!state.riwayat.length) {
    el.historyList.innerHTML = `
      <li class="history-empty">
        Belum ada pemindaian. Buka salah satu modul deteksi, lalu jalankan analisis —
        hasilnya akan tersimpan di sini.
      </li>`;
  } else {
    el.historyList.innerHTML = state.riwayat.slice(0, 7).map((r) => {
      const info = KOMODITAS[r.crop] || { nama: r.crop };
      const persen = Math.round(r.conf * 1000) / 10;
      const kelas = persen >= 75 ? "is-high" : persen < 60 ? "is-low" : "";
      const waktu = new Intl.DateTimeFormat("id-ID", {
        day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      }).format(new Date(r.t));
      return `
        <li>
          <span class="history-icon"><svg><use href="${IKON[r.crop] || "#i-leaf"}"></use></svg></span>
          <div class="history-main">
            <strong>${aman(r.label)}</strong>
            <span>${aman(info.nama)} · ${waktu} WIB</span>
          </div>
          <span class="history-conf ${kelas}">${angka(persen)}%</span>
        </li>`;
    }).join("");
  }

  const hitung = {};
  state.riwayat.forEach((r) => { hitung[r.crop] = (hitung[r.crop] || 0) + 1; });
  const total = state.riwayat.length;
  const urutan = ["cabai", "kentang", "terong"].filter((k) => hitung[k]);
  const warna = { cabai: "#166534", kentang: "#006c49", terong: "#8bd79b" };

  if (!total) {
    el.distBar.innerHTML = "";
    el.distBar.hidden = true;
    el.distLegend.innerHTML = "";
    el.distributionNote.textContent = "Belum ada pemindaian tersimpan.";
    return;
  }

  el.distBar.hidden = false;
  el.distributionNote.textContent = `${total} pemindaian tersimpan di peramban ini.`;
  el.distBar.innerHTML = urutan.map((k) => {
    const persen = (hitung[k] / total) * 100;
    return `<i style="width:${persen}%;background:${warna[k]}" title="${KOMODITAS[k].nama}: ${hitung[k]}"></i>`;
  }).join("");

  el.distLegend.innerHTML = urutan.map((k) => {
    const persen = Math.round((hitung[k] / total) * 100);
    return `<li><i style="background:${warna[k]}"></i>${KOMODITAS[k].nama} ${persen}%</li>`;
  }).join("");
}

/* -------------------------------------------------------------- deteksi UI */

function gambarKepalaDeteksi() {
  const info = KOMODITAS[state.crop];
  const model = state.mode === "live" ? state.models[state.crop] : null;

  el.cropKicker.textContent = `Modul agronomi ${info.nama.toLowerCase()}`;
  el.cropTitle.textContent = `Deteksi penyakit daun ${info.nama.toLowerCase()}`;
  el.cropSub.textContent = `${info.latin} — model membandingkan pola gejala daun, menampilkan probabilitas seluruh kelas, dan peta Grad-CAM++ untuk kelas teratas.`;

  el.cropAcc.textContent = model?.acc
    ? `${angka(model.acc * 100)}%`
    : "—";
  el.cropModel.textContent = model
    ? `${model.arch || "model"} · ${model.mode || "float32"}`
    : "demo";

  el.cropClassesLine.textContent = model?.classes?.length
    ? `${model.classes.length} kelas: ${model.classes.join(" · ")}`
    : `Kelas contoh: ${info.garisKelas}`;

  if (!state.file) el.fileChip.textContent = "belum ada berkas";
}

/* ---------------------------------------------------------------- berkas */

function pesan(teks, galat = false) {
  el.hint.textContent = teks;
  el.hint.classList.toggle("is-error", galat);
}

function pasangBerkas(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    return pesan("Berkas harus berupa gambar JPG, PNG, atau WebP.", true);
  }
  if (file.size > MAKS_BYTE) {
    return pesan("Ukuran gambar melebihi 5 MB. Kecilkan dulu atau ambil foto ulang.", true);
  }

  if (state.url) URL.revokeObjectURL(state.url);
  state.file = file;
  state.url = URL.createObjectURL(file);

  el.preview.src = state.url;
  el.preview.hidden = false;
  el.scannerEmpty.hidden = true;
  el.analyze.disabled = false;
  el.fileRow.hidden = false;
  el.result.hidden = true;
  el.emptyResult.hidden = false;

  const kb = Math.max(1, Math.round(file.size / 1024));
  el.fileName.textContent = potong(file.name, 34);
  el.fileDetail.textContent = `${kb.toLocaleString("id-ID")} KB · menunggu dimensi`;
  el.fileChip.textContent = `${kb.toLocaleString("id-ID")} KB`;
  el.hudMeta.textContent = potong(file.name, 30);

  el.preview.onload = () => {
    state.width = el.preview.naturalWidth;
    state.height = el.preview.naturalHeight;
    el.fileDetail.textContent = `${state.width} × ${state.height} px · ${kb.toLocaleString("id-ID")} KB`;
    el.hudMeta.textContent = `${state.width} × ${state.height} px · ${kb.toLocaleString("id-ID")} KB`;
  };

  pesan("Foto siap dianalisis.");
}

function bersihkanBerkas(beriPesan = true) {
  if (state.url) URL.revokeObjectURL(state.url);
  state.file = null;
  state.url = null;
  state.width = 0;
  state.height = 0;
  state.hasil = null;

  el.preview.hidden = true;
  el.preview.removeAttribute("src");
  el.preview.onload = null;
  el.scannerEmpty.hidden = false;
  el.analyze.disabled = true;
  el.fileRow.hidden = true;
  el.fileInput.value = "";
  el.fileChip.textContent = "belum ada berkas";
  el.hudMeta.textContent = "menunggu foto";
  el.result.hidden = true;
  el.emptyResult.hidden = false;
  el.resultChip.textContent = "belum ada hasil";
  el.scanline.hidden = true;

  if (beriPesan) {
    pesan("Satu daun per foto. Latar polos dan cahaya cukup memberi hasil paling baik.");
  }
}

el.dropzone.addEventListener("click", () => el.fileInput.click());
el.dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    el.fileInput.click();
  }
});

el.fileInput.addEventListener("change", (e) => pasangBerkas(e.target.files[0]));
el.reset.addEventListener("click", () => el.fileInput.click());
el.clearFile.addEventListener("click", () => bersihkanBerkas());
el.scanAgain.addEventListener("click", () => {
  bersihkanBerkas(false);
  el.fileInput.click();
});

["dragenter", "dragover"].forEach((jenis) => {
  el.dropzone.addEventListener(jenis, (e) => {
    e.preventDefault();
    el.dropzone.classList.add("is-dragging");
  });
});

["dragleave", "drop"].forEach((jenis) => {
  el.dropzone.addEventListener(jenis, (e) => {
    e.preventDefault();
    el.dropzone.classList.remove("is-dragging");
  });
});

el.dropzone.addEventListener("drop", (e) => pasangBerkas(e.dataTransfer?.files?.[0]));

["dragover", "drop"].forEach((jenis) => {
  document.addEventListener(jenis, (e) => e.preventDefault());
});

/* --------------------------------------------------------------- analisis */

el.analyze.addEventListener("click", async () => {
  if (!state.file || state.sibuk) return;
  state.sibuk = true;
  el.analyze.disabled = true;
  el.analyzeText.textContent = "Menganalisis…";
  el.scanline.hidden = false;
  el.result.hidden = true;
  el.emptyResult.hidden = true;
  el.resultChip.textContent = "memproses";

  try {
    const hasil = state.mode === "live" ? await mintaServer() : await contohDemo();
    state.hasil = hasil;
    tampilkanHasil(hasil);
    catatRiwayat(hasil);
  } catch (err) {
    el.emptyResult.hidden = false;
    el.resultChip.textContent = "gagal";
    pesan(err.message || "Analisis gagal. Coba lagi.", true);
  } finally {
    state.sibuk = false;
    el.analyze.disabled = false;
    el.analyzeText.textContent = "Jalankan analisis";
    el.scanline.hidden = true;
  }
});

async function mintaServer() {
  const data = new FormData();
  data.append("file", state.file);
  data.append("commodity", state.crop);

  const res = await fetch("api/predict", { method: "POST", body: data });
  if (!res.ok) {
    let pesanServer = "Server menolak permintaan.";
    try {
      const j = await res.json();
      if (j.error) pesanServer = j.error;
    } catch { /* pakai pesan bawaan */ }
    throw new Error(pesanServer);
  }
  return res.json();
}

function acakDari(teks) {
  let h = 2166136261;
  for (let i = 0; i < teks.length; i++) {
    h ^= teks.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function contohDemo() {
  return new Promise((resolve) => {
    setTimeout(() => {
      const kelas = KOMODITAS[state.crop].kelasDemo;
      const acak = acakDari(`${state.crop}|${state.file.name}|${state.file.size}`);
      const utama = 0.62 + acak() * 0.33;
      const sisa = 1 - utama;
      const mentah = kelas.slice(1).map(() => acak());
      const totalMentah = mentah.reduce((a, b) => a + b, 0) || 1;
      const probs = kelas
        .map((nama, i) => [
          nama,
          i === 0 ? utama : (sisa * mentah[i - 1]) / totalMentah,
        ])
        .sort((a, b) => b[1] - a[1]);
      resolve({
        label: probs[0][0],
        confidence: probs[0][1],
        top3: probs.slice(0, 3),
        probs,
        model: "demo",
        latency_ms: Math.round(28 + acak() * 40),
      });
    }, 900);
  });
}

/* ----------------------------------------------------------------- hasil */

function pilihPanduan(label, keyakinan) {
  const l = String(label).toLowerCase();

  if (/sehat|healthy|normal/.test(l)) return PANDUAN.sehat;
  if (/virus|curl|keriting|mosaic|mosaik|belang/.test(l)) return PANDUAN.virus;
  if (/blight|hawar/.test(l)) return PANDUAN.hawar;
  if (/bacteri|bakteri|bacterial/.test(l)) return PANDUAN.bakteri;
  if (/mildew|embun|mold|jamur|fungal|fungus/.test(l)) return PANDUAN.jamur;
  if (/mite|hama|thrips|aphid|kutu/.test(l)) return PANDUAN.hama;
  if (/spot|bercak|karat|rust|antraknosa|anthracnose|septoria/.test(l)) return PANDUAN.bercak;
  if (/wilt|layu/.test(l)) return PANDUAN.hawar;
  if (/kuning|yellow|klorosis|chlorosis/.test(l)) return PANDUAN.umum;
  return keyakinan < 0.6 ? PANDUAN.umum : PANDUAN.bercak;
}

function tampilkanHasil(hasil) {
  const keyakinan = Math.max(0, Math.min(1, hasil.confidence));
  const persen = Math.round(keyakinan * 1000) / 10;
  const panduan = pilihPanduan(hasil.label, keyakinan);
  const info = KOMODITAS[state.crop];

  el.resultChip.textContent = hasil.model === "demo" ? "model contoh" : potong(hasil.model, 26);
  el.verdictLabel.textContent = hasil.label;

  let state_ = panduan.state;
  if (keyakinan < 0.6) state_ = "Keyakinan rendah";
  el.verdictState.textContent = state_;
  el.verdictState.classList.toggle("is-healthy", keyakinan >= 0.6 && panduan === PANDUAN.sehat);
  el.verdictState.classList.toggle("is-warn", keyakinan < 0.6);

  el.verdictLatin.textContent = `${hasil.latin || info.latin} · ${info.nama}`;
  el.verdictNote.textContent = `Keyakinan ${angka(persen)}% · ${angka(hasil.latency_ms, 0)} ms`
    + (hasil.tag ? ` · ${hasil.tag}` : "");

  el.verdictScore.innerHTML = `<span class="score-line">${angka(persen)}<small>%</small></span>`;

  if (hasil.image && hasil.gradcam) {
    el.camAsli.src = hasil.image;
    el.camPanas.src = hasil.gradcam;
    el.camGrid.hidden = false;
  } else {
    el.camAsli.removeAttribute("src");
    el.camPanas.removeAttribute("src");
    el.camGrid.hidden = true;
  }

  const daftarProb = Array.isArray(hasil.probs) && hasil.probs.length
    ? hasil.probs
    : hasil.top3;

  el.probs.innerHTML = daftarProb.map(([nama, nilai]) => {
    const p = Math.round(nilai * 1000) / 10;
    return `<li>
      <span>${aman(nama)}</span>
      <span class="bar"><i style="--v:${Math.max(p, 0.6)}%"></i></span>
      <b>${angka(p)}%</b>
    </li>`;
  }).join("");

  el.adviceSigns.innerHTML = panduan.tanda.map((t) => `<li>${aman(t)}</li>`).join("");
  el.adviceSteps.innerHTML = panduan.langkah.map((t) => `<li>${aman(t)}</li>`).join("");

  el.caveat.textContent = keyakinan < 0.6
    ? "Keyakinan rendah. Foto ulang dengan latar polos, satu daun memenuhi bingkai, dan cahaya merata sebelum menyimpulkan apa pun."
    : "Bantuan penyaringan, bukan diagnosis. Konfirmasi dengan penyuluh pertanian sebelum mengambil tindakan pengendalian.";

  if (hasil.model === "demo") {
    el.caveat.textContent += " Hasil pada layar ini hanya contoh karena model belum terpasang.";
  }

  const warna = keyakinan >= 0.8 ? "var(--primary)" : "var(--secondary)";
  el.ringValue.style.stroke = warna;

  el.emptyResult.hidden = true;
  el.result.hidden = false;

  // gambar lengkungan tanpa menunggu requestAnimationFrame
  const ring = el.ringValue;
  ring.style.transition = "none";
  ring.style.strokeDasharray = String(KELILING);
  ring.style.strokeDashoffset = String(KELILING);
  void ring.getBoundingClientRect();
  ring.style.transition = "";
  ring.style.strokeDashoffset = String(KELILING * (1 - keyakinan));
}

el.copySummary.addEventListener("click", async () => {
  if (!state.hasil) return;
  const h = state.hasil;
  const info = KOMODITAS[state.crop];
  const daftarProb = Array.isArray(h.probs) && h.probs.length ? h.probs : h.top3;
  const teks = [
    `PlantCare AI — hasil analisis daun ${info.nama}`,
    `Kelas teratas: ${h.label} (${angka(Math.round(h.confidence * 1000) / 10)}%)`,
    `Probabilitas: ${daftarProb.map(([n, v]) => `${n} ${angka(Math.round(v * 1000) / 10)}%`).join(", ")}`,
    `Model: ${h.model} · latensi ${angka(h.latency_ms, 0)} ms`,
    "",
    "Hasil ini adalah bantuan penyaringan, bukan diagnosis. Konfirmasi dengan penyuluh pertanian.",
  ].join("\n");

  try {
    await navigator.clipboard.writeText(teks);
    toast("Ringkasan disalin ke papan klip.");
  } catch {
    toast("Peramban menolak akses papan klip.");
  }
});

/* --------------------------------------------------------------- navigasi */

function bukaNav() {
  document.body.classList.add("nav-open");
  el.menuBtn.setAttribute("aria-expanded", "true");
  el.scrim.hidden = false;
}

function tutupNav() {
  document.body.classList.remove("nav-open");
  el.menuBtn.setAttribute("aria-expanded", "false");
  el.scrim.hidden = true;
}

el.menuBtn.addEventListener("click", () => {
  document.body.classList.contains("nav-open") ? tutupNav() : bukaNav();
});
el.scrim.addEventListener("click", tutupNav);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") tutupNav();
});

el.clearHistory.addEventListener("click", () => {
  if (!state.riwayat.length) return;
  if (!confirm("Hapus seluruh riwayat pemindaian di peramban ini?")) return;
  state.riwayat = [];
  simpanRiwayat();
  gambarDashboard();
  toast("Riwayat pemindaian dihapus.");
});

/* ------------------------------------------------------------------ mulai */

gambarDashboard();
gambarKepalaDeteksi();
tampilkanRute();
periksaServer();
