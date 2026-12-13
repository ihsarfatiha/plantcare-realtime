/* PlantCare AI — antarmuka klasifikasi penyakit daun.
   Dua mode:
   - live : server Flask mengembalikan hasil model TensorFlow Lite
   - demo : tidak ada model terpasang, hasil contoh ditandai jelas sebagai demo
*/

const MAKS_MB = 8;
const MAKS_BYTE = MAKS_MB * 1024 * 1024;
const KUNCI_RIWAYAT = "plantcare.riwayat.v1";
const MAKS_RIWAYAT = 20;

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
  downloadPng: document.getElementById("downloadPng"),
  downloadPdf: document.getElementById("downloadPdf"),

  feedbackToggle: document.getElementById("feedbackToggle"),
  feedbackForm: document.getElementById("feedbackForm"),
  feedbackClass: document.getElementById("feedbackClass"),
  feedbackNote: document.getElementById("feedbackNote"),
  feedbackSend: document.getElementById("feedbackSend"),
  feedbackCancel: document.getElementById("feedbackCancel"),
  feedbackError: document.getElementById("feedbackError"),
  feedbackThanks: document.getElementById("feedbackThanks"),
  feedbackCount: document.getElementById("feedbackCount"),

  camAsliCap: document.getElementById("camAsliCap"),
  camPanasCap: document.getElementById("camPanasCap"),
  uncertain: document.getElementById("uncertain"),
  uncertainText: document.getElementById("uncertainText"),

  evalChip: document.getElementById("evalChip"),
  evalTabs: document.getElementById("evalTabs"),
  evalGrid: document.getElementById("evalGrid"),
  evalNote: document.getElementById("evalNote"),
  evalEmpty: document.getElementById("evalEmpty"),

  historyFullList: document.getElementById("historyFullList"),
  historyFilters: document.getElementById("historyFilters"),
  historyTotal: document.getElementById("historyTotal"),
  historyFullEmpty: document.getElementById("historyFullEmpty"),
  historyEmptyTitle: document.getElementById("historyEmptyTitle"),
  historyEmptyText: document.getElementById("historyEmptyText"),
  historyEmptyStart: document.getElementById("historyEmptyStart"),
  historyEmptyReset: document.getElementById("historyEmptyReset"),
  exportCsv: document.getElementById("exportCsv"),
  exportJson: document.getElementById("exportJson"),
  clearHistoryPage: document.getElementById("clearHistoryPage"),

  historyModal: document.getElementById("historyModal"),
  historyModalClose: document.getElementById("historyModalClose"),
  historyModalTitle: document.getElementById("historyModalTitle"),
  historyDetailCrop: document.getElementById("historyDetailCrop"),
  historyDetailLatin: document.getElementById("historyDetailLatin"),
  historyDetailScore: document.getElementById("historyDetailScore"),
  historyDetailMedia: document.getElementById("historyDetailMedia"),
  historyDetailGrid: document.getElementById("historyDetailGrid"),
  historyDetailProbs: document.getElementById("historyDetailProbs"),
  historyDetailNote: document.getElementById("historyDetailNote"),
  historyDetailOpen: document.getElementById("historyDetailOpen"),
  historyDetailDelete: document.getElementById("historyDetailDelete"),

  lightbox: document.getElementById("lightbox"),
  lightboxImg: document.getElementById("lightboxImg"),
  lightboxTitle: document.getElementById("lightboxTitle"),
  lightboxGroup: document.getElementById("lightboxGroup"),
  lightboxCount: document.getElementById("lightboxCount"),
  lightboxStage: document.getElementById("lightboxStage"),
  lightboxPrev: document.getElementById("lightboxPrev"),
  lightboxNext: document.getElementById("lightboxNext"),
  lightboxZoomIn: document.getElementById("lightboxZoomIn"),
  lightboxZoomOut: document.getElementById("lightboxZoomOut"),
  lightboxZoomReset: document.getElementById("lightboxZoomReset"),
  lightboxClose: document.getElementById("lightboxClose"),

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
  models: {},
  sibuk: false,
  hasil: null,
  riwayat: muatRiwayat(),
  filterRiwayat: "semua",
  detailRiwayat: null,
  lightbox: { daftar: [], idx: 0, skala: 1, x: 0, y: 0, seret: null, fokus: null },
  evaluasi: null,
  evalKom: "cabai",
  umpanTerkirim: false,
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
    return Array.isArray(isi) ? isi.slice(0, MAKS_RIWAYAT) : [];
  } catch {
    return [];
  }
}

function simpanRiwayat() {
  try {
    localStorage.setItem(KUNCI_RIWAYAT, JSON.stringify(state.riwayat.slice(0, MAKS_RIWAYAT)));
  } catch { /* penyimpanan penuh atau mode privat */ }
}

function thumbDariPreview() {
  const img = el.preview;
  if (!img || img.hidden || !img.naturalWidth) return "";
  const sisi = 160;
  const kanvas = document.createElement("canvas");
  kanvas.width = sisi;
  kanvas.height = sisi;
  const ctx = kanvas.getContext("2d");
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  const s = Math.min(sw, sh);
  ctx.drawImage(img, (sw - s) / 2, (sh - s) / 2, s, s, 0, 0, sisi, sisi);
  return kanvas.toDataURL("image/jpeg", 0.7);
}

function idEntri(r) {
  return r.id || String(r.t);
}

function catatRiwayat(hasil) {
  const daftarProb = Array.isArray(hasil.probs) && hasil.probs.length
    ? hasil.probs
    : (Array.isArray(hasil.top3) ? hasil.top3 : []);

  state.riwayat.unshift({
    id: (window.crypto?.randomUUID?.()) || `r-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    t: Date.now(),
    crop: state.crop,
    label: hasil.label,
    kelas: hasil.kelas || "",
    conf: hasil.confidence,
    model: hasil.model,
    arch: hasil.arch,
    tag: hasil.tag,
    metode: hasil.metode,
    latin: hasil.latin,
    uncertain: !!hasil.uncertain,
    demo: hasil.model === "demo" || state.mode !== "live",
    probs: daftarProb.slice(0, 3),
    thumb: thumbDariPreview(),
  });
  state.riwayat = state.riwayat.slice(0, MAKS_RIWAYAT);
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
  if (["panduan", "batasan", "evaluasi", "dashboard", "riwayat"].includes(bagian[0])) {
    return { nama: bagian[0], sub: bagian[1] };
  }
  return { nama: "dashboard" };
}

function tampilkanRute() {
  const rute = ruteSekarang();
  const pindahKomoditas = rute.nama === "deteksi" && rute.crop !== state.crop;

  if (!el.lightbox.hidden) tutupLightbox();
  if (!el.historyModal.hidden) tutupDetailRiwayat();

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
    riwayat: "Riwayat",
    panduan: "Panduan",
    batasan: "Batasan model",
    evaluasi: "Evaluasi model",
  };
  document.title = rute.nama === "deteksi"
    ? `Deteksi daun ${KOMODITAS[state.crop].nama} — PlantCare AI`
    : `${judul[rute.nama] || "Dashboard"} — PlantCare AI`;

  if (rute.nama === "deteksi") gambarKepalaDeteksi();
  if (rute.nama === "evaluasi") gambarEvaluasi();
  if (rute.nama === "riwayat") gambarHalamanRiwayat();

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

function labelMetode(metode) {
  return metode === "gradcam" ? "Grad-CAM" : "Grad-CAM++";
}

function setMode(mode, models = {}) {
  state.mode = mode;
  state.models = mode === "live" ? (models || {}) : {};

  const kunci = Object.keys(state.models);
  const jumlah = kunci.length;
  const akurasi = Object.values(state.models).map((m) => Number(m.acc) || 0).filter(Boolean);
  const rata = akurasi.length ? akurasi.reduce((a, b) => a + b, 0) / akurasi.length : 0;

  el.modeChip.classList.remove("is-demo", "is-busy", "is-live");
  el.engineDot.classList.remove("is-live", "is-demo");

  if (mode === "live") {
    el.modeChip.classList.add("is-live");
    el.modeChipText.textContent = "Engine AI aktif";
    el.topbarNote.textContent = jumlah
      ? `${jumlah} model terpasang · registry config/models.json`
      : "Registry terbaca, tetapi belum ada bundel model terpasang";
    el.engineDot.classList.add("is-live");
    el.engineTitle.textContent = jumlah ? "Engine AI aktif" : "Model belum terpasang";
    el.engineText.textContent = jumlah
      ? `${jumlah} komoditas siap dianalisis (${kunci.join(", ")})`
      : "Letakkan bundel model di web/artifacts sesuai registry";
    el.dashModeChip.lastElementChild.textContent = jumlah ? "Model siap" : "Tanpa model";
  } else {
    el.modeChip.classList.add("is-demo");
    el.modeChipText.textContent = "Mode pratinjau (tanpa server)";
    el.topbarNote.textContent = "Mode pratinjau · jalankan app.py untuk inferensi TFLite";
    el.engineDot.classList.add("is-demo");
    el.engineTitle.textContent = "Mode pratinjau";
    el.engineText.textContent = "Jalankan python app.py di folder web untuk inferensi live";
    el.dashModeChip.lastElementChild.textContent = "Data contoh";
  }

  const live = mode === "live";
  el.statModel.textContent = String(live ? jumlah : 0);
  el.statModelFoot.textContent = live
    ? (jumlah ? kunci.map((k) => KOMODITAS[k]?.nama || k).join(", ") : "Tidak ada model di registry")
    : "Server model tidak terjangkau";
  el.statAcc.textContent = live && rata ? `${angka(rata * 100)}%` : "—";
  el.statAccUnit.textContent = "";
  el.statClasses.textContent = String(
    Object.values(state.models).reduce((n, m) => n + (m.classes?.length || 0), 0)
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
      badge.textContent = `uji ${angka(model.acc * 100)}% · ${labelMetode(model.xai)}`;
      badge.classList.remove("is-demo");
    } else if (state.mode === "live") {
      badge.textContent = "belum terpasang";
      badge.classList.add("is-demo");
    } else {
      badge.textContent = "mode demo";
      badge.classList.add("is-demo");
    }
  });

  gambarRiwayat();
}

function itemRiwayatHTML(r, lengkap = false) {
  const info = KOMODITAS[r.crop] || { nama: r.crop };
  const id = idEntri(r);
  const persen = Math.round(r.conf * 1000) / 10;
  const kelas = persen >= 75 ? "is-high" : persen < 60 ? "is-low" : "";
  const waktu = new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(new Date(r.t));
  const tanda = r.demo
    ? '<span class="history-badge is-demo">demo</span>'
    : (r.uncertain ? '<span class="history-badge is-warn">ragu</span>' : "");
  const metode = r.demo
    ? "tanpa XAI"
    : (r.metode ? labelMetode(r.metode) : "XAI");
  const isiThumb = r.thumb
    ? `<img src="${r.thumb}" alt="Foto pemindaian ${aman(info.nama)}" loading="lazy">`
    : `<svg><use href="${IKON[r.crop] || "#i-leaf"}"></use></svg>`;
  const hapus = lengkap
    ? `<button class="history-del" type="button" data-history-del="${aman(id)}" aria-label="Hapus entri ${aman(r.label)}" title="Hapus entri"><svg><use href="#i-trash"></use></svg></button>`
    : "";

  return `
    <li class="history-item${r.demo ? " is-demo" : ""}">
      <button class="history-open" type="button" data-history-open="${aman(id)}" title="Lihat detail ${aman(r.label)}">
        <span class="history-thumb">${isiThumb}</span>
        <span class="history-main">
          <span class="history-title"><strong>${aman(r.label)}</strong>${tanda}</span>
          <span>${aman(info.nama)} · ${waktu} WIB</span>
          <span class="history-model">${aman(r.arch || r.model || "model")} · ${metode}</span>
        </span>
        <span class="history-conf ${kelas}">${angka(persen)}%</span>
      </button>
      ${hapus}
    </li>`;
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
    el.historyList.innerHTML = state.riwayat.slice(0, 7)
      .map((r) => itemRiwayatHTML(r, false))
      .join("");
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
  } else {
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

  gambarHalamanRiwayat();
}

function gambarHalamanRiwayat() {
  if (!el.historyFullList) return;

  const total = state.riwayat.length;
  const hitung = { semua: total, cabai: 0, kentang: 0, terong: 0 };
  state.riwayat.forEach((r) => {
    if (hitung[r.crop] !== undefined) hitung[r.crop] += 1;
  });

  el.historyFilters.querySelectorAll(".filter-chip").forEach((b) => {
    const filter = b.dataset.filter;
    const aktif = filter === state.filterRiwayat;
    b.classList.toggle("is-active", aktif);
    b.setAttribute("aria-pressed", aktif ? "true" : "false");
    const lencana = b.querySelector("b");
    if (lencana) lencana.textContent = String(hitung[filter] || 0);
  });

  const daftar = state.filterRiwayat === "semua"
    ? state.riwayat
    : state.riwayat.filter((r) => r.crop === state.filterRiwayat);

  el.historyTotal.textContent = total
    ? `${daftar.length} dari ${total} entri tersimpan`
    : "Belum ada entri";

  el.clearHistoryPage.hidden = total === 0;
  el.historyFullList.innerHTML = daftar.map((r) => itemRiwayatHTML(r, true)).join("");

  const kosong = daftar.length === 0;
  el.historyFullEmpty.hidden = !kosong;
  if (kosong) {
    const tersaring = total > 0;
    el.historyEmptyTitle.textContent = tersaring
      ? "Tidak ada entri pada filter ini"
      : "Belum ada pemindaian tersimpan";
    el.historyEmptyText.textContent = tersaring
      ? "Pilih komoditas lain, atau tampilkan kembali seluruh riwayat."
      : "Buka salah satu modul deteksi, unggah daun, lalu jalankan analisis. Setiap hasil akan muncul di sini.";
    el.historyEmptyStart.hidden = tersaring;
    el.historyEmptyReset.hidden = !tersaring;
  }
}

function entriRiwayat(id) {
  return state.riwayat.find((r) => idEntri(r) === id) || null;
}

function waktuLengkap(t) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(t)) + " WIB";
}

function bukaDetailRiwayat(id) {
  const r = entriRiwayat(id);
  if (!r) return;

  state.detailRiwayat = r;
  const info = KOMODITAS[r.crop] || { nama: r.crop, latin: "" };
  const persen = Math.round(r.conf * 1000) / 10;

  el.historyDetailCrop.textContent = info.nama;
  el.historyModalTitle.textContent = r.label;
  el.historyDetailLatin.textContent = r.latin || info.latin || "";
  el.historyDetailScore.textContent = `${angka(persen)}%`;
  el.historyDetailMedia.innerHTML = r.thumb
    ? `<img src="${r.thumb}" alt="Foto pemindaian ${aman(r.label)}">`
    : `<svg><use href="${IKON[r.crop] || "#i-leaf"}"></use></svg>`;

  const baris = [
    ["Waktu", waktuLengkap(r.t)],
    ["Komoditas", info.nama],
    ["Model", r.model || "—"],
    ["Arsitektur", r.arch || "—"],
    ["Metode XAI", r.demo ? "demo (tanpa XAI)" : (r.metode ? labelMetode(r.metode) : "—")],
    ["Status", r.demo ? "mode demo" : (r.uncertain ? "keyakinan rendah" : "keyakinan cukup")],
  ];
  el.historyDetailGrid.innerHTML = baris
    .map(([k, v]) => `<div><dt>${aman(k)}</dt><dd>${aman(v)}</dd></div>`)
    .join("");

  const probs = Array.isArray(r.probs) ? r.probs : [];
  el.historyDetailProbs.innerHTML = `
    <p class="detail-sub">Probabilitas tersimpan</p>
    ${probs.length
      ? `<ul class="probs probs-compact">${probs.map(([nama, nilai]) => {
        const p = Math.round(nilai * 1000) / 10;
        return `<li>
          <span>${aman(nama)}</span>
          <span class="bar"><i style="--v:${Math.max(p, 0.6)}%"></i></span>
          <b>${angka(p)}%</b>
        </li>`;
      }).join("")}</ul>`
      : '<p class="detail-muted">Entri ini dibuat sebelum rincian probabilitas ikut disimpan.</p>'}`;

  el.historyDetailNote.textContent = r.demo
    ? "Entri mode demo. Foto Grad-CAM tidak disimpan karena model belum terpasang saat pemindaian."
    : "Gambar Grad-CAM tidak disimpan di riwayat. Buka modul deteksi untuk memindai foto baru.";
  el.historyDetailOpen.href = `#/deteksi/${r.crop}`;

  state.fokusDetail = document.activeElement;
  el.historyModal.hidden = false;
  perbaruiKunciGulir();
  el.historyModalClose.focus();
}

function tutupDetailRiwayat() {
  if (el.historyModal.hidden) return;
  el.historyModal.hidden = true;
  state.detailRiwayat = null;
  perbaruiKunciGulir();
  const fokus = state.fokusDetail;
  state.fokusDetail = null;
  if (fokus && fokus.isConnected && typeof fokus.focus === "function") fokus.focus();
}

function hapusRiwayat(id) {
  const r = entriRiwayat(id);
  if (!r) return;
  if (!confirm(`Hapus entri “${r.label}” dari riwayat?`)) return;

  state.riwayat = state.riwayat.filter((x) => idEntri(x) !== id);
  simpanRiwayat();
  if (state.detailRiwayat && idEntri(state.detailRiwayat) === id) tutupDetailRiwayat();
  gambarDashboard();
  toast("Entri riwayat dihapus.");
}

function hapusSemuaRiwayat() {
  if (!state.riwayat.length) return;
  if (!confirm("Hapus seluruh riwayat pemindaian di peramban ini?")) return;
  state.riwayat = [];
  simpanRiwayat();
  tutupDetailRiwayat();
  gambarDashboard();
  toast("Riwayat pemindaian dihapus.");
}

function namaBerkasRiwayat(ext) {
  const d = new Date();
  const dua = (n) => String(n).padStart(2, "0");
  return `plantcare-riwayat-${d.getFullYear()}${dua(d.getMonth() + 1)}${dua(d.getDate())}-${dua(d.getHours())}${dua(d.getMinutes())}.${ext}`;
}

function unduhTeks(nama, mime, isi) {
  const blob = new Blob([isi], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nama;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function selCsv(nilai) {
  let teks = String(nilai ?? "");
  if (/^[=+\-@]/.test(teks)) teks = `'${teks}`;
  return `"${teks.replace(/"/g, '""')}"`;
}

function eksporRiwayat(format) {
  if (!state.riwayat.length) {
    toast("Belum ada riwayat untuk diekspor.");
    return;
  }

  const urut = [...state.riwayat].sort((a, b) => a.t - b.t);

  if (format === "csv") {
    const kepala = ["Waktu", "Komoditas", "Kelas", "Keyakinan (%)", "Model", "Arsitektur", "Metode XAI", "Mode", "Ragu"];
    const baris = urut.map((r) => {
      const info = KOMODITAS[r.crop] || { nama: r.crop };
      return [
        waktuLengkap(r.t),
        info.nama,
        r.label,
        angka(Math.round(r.conf * 1000) / 10),
        r.model || "",
        r.arch || "",
        r.demo ? "demo" : (r.metode ? labelMetode(r.metode) : ""),
        r.demo ? "demo" : "live",
        r.uncertain ? "ya" : "tidak",
      ].map(selCsv).join(";");
    });
    const isi = "\ufeff" + [kepala.map(selCsv).join(";"), ...baris].join("\r\n");
    unduhTeks(namaBerkasRiwayat("csv"), "text/csv;charset=utf-8", isi);
    toast(`${urut.length} entri diekspor ke CSV.`);
    return;
  }

  const entri = urut.map(({ thumb, ...r }) => ({
    ...r,
    waktu: new Date(r.t).toISOString(),
  }));
  const isi = JSON.stringify({
    aplikasi: "PlantCare AI",
    dibuat: new Date().toISOString(),
    jumlah: entri.length,
    catatan: "Riwayat tersimpan di peramban pengguna; gambar mini tidak disertakan.",
    entri,
  }, null, 2);
  unduhTeks(namaBerkasRiwayat("json"), "application/json;charset=utf-8", isi);
  toast(`${entri.length} entri diekspor ke JSON.`);
}

/* ---------------------------------------------------------------- evaluasi */

const KELOMPOK_EVAL = ["Kinerja", "Data", "Pelatihan", "XAI"];

async function muatEvaluasi() {
  if (state.evaluasi) return state.evaluasi;
  try {
    const res = await fetch("api/evaluation", { cache: "no-store" });
    if (!res.ok) throw new Error("aset tidak tersedia");
    state.evaluasi = await res.json();
  } catch {
    state.evaluasi = {};
  }
  return state.evaluasi;
}

const LB_MIN = 1;
const LB_MAX = 5;

function daftarEvalSekarang() {
  return (state.evaluasi?.[state.evalKom] || []).map((a) => ({
    file: a.file,
    src: `training_assets/${encodeURIComponent(a.file)}`,
    judul: a.title,
    grup: a.group || "Evaluasi",
  }));
}

function perbaruiKunciGulir() {
  document.body.classList.toggle(
    "modal-open",
    !el.lightbox.hidden || !el.historyModal.hidden,
  );
}

function bukaGambarEval(file) {
  const daftar = daftarEvalSekarang();
  if (!daftar.length) return;

  const idx = Math.max(0, daftar.findIndex((a) => a.file === file));
  state.lightbox = {
    daftar,
    idx,
    skala: 1,
    x: 0,
    y: 0,
    seret: null,
    fokus: document.activeElement,
  };

  el.lightbox.hidden = false;
  gambarLightbox();
  perbaruiKunciGulir();
  el.lightboxClose.focus();
}

function gambarLightbox() {
  const lb = state.lightbox;
  const item = lb.daftar[lb.idx];
  if (!item) return;

  el.lightboxImg.src = item.src;
  el.lightboxImg.alt = item.judul;
  el.lightboxTitle.textContent = item.judul;
  el.lightboxGroup.textContent = item.grup;
  el.lightboxCount.textContent = `${lb.idx + 1} / ${lb.daftar.length}`;
  el.lightboxPrev.disabled = lb.idx === 0;
  el.lightboxNext.disabled = lb.idx === lb.daftar.length - 1;
  terapkanLightbox();
}

function terapkanLightbox() {
  const lb = state.lightbox;
  el.lightboxImg.style.transform = `translate(${lb.x}px, ${lb.y}px) scale(${lb.skala})`;
  el.lightboxZoomReset.textContent = `${Math.round(lb.skala * 100)}%`;
  el.lightboxStage.classList.toggle("is-zoomed", lb.skala > 1.001);
}

function batasLightbox() {
  const lb = state.lightbox;
  const img = el.lightboxImg;
  const stage = el.lightboxStage;
  if (!img.offsetWidth) return;

  const maxX = Math.max(0, (img.offsetWidth * lb.skala - stage.clientWidth) / 2);
  const maxY = Math.max(0, (img.offsetHeight * lb.skala - stage.clientHeight) / 2);
  lb.x = Math.min(maxX, Math.max(-maxX, lb.x));
  lb.y = Math.min(maxY, Math.max(-maxY, lb.y));
}

function aturSkalaLightbox(nilai, cx, cy) {
  const lb = state.lightbox;
  const baru = Math.min(LB_MAX, Math.max(LB_MIN, nilai));
  if (Math.abs(baru - lb.skala) < 0.001) return;

  const rect = el.lightboxStage.getBoundingClientRect();
  const px = (cx ?? rect.left + rect.width / 2) - rect.left - rect.width / 2;
  const py = (cy ?? rect.top + rect.height / 2) - rect.top - rect.height / 2;
  const rasio = baru / lb.skala;

  lb.x = px - (px - lb.x) * rasio;
  lb.y = py - (py - lb.y) * rasio;
  lb.skala = baru;

  if (baru === LB_MIN) {
    lb.x = 0;
    lb.y = 0;
  }

  batasLightbox();
  terapkanLightbox();
}

function pindahLightbox(arah) {
  const lb = state.lightbox;
  const idx = lb.idx + arah;
  if (idx < 0 || idx >= lb.daftar.length) return;

  lb.idx = idx;
  lb.skala = 1;
  lb.x = 0;
  lb.y = 0;
  lb.seret = null;
  el.lightboxStage.classList.remove("is-dragging");
  gambarLightbox();
}

function tutupLightbox() {
  if (el.lightbox.hidden) return;

  el.lightbox.hidden = true;
  el.lightboxImg.removeAttribute("src");
  const fokus = state.lightbox.fokus;
  state.lightbox = { daftar: [], idx: 0, skala: 1, x: 0, y: 0, seret: null, fokus: null };
  perbaruiKunciGulir();
  if (fokus && typeof fokus.focus === "function") fokus.focus();
}

function gambarEvaluasi() {
  if (!el.evalGrid || !el.evalTabs) return;
  const kom = state.evalKom || "cabai";

  el.evalTabs.querySelectorAll(".eval-tab").forEach((b) => {
    const aktif = b.dataset.eval === kom;
    b.classList.toggle("is-active", aktif);
    b.setAttribute("aria-selected", aktif ? "true" : "false");
  });

  if (!state.evaluasi) {
    el.evalNote.textContent = "Memuat aset evaluasi…";
    el.evalEmpty.hidden = true;
    el.evalGrid.innerHTML = "";
    if (el.evalChip) el.evalChip.lastElementChild.textContent = "memuat…";
    muatEvaluasi().then(() => {
      if (state.rute === "evaluasi") gambarEvaluasi();
    });
    return;
  }

  const daftar = state.evaluasi[kom] || [];
  const info = KOMODITAS[kom] || { nama: kom };

  if (el.evalChip) {
    el.evalChip.lastElementChild.textContent = daftar.length
      ? `${daftar.length} aset · ${info.nama}`
      : `belum ada aset · ${info.nama}`;
  }

  el.evalNote.textContent = daftar.length
    ? `${daftar.length} aset evaluasi ${info.nama.toLowerCase()}, dikelompokkan menurut jenis bukti. Klik gambar untuk membuka pratinjau dengan zoom dan panah.`
    : `Belum ada aset evaluasi untuk ${info.nama.toLowerCase()}.`;

  el.evalEmpty.hidden = daftar.length > 0;
  el.evalGrid.innerHTML = "";
  if (!daftar.length) return;

  const grup = new Map(KELOMPOK_EVAL.map((g) => [g, []]));
  daftar.forEach((a) => {
    const g = a.group || "Lainnya";
    if (!grup.has(g)) grup.set(g, []);
    grup.get(g).push(a);
  });

  grup.forEach((items, namaGrup) => {
    if (!items.length) return;

    const judul = document.createElement("h2");
    judul.className = "eval-group-title";
    judul.textContent = namaGrup;
    el.evalGrid.appendChild(judul);

    const baris = document.createElement("div");
    baris.className = "eval-row";

    items.forEach((a) => {
      const src = `training_assets/${encodeURIComponent(a.file)}`;
      const fig = document.createElement("figure");
      fig.className = "eval-card";

      const img = document.createElement("img");
      img.loading = "lazy";
      img.decoding = "async";
      img.src = src;
      img.alt = a.title;

      const cap = document.createElement("figcaption");
      cap.textContent = a.title;

      fig.append(img, cap);
      fig.tabIndex = 0;
      fig.setAttribute("role", "button");
      fig.setAttribute("aria-label", `Buka ${a.title}`);
      fig.addEventListener("click", () => bukaGambarEval(a.file));
      fig.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          bukaGambarEval(a.file);
        }
      });

      baris.appendChild(fig);
    });

    el.evalGrid.appendChild(baris);
  });
}

/* -------------------------------------------------------------- deteksi UI */

function gambarKepalaDeteksi() {
  const info = KOMODITAS[state.crop];
  const model = state.mode === "live" ? state.models[state.crop] : null;
  const metode = model ? labelMetode(model.xai) : "Grad-CAM++";

  el.cropKicker.textContent = `Modul agronomi ${info.nama.toLowerCase()}`;
  el.cropTitle.textContent = `Deteksi penyakit daun ${info.nama.toLowerCase()}`;
  el.cropSub.textContent = `${info.latin} — unggah satu foto daun untuk melihat diagnosis dan peta ${metode}.`;

  el.cropAcc.textContent = model?.acc ? `${angka(model.acc * 100)}%` : "—";
  el.cropModel.textContent = model
    ? `${model.arch || "model"} · ${model.mode || "float32"}`
    : (state.mode === "live" ? "belum terpasang" : "demo");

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
    return pesan(`Ukuran gambar melebihi ${MAKS_MB} MB. Kecilkan dulu atau ambil foto ulang.`, true);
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
  const metode = hasil.metode ? labelMetode(hasil.metode) : "demo";
  const ambang = Number((hasil.threshold || {}).min_confidence) || 0.5;
  const ragu = !!hasil.uncertain || keyakinan < ambang;

  el.resultChip.textContent = hasil.model === "demo"
    ? "model contoh"
    : `${potong(hasil.model, 22)} · ${metode}`;
  el.verdictLabel.textContent = hasil.label;

  let state_ = panduan.state;
  if (ragu) state_ = "Keyakinan rendah";
  el.verdictState.textContent = state_;
  el.verdictState.classList.toggle("is-healthy", !ragu && panduan === PANDUAN.sehat);
  el.verdictState.classList.toggle("is-warn", ragu);

  el.verdictLatin.textContent = `${hasil.latin || info.latin} · ${info.nama}`;
  el.verdictNote.textContent = `Keyakinan ${angka(persen)}% · ${metode} · ${angka(hasil.latency_ms, 0)} ms`
    + (hasil.tag ? ` · ${hasil.tag}` : "");

  if (el.uncertain) {
    const alasan = Array.isArray(hasil.uncertain_alasan) ? hasil.uncertain_alasan : [];
    const kualitas = hasil.kualitas || {};
    const catatan = Array.isArray(kualitas.catatan) ? kualitas.catatan : [];
    const pesanRagu = [...alasan, ...catatan];
    el.uncertain.hidden = !ragu;
    if (ragu) {
      el.uncertainText.textContent = pesanRagu.length
        ? `Model ragu: ${pesanRagu.join("; ")}.`
        : "Keyakinan rendah. Foto ulang dengan satu daun memenuhi bingkai dan cahaya merata.";
    }
  }

  el.verdictScore.innerHTML = `<span class="score-line">${angka(persen)}<small>%</small></span>`;

  if (hasil.image && hasil.gradcam) {
    el.camAsli.src = hasil.original || hasil.image;
    el.camPanas.src = hasil.gradcam;
    if (el.camPanasCap) el.camPanasCap.textContent = metode;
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

  siapkanUmpan();
}

/* ------------------------------------------------------- laporan PNG/PDF */

const LAPORAN = {
  lebar: 1240,
  tinggi: 1754, /* A4 210x297 mm pada 150 dpi */
  pad: 64,
  bg: "#f7f9f4",
  ink: "#131b2e",
  soft: "#404940",
  muted: "#6b736c",
  garis: "#e0e6da",
  hijau: "#004c22",
  hijauTua: "#0a3a22",
  mint: "#8bd79b",
  hijauMuda: "#e8f7ec",
};

function setFont(ctx, ukuran, berat = 400, kepala = false) {
  const keluarga = kepala
    ? '"Manrope", "Segoe UI", system-ui, sans-serif'
    : '"Inter", "Segoe UI", system-ui, sans-serif';
  ctx.font = `${berat} ${ukuran}px ${keluarga}`;
}

function setSpasi(ctx, nilai) {
  try { ctx.letterSpacing = nilai; } catch { /* peramban lama: tanpa spasi huruf */ }
}

function kotakBulat(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function bungkusTeks(ctx, teks, lebar) {
  const kata = String(teks || "").split(/\s+/).filter(Boolean);
  const baris = [];
  let kini = "";
  kata.forEach((k) => {
    const coba = kini ? `${kini} ${k}` : k;
    if (kini && ctx.measureText(coba).width > lebar) {
      baris.push(kini);
      kini = k;
    } else {
      kini = coba;
    }
  });
  if (kini) baris.push(kini);
  return baris.length ? baris : [""];
}

function tulisBungkus(ctx, teks, x, y, lebar, tinggiBaris, maksBaris = 99) {
  const baris = bungkusTeks(ctx, teks, lebar);
  const pakai = baris.slice(0, maksBaris);
  if (baris.length > maksBaris && pakai.length) {
    let akhir = pakai[pakai.length - 1];
    while (akhir.length > 1 && ctx.measureText(`${akhir}…`).width > lebar) {
      akhir = akhir.slice(0, -1);
    }
    pakai[pakai.length - 1] = `${akhir}…`;
  }
  pakai.forEach((b, i) => ctx.fillText(b, x, y + i * tinggiBaris));
  return y + pakai.length * tinggiBaris;
}

function gambarPas(ctx, img, x, y, w, h, mode = "contain") {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  if (mode === "stretch") {
    ctx.save();
    kotakBulat(ctx, x, y, w, h, 12);
    ctx.clip();
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
    return;
  }
  const skala = mode === "cover" ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
  const dw = iw * skala;
  const dh = ih * skala;
  ctx.save();
  kotakBulat(ctx, x, y, w, h, 12);
  ctx.clip();
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

async function gambarSiap(img) {
  if (!img || !img.getAttribute("src")) return null;
  if (img.complete && img.naturalWidth) return img;
  try { await img.decode(); } catch { /* lanjut bila gagal */ }
  return img.naturalWidth ? img : null;
}

async function buatLaporan() {
  const h = state.hasil;
  if (!h) return null;

  try { await document.fonts.ready; } catch { /* font sistem tetap dipakai */ }

  const info = KOMODITAS[state.crop];
  const persen = Math.round(Math.max(0, Math.min(1, h.confidence)) * 1000) / 10;
  const metode = h.metode ? labelMetode(h.metode) : "demo";
  const panduan = pilihPanduan(h.label, h.confidence);
  const ambang = Number((h.threshold || {}).min_confidence) || 0.5;
  const ragu = !!h.uncertain || h.confidence < ambang;
  const waktu = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "long", timeStyle: "short",
  }).format(new Date());

  const fotoAsli = await gambarSiap(h.image ? el.camAsli : el.preview);
  const fotoCam = await gambarSiap(el.camPanas);

  const W = LAPORAN.lebar;
  const PAD = LAPORAN.pad;
  const dalam = W - PAD * 2;
  const kanvas = document.createElement("canvas");
  kanvas.width = W;
  kanvas.height = LAPORAN.tinggi;
  const ctx = kanvas.getContext("2d");
  ctx.textBaseline = "top";
  ctx.fillStyle = LAPORAN.bg;
  ctx.fillRect(0, 0, W, kanvas.height);

  // --- kepala -----------------------------------------------------------
  const tinggiKepala = 132;
  ctx.fillStyle = LAPORAN.hijauTua;
  ctx.fillRect(0, 0, W, tinggiKepala);
  ctx.fillStyle = LAPORAN.mint;
  ctx.fillRect(0, tinggiKepala - 5, W, 5);

  ctx.fillStyle = "#ffffff";
  setFont(ctx, 38, 800, true);
  ctx.fillText("PlantCare AI", PAD, 32);
  ctx.fillStyle = "rgba(255,255,255,.74)";
  setFont(ctx, 20, 500);
  ctx.fillText(`Laporan analisis daun ${info.nama.toLowerCase()}`, PAD, 86);

  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,.9)";
  setFont(ctx, 21, 500);
  ctx.fillText(waktu, W - PAD, 36);
  ctx.fillStyle = "rgba(255,255,255,.6)";
  setFont(ctx, 19, 400);
  ctx.fillText(`Model ${h.model}`, W - PAD, 70);
  ctx.fillText(`${metode}${h.tag ? ` · ${h.tag}` : ""}`, W - PAD, 96);
  ctx.textAlign = "left";

  let y = tinggiKepala + 42;

  // --- chip keyakinan (kanan atas) -------------------------------------
  const chipW = 250;
  const chipH = 118;
  kotakBulat(ctx, W - PAD - chipW, y - 6, chipW, chipH, 16);
  ctx.fillStyle = LAPORAN.hijauMuda;
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = LAPORAN.hijau;
  setFont(ctx, 60, 800, true);
  ctx.fillText(`${angka(persen)}%`, W - PAD - chipW / 2, y + 12);
  setFont(ctx, 19, 600);
  ctx.fillStyle = LAPORAN.soft;
  ctx.fillText("keyakinan model", W - PAD - chipW / 2, y + 84);
  ctx.textAlign = "left";

  // --- hasil ------------------------------------------------------------
  const lebarJudul = dalam - chipW - 28;
  ctx.fillStyle = LAPORAN.muted;
  setFont(ctx, 19, 700);
  setSpasi(ctx, "2.2px");
  ctx.fillText("HASIL KLASIFIKASI", PAD, y);
  setSpasi(ctx, "0px");

  y += 34;
  ctx.fillStyle = LAPORAN.ink;
  setFont(ctx, 52, 800, true);
  y = tulisBungkus(ctx, h.label, PAD, y, lebarJudul, 60, 2);

  y += 8;
  ctx.fillStyle = LAPORAN.muted;
  setFont(ctx, 22, 500);
  y = tulisBungkus(ctx, `${h.latin || info.latin} · ${info.nama}`, PAD, y, lebarJudul, 29, 2);

  y += 10;
  ctx.fillStyle = ragu ? "#7a4b00" : LAPORAN.soft;
  setFont(ctx, 20, 600);
  const status = ragu ? "Keyakinan rendah — hasil ini sebaiknya diverifikasi ulang" : panduan.state;
  y = tulisBungkus(ctx, status, PAD, y, lebarJudul, 26, 2);

  y += 32;

  // --- citra asli + peta XAI (utuh, tidak dipotong) ---------------------
  const rasio = (fotoAsli && (fotoAsli.naturalWidth || fotoAsli.width))
    ? (fotoAsli.naturalWidth || fotoAsli.width) / (fotoAsli.naturalHeight || fotoAsli.height)
    : 2;
  const jarak = 24;
  const kotakUntuk = (lebarMaks, tinggiMaks) => {
    let w = lebarMaks;
    let t2 = w / rasio;
    if (t2 > tinggiMaks) {
      t2 = tinggiMaks;
      w = t2 * rasio;
    }
    return { w: Math.round(w), t: Math.round(t2) };
  };
  const kk = fotoCam ? kotakUntuk((dalam - jarak) / 2, 460) : kotakUntuk(dalam, 560);
  const totalGambar = fotoCam ? kk.w * 2 + jarak : kk.w;
  const xGambar = PAD + Math.round((dalam - totalGambar) / 2);

  const kotakGambar = (img, x, judul, mode = "contain") => {
    kotakBulat(ctx, x, y, kk.w, kk.t, 14);
    ctx.fillStyle = "#eef2ea";
    ctx.fill();
    if (img) {
      gambarPas(ctx, img, x, y, kk.w, kk.t, mode);
    } else {
      ctx.fillStyle = LAPORAN.muted;
      setFont(ctx, 19, 500);
      ctx.textAlign = "center";
      ctx.fillText("tidak tersedia", x + kk.w / 2, y + kk.t / 2 - 10);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = LAPORAN.muted;
    setFont(ctx, 19, 600);
    ctx.textAlign = "center";
    ctx.fillText(judul, x + kk.w / 2, y + kk.t + 14);
    ctx.textAlign = "left";
  };

  if (fotoCam) {
    kotakGambar(fotoAsli, xGambar, "Citra asli");
    kotakGambar(fotoCam, xGambar + kk.w + jarak, `Peta ${metode}`, "stretch");
  } else {
    kotakGambar(fotoAsli, xGambar, "Citra asli");
  }
  y += kk.t + 46;

  // --- probabilitas -----------------------------------------------------
  const potongLebar = (teks, lebar) => {
    let s = String(teks || "");
    if (ctx.measureText(s).width <= lebar) return s;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > lebar) s = s.slice(0, -1);
    return `${s}…`;
  };

  ctx.fillStyle = LAPORAN.ink;
  setFont(ctx, 27, 800, true);
  ctx.fillText("Probabilitas setiap kelas", PAD, y);
  y += 48;

  const daftarProb = (Array.isArray(h.probs) && h.probs.length ? h.probs : h.top3 || []).slice(0, 5);
  const lebarLabel = 430;
  const lebarNilai = 100;
  const lebarBar = dalam - lebarLabel - lebarNilai;
  daftarProb.forEach(([nama, nilai], i) => {
    const p = Math.round(Math.max(0, Math.min(1, nilai)) * 1000) / 10;
    setFont(ctx, 21, i === 0 ? 700 : 500);
    ctx.fillStyle = i === 0 ? LAPORAN.ink : LAPORAN.soft;
    ctx.fillText(potongLebar(nama, lebarLabel - 28), PAD, y + 2);

    kotakBulat(ctx, PAD + lebarLabel, y + 7, lebarBar, 12, 6);
    ctx.fillStyle = "#e6ece1";
    ctx.fill();
    kotakBulat(ctx, PAD + lebarLabel, y + 7, Math.max(4, lebarBar * Math.min(1, nilai)), 12, 6);
    ctx.fillStyle = i === 0 ? LAPORAN.hijau : LAPORAN.mint;
    ctx.fill();

    ctx.textAlign = "right";
    ctx.fillStyle = LAPORAN.soft;
    setFont(ctx, 20, 600);
    ctx.fillText(`${angka(p)}%`, W - PAD, y + 2);
    ctx.textAlign = "left";
    y += 44;
  });

  y += 18;

  // --- ciri & langkah ---------------------------------------------------
  const blokSaran = (judul, butir) => {
    setFont(ctx, 21, 500);
    const isi = (butir || []).slice(0, 3).map((t) => bungkusTeks(ctx, t, dalam - 64));
    const tinggiBaris = 29;
    const tinggi = 54 + isi.reduce((n, baris) => n + baris.length * tinggiBaris + 10, 0) + 12;
    kotakBulat(ctx, PAD, y, dalam, tinggi, 14);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = LAPORAN.garis;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = LAPORAN.hijau;
    setFont(ctx, 22, 700);
    ctx.fillText(judul, PAD + 22, y + 17);
    let barisY = y + 54;
    setFont(ctx, 21, 500);
    isi.forEach((baris) => {
      ctx.fillStyle = LAPORAN.mint;
      ctx.fillText("•", PAD + 22, barisY);
      ctx.fillStyle = LAPORAN.soft;
      baris.forEach((b, i) => ctx.fillText(b, PAD + 46, barisY + i * tinggiBaris));
      barisY += baris.length * tinggiBaris + 10;
    });
    y += tinggi + 18;
  };

  blokSaran("Ciri yang sesuai", panduan.tanda);
  blokSaran("Langkah awal", panduan.langkah);

  // --- catatan kehati-hatian -------------------------------------------
  setFont(ctx, 19, 500);
  const catatan = h.confidence < ambang
    ? "Keyakinan rendah. Foto ulang dengan latar polos, satu daun memenuhi bingkai, dan cahaya merata sebelum menyimpulkan apa pun."
    : "Hasil ini adalah bantuan penyaringan, bukan diagnosis. Konfirmasi dengan penyuluh pertanian sebelum mengambil tindakan pengendalian.";
  const barisCatatan = bungkusTeks(ctx, catatan, dalam - 40);
  const tinggiCatatan = 32 + barisCatatan.length * 25;
  kotakBulat(ctx, PAD, y, dalam, tinggiCatatan, 12);
  ctx.fillStyle = "#fbf7ee";
  ctx.fill();
  ctx.fillStyle = "#6b6046";
  barisCatatan.forEach((b, i) => ctx.fillText(b, PAD + 20, y + 16 + i * 25));
  y += tinggiCatatan;

  // --- kaki (menempel di bawah halaman A4) ------------------------------
  const yGaris = Math.max(y + 30, LAPORAN.tinggi - PAD - 38);
  ctx.strokeStyle = LAPORAN.garis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD, yGaris + 0.5);
  ctx.lineTo(W - PAD, yGaris + 0.5);
  ctx.stroke();

  ctx.fillStyle = LAPORAN.muted;
  setFont(ctx, 19, 500);
  ctx.fillText("PlantCare AI — klasifikasi penyakit daun cabai, kentang, dan terong", PAD, yGaris + 16);
  ctx.textAlign = "right";
  ctx.fillText("Bantuan penyaringan, bukan diagnosis", W - PAD, yGaris + 16);
  ctx.textAlign = "left";

  return kanvas;
}

function pdfDariJpeg(bytes, lebarPx, tinggiPx) {
  const enc = new TextEncoder();
  const potongan = [];
  let posisi = 0;
  const tulis = (bagian) => {
    const b = typeof bagian === "string" ? enc.encode(bagian) : bagian;
    potongan.push(b);
    posisi += b.length;
  };

  // A4 portrait 210 x 297 mm dalam poin
  const lebar = 595.28;
  const tinggi = 841.89;
  const offset = {};
  const mulai = (n) => {
    offset[n] = posisi;
    tulis(`${n} 0 obj\n`);
  };
  const selesai = () => tulis("endobj\n");

  tulis("%PDF-1.4\n");

  mulai(1);
  tulis("<</Type/Catalog/Pages 2 0 R>>\n");
  selesai();

  mulai(2);
  tulis("<</Type/Pages/Kids[3 0 R]/Count 1>>\n");
  selesai();

  mulai(3);
  tulis(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${lebar} ${tinggi}]`
    + "/Resources<</XObject<</Im0 4 0 R>>>>/Contents 5 0 R>>\n");
  selesai();

  mulai(4);
  tulis(`<</Type/XObject/Subtype/Image/Width ${lebarPx}/Height ${tinggiPx}`
    + "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode"
    + `/Length ${bytes.length}>>\nstream\n`);
  tulis(bytes);
  tulis("\nendstream\n");
  selesai();

  const isi = `q\n${lebar} 0 0 ${tinggi} 0 0 cm\n/Im0 Do\nQ\n`;
  mulai(5);
  tulis(`<</Length ${enc.encode(isi).length}>>\nstream\n${isi}endstream\n`);
  selesai();

  const xref = posisi;
  tulis("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    tulis(`${String(offset[i]).padStart(10, "0")} 00000 n \n`);
  }
  tulis(`trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`);

  return new Blob(potongan, { type: "application/pdf" });
}

function namaLaporan(ekstensi) {
  const d = new Date();
  const dua = (n) => String(n).padStart(2, "0");
  const stempel = `${d.getFullYear()}${dua(d.getMonth() + 1)}${dua(d.getDate())}`
    + `-${dua(d.getHours())}${dua(d.getMinutes())}`;
  return `plantcare-${state.crop}-${stempel}.${ekstensi}`;
}

async function blobLaporan(jenis) {
  const kanvas = await buatLaporan();
  if (!kanvas) throw new Error("Belum ada hasil untuk diunduh.");

  if (jenis === "png") {
    const blob = await new Promise((r) => kanvas.toBlob(r, "image/png"));
    if (!blob) throw new Error("PNG gagal dibuat.");
    return blob;
  }

  const jpeg = await new Promise((r) => kanvas.toBlob(r, "image/jpeg", 0.92));
  if (!jpeg) throw new Error("Gambar untuk PDF gagal dibuat.");
  return pdfDariJpeg(new Uint8Array(await jpeg.arrayBuffer()), kanvas.width, kanvas.height);
}

function simpanBerkas(blob, nama) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nama;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function unduhLaporan(jenis) {
  if (!state.hasil) return;
  const tombol = jenis === "png" ? el.downloadPng : el.downloadPdf;
  const teks = tombol?.querySelector("span");
  const label = teks ? teks.textContent : "";
  if (tombol) tombol.disabled = true;
  if (teks) teks.textContent = "Menyiapkan…";
  try {
    const blob = await blobLaporan(jenis);
    simpanBerkas(blob, namaLaporan(jenis));
    toast(jenis === "png" ? "Laporan PNG diunduh." : "Laporan PDF diunduh.");
  } catch (err) {
    toast(err.message || "Laporan gagal dibuat.");
  } finally {
    if (tombol) tombol.disabled = false;
    if (teks) teks.textContent = label;
  }
}

if (el.downloadPng) el.downloadPng.addEventListener("click", () => unduhLaporan("png"));
if (el.downloadPdf) el.downloadPdf.addEventListener("click", () => unduhLaporan("pdf"));

/* ---------------------------------------------------------- umpan balik */

function tampilkanKelasUmpan() {
  const info = KOMODITAS[state.crop];
  const model = state.models[state.crop];
  const kelas = Array.from(new Set(
    (model && Array.isArray(model.classes) && model.classes.length)
      ? model.classes
      : info.kelasDemo
  ));

  el.feedbackClass.innerHTML = "";
  const kosong = document.createElement("option");
  kosong.value = "";
  kosong.textContent = "Pilih kelas yang benar…";
  el.feedbackClass.appendChild(kosong);

  kelas.forEach((k) => {
    const opsi = document.createElement("option");
    opsi.value = k;
    opsi.textContent = k;
    el.feedbackClass.appendChild(opsi);
  });

  const lain = document.createElement("option");
  lain.value = "Tidak yakin / bukan daun";
  lain.textContent = "Tidak yakin / bukan daun";
  el.feedbackClass.appendChild(lain);
}

async function muatTotalUmpan() {
  try {
    const res = await fetch("api/feedback", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const total = Number(data.total) || 0;
    el.feedbackCount.textContent = total
      ? `${total} laporan terkumpul`
      : "beri tahu kami kelas yang benar";
  } catch {
    /* server diam; teks bawaan tetap dipakai */
  }
}

function siapkanUmpan() {
  if (!el.feedbackForm) return;
  tampilkanKelasUmpan();
  el.feedbackForm.reset();
  el.feedbackForm.hidden = true;
  el.feedbackThanks.hidden = true;
  el.feedbackError.hidden = true;
  el.feedbackToggle.setAttribute("aria-expanded", "false");
  state.umpanTerkirim = false;
  el.feedbackToggle.disabled = false;
  muatTotalUmpan();
}

function tutupUmpan() {
  el.feedbackForm.hidden = true;
  el.feedbackToggle.setAttribute("aria-expanded", "false");
  el.feedbackError.hidden = true;
}

if (el.feedbackToggle) {
  el.feedbackToggle.addEventListener("click", () => {
    if (state.umpanTerkirim) return;
    const buka = el.feedbackForm.hidden;
    el.feedbackForm.hidden = !buka;
    el.feedbackToggle.setAttribute("aria-expanded", String(buka));
    el.feedbackError.hidden = true;
    if (buka) el.feedbackClass.focus();
  });

  el.feedbackCancel.addEventListener("click", tutupUmpan);

  el.feedbackForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.hasil || state.umpanTerkirim) return;

    const pilihan = el.feedbackClass.value;
    if (!pilihan) {
      el.feedbackError.textContent = "Pilih kelas yang benar, atau “Tidak yakin / bukan daun”.";
      el.feedbackError.hidden = false;
      el.feedbackClass.focus();
      return;
    }

    const h = state.hasil;
    const labelAsli = el.feedbackSend.textContent;
    el.feedbackSend.disabled = true;
    el.feedbackSend.textContent = "Mengirim…";
    el.feedbackError.hidden = true;

    try {
      const res = await fetch("api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crop: state.crop,
          label_model: h.label,
          kelas_model: h.kelas || "",
          confidence: Math.round(h.confidence * 1000) / 1000,
          model: h.model,
          metode: h.metode || "",
          label_benar: pilihan,
          catatan: el.feedbackNote.value,
          demo: h.model === "demo",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Server menolak umpan balik.");

      const total = Number(data.total) || 0;
      const nomor = Number(data.id) || total;
      state.umpanTerkirim = true;
      tutupUmpan();
      el.feedbackThanks.innerHTML = `<svg><use href="#i-check"></use></svg><span>Terima kasih. Laporan ${aman(String(nomor))} tersimpan`
        + (total ? ` — total ${aman(String(total))} laporan.` : ".")
        + " Foto tidak ikut dikirim.</span>";
      el.feedbackThanks.hidden = false;
      el.feedbackCount.textContent = total ? `${total} laporan terkumpul` : "";
      el.feedbackToggle.disabled = true;
      toast("Umpan balik terkirim. Terima kasih.");
    } catch (err) {
      el.feedbackError.textContent = err.message || "Umpan balik gagal dikirim.";
      el.feedbackError.hidden = false;
    } finally {
      el.feedbackSend.disabled = false;
      el.feedbackSend.textContent = labelAsli;
    }
  });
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

el.clearHistory.addEventListener("click", hapusSemuaRiwayat);
el.clearHistoryPage.addEventListener("click", hapusSemuaRiwayat);

document.addEventListener("click", (e) => {
  const target = e.target instanceof Element ? e.target : null;
  if (!target) return;

  const buka = target.closest("[data-history-open]");
  if (buka) {
    bukaDetailRiwayat(buka.dataset.historyOpen);
    return;
  }

  const hapus = target.closest("[data-history-del]");
  if (hapus) hapusRiwayat(hapus.dataset.historyDel);
});

el.historyFilters.addEventListener("click", (e) => {
  const tombol = e.target.closest(".filter-chip");
  if (!tombol) return;
  state.filterRiwayat = tombol.dataset.filter || "semua";
  gambarHalamanRiwayat();
});

el.historyEmptyReset.addEventListener("click", () => {
  state.filterRiwayat = "semua";
  gambarHalamanRiwayat();
});

el.exportCsv.addEventListener("click", () => eksporRiwayat("csv"));
el.exportJson.addEventListener("click", () => eksporRiwayat("json"));

el.historyModalClose.addEventListener("click", tutupDetailRiwayat);
el.historyModal.querySelector("[data-history-close]").addEventListener("click", tutupDetailRiwayat);
el.historyDetailOpen.addEventListener("click", tutupDetailRiwayat);
el.historyDetailDelete.addEventListener("click", () => {
  if (state.detailRiwayat) hapusRiwayat(idEntri(state.detailRiwayat));
});

function jebakFokus(e, wadah) {
  if (e.key !== "Tab") return;
  const fokusable = Array.from(wadah.querySelectorAll(
    'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )).filter((n) => n.offsetParent !== null);
  if (!fokusable.length) return;

  const pertama = fokusable[0];
  const terakhir = fokusable[fokusable.length - 1];
  if (e.shiftKey && document.activeElement === pertama) {
    e.preventDefault();
    terakhir.focus();
  } else if (!e.shiftKey && document.activeElement === terakhir) {
    e.preventDefault();
    pertama.focus();
  }
}

document.addEventListener("keydown", (e) => {
  if (!el.lightbox.hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      tutupLightbox();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      pindahLightbox(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      pindahLightbox(1);
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      aturSkalaLightbox(state.lightbox.skala * 1.25);
    } else if (e.key === "-") {
      e.preventDefault();
      aturSkalaLightbox(state.lightbox.skala / 1.25);
    } else if (e.key === "0") {
      e.preventDefault();
      aturSkalaLightbox(1);
    } else if (e.key === "Tab") {
      jebakFokus(e, el.lightbox);
    }
    return;
  }

  if (!el.historyModal.hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      tutupDetailRiwayat();
    } else if (e.key === "Tab") {
      jebakFokus(e, el.historyModal);
    }
  }
});

/* ------------------------------------------------------------ lightbox UI */

el.lightboxClose.addEventListener("click", tutupLightbox);
el.lightbox.querySelector("[data-lightbox-close]").addEventListener("click", tutupLightbox);
el.lightboxPrev.addEventListener("click", () => pindahLightbox(-1));
el.lightboxNext.addEventListener("click", () => pindahLightbox(1));
el.lightboxZoomIn.addEventListener("click", () => aturSkalaLightbox(state.lightbox.skala * 1.25));
el.lightboxZoomOut.addEventListener("click", () => aturSkalaLightbox(state.lightbox.skala / 1.25));
el.lightboxZoomReset.addEventListener("click", () => aturSkalaLightbox(1));

el.lightboxImg.addEventListener("load", () => {
  if (el.lightbox.hidden) return;
  batasLightbox();
  terapkanLightbox();
});

el.lightboxStage.addEventListener("wheel", (e) => {
  if (el.lightbox.hidden) return;
  e.preventDefault();
  aturSkalaLightbox(
    state.lightbox.skala * (e.deltaY < 0 ? 1.2 : 1 / 1.2),
    e.clientX,
    e.clientY,
  );
}, { passive: false });

el.lightboxStage.addEventListener("dblclick", (e) => {
  aturSkalaLightbox(state.lightbox.skala > 1.01 ? 1 : 2, e.clientX, e.clientY);
});

el.lightboxStage.addEventListener("pointerdown", (e) => {
  const lb = state.lightbox;
  if (e.button !== 0 || lb.skala <= 1.001) return;
  e.preventDefault();
  lb.seret = { x: e.clientX, y: e.clientY, x0: lb.x, y0: lb.y };
  el.lightboxStage.classList.add("is-dragging");
  if (el.lightboxStage.setPointerCapture) {
    el.lightboxStage.setPointerCapture(e.pointerId);
  }
});

el.lightboxStage.addEventListener("pointermove", (e) => {
  const lb = state.lightbox;
  if (!lb.seret) return;
  lb.x = lb.seret.x0 + (e.clientX - lb.seret.x);
  lb.y = lb.seret.y0 + (e.clientY - lb.seret.y);
  batasLightbox();
  terapkanLightbox();
});

function akhiriSeret(e) {
  const lb = state.lightbox;
  if (!lb.seret) return;
  lb.seret = null;
  el.lightboxStage.classList.remove("is-dragging");
  if (el.lightboxStage.hasPointerCapture && el.lightboxStage.hasPointerCapture(e.pointerId)) {
    el.lightboxStage.releasePointerCapture(e.pointerId);
  }
}

el.lightboxStage.addEventListener("pointerup", akhiriSeret);
el.lightboxStage.addEventListener("pointercancel", akhiriSeret);

/* --------------------------------------------------------------- eva tabs */
if (el.evalTabs) {
  el.evalTabs.addEventListener("click", (e) => {
    const tombol = e.target.closest(".eval-tab");
    if (!tombol) return;
    const kom = tombol.dataset.eval;
    if (!kom || kom === state.evalKom) return;
    state.evalKom = kom;
    gambarEvaluasi();
  });
}

/* ------------------------------------------------------------------ mulai */

gambarDashboard();
gambarKepalaDeteksi();
tampilkanRute();
periksaServer();
