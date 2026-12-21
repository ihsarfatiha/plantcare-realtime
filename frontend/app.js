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
  todayLabel: document.getElementById("todayLabel"),

  moduleGrid: document.getElementById("moduleGrid"),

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

  formBanding: document.getElementById("formBanding"),
  formPesan: document.getElementById("formPesan"),
  statusBanding: document.getElementById("statusBanding"),
  statusPesan: document.getElementById("statusPesan"),
  bantuanJumlah: document.getElementById("bantuanJumlah"),
  bantuanBersihkan: document.getElementById("bantuanBersihkan"),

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

  toast: document.getElementById("toast"),
  toastText: document.getElementById("toastText"),
  menuBtn: document.getElementById("menuBtn"),
  themeToggle: document.getElementById("themeToggle"),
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
  const sisi = 320;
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
  gambarHalamanRiwayat();
}

/* ----------------------------------------------------------------- router */

function ruteSekarang() {
  const hash = location.hash.replace(/^#\/?/, "");
  if (!hash) return { nama: "dashboard" };
  const bagian = hash.split("/").filter(Boolean);
  if (bagian[0] === "deteksi" && KOMODITAS[bagian[1]]) {
    return { nama: "deteksi", crop: bagian[1] };
  }
  if (["panduan", "batasan", "dashboard", "riwayat", "bantuan"].includes(bagian[0])) {
    return { nama: bagian[0], sub: bagian[1] };
  }
  return { nama: "dashboard" };
}

function tampilkanRute() {
  const rute = ruteSekarang();
  const pindahKomoditas = rute.nama === "deteksi" && rute.crop !== state.crop;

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
    bantuan: "Bantuan",
  };
  document.title = rute.nama === "deteksi"
    ? `Deteksi daun ${KOMODITAS[state.crop].nama} — PlantCare AI`
    : `${judul[rute.nama] || "Dashboard"} — PlantCare AI`;

  if (rute.nama === "deteksi") gambarKepalaDeteksi();
  if (rute.nama === "riwayat") gambarHalamanRiwayat();
  if (window.PlantCareRealtime) window.PlantCareRealtime.sinkronkan(rute.nama, state.crop);

  tutupNav();
  window.scrollTo({ top: 0, behavior: "instant" });
  if (rute.nama === "bantuan" && rute.sub) {
    requestAnimationFrame(() => {
      document.getElementById(rute.sub)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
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
    if (window.PlantCareClientAI) {
      const data = window.PlantCareClientAI.getHealthData();
      setMode("live", data.commodities || {});
    } else {
      setMode("demo");
    }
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
      ? `${jumlah} model terpasang`
      : "Belum ada model terpasang";
    el.engineDot.classList.add("is-live");
    el.engineTitle.textContent = jumlah ? "Engine AI aktif" : "Model belum terpasang";
    el.engineText.textContent = jumlah
      ? `${jumlah} komoditas siap dianalisis (${kunci.join(", ")})`
      : "Model belum tersedia di server";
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

const IKON = { cabai: "ikon-cabai", kentang: "ikon-kentang", terong: "ikon-terong", daun: "ikon-daun" };

function svgIkon(crop) {
  return `<svg class="${IKON[crop] || IKON.daun}" aria-hidden="true"></svg>`;
}

function gambarDashboard() {
  el.todayLabel.textContent = new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date());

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
    : svgIkon(r.crop);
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
  el.historyDetailMedia.classList.toggle("has-thumb", !!r.thumb);
  el.historyDetailMedia.innerHTML = r.thumb
    ? `<img src="${r.thumb}" alt="Foto pemindaian ${aman(r.label)}">`
    : svgIkon(r.crop);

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
  gambarHalamanRiwayat();
  toast("Entri riwayat dihapus.");
}

function hapusSemuaRiwayat() {
  if (!state.riwayat.length) return;
  if (!confirm("Hapus seluruh riwayat pemindaian di peramban ini?")) return;
  state.riwayat = [];
  simpanRiwayat();
  tutupDetailRiwayat();
  gambarHalamanRiwayat();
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

/* ------------------------------------------------------------ kunci gulir */

function perbaruiKunciGulir() {
  document.body.classList.toggle("modal-open", !el.historyModal.hidden);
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

  try {
    const res = await fetch("api/predict", { method: "POST", body: data });
    if (!res.ok) {
      let pesanServer = "Server menolak permintaan.";
      try {
        const j = await res.json();
        if (j.error) pesanServer = j.error;
      } catch { /* pakai pesan bawaan */ }
      throw new Error(pesanServer);
    }
    return await res.json();
  } catch (err) {
    if (window.PlantCareClientAI) {
      return window.PlantCareClientAI.predict(state.file, state.crop);
    }
    throw err;
  }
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
      let fotoKecil = h.original || h.image || "";
      if (!fotoKecil && el.preview && el.preview.src && el.preview.naturalWidth) {
        try {
          const c = document.createElement("canvas");
          const maxS = 320;
          const r = Math.min(1, maxS / Math.max(el.preview.naturalWidth, el.preview.naturalHeight));
          c.width = Math.round(el.preview.naturalWidth * r);
          c.height = Math.round(el.preview.naturalHeight * r);
          c.getContext("2d").drawImage(el.preview, 0, 0, c.width, c.height);
          fotoKecil = c.toDataURL("image/jpeg", 0.75);
        } catch {}
      }

      const res = await fetch("api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jenis: "banding",
          crop: state.crop,
          label_model: h.label,
          kelas_model: h.kelas || "",
          confidence: Math.round(h.confidence * 1000) / 1000,
          model: h.model,
          metode: h.metode || "",
          label_benar: pilihan,
          catatan: el.feedbackNote.value,
          image: fotoKecil,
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
  if (!el.historyModal.hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      tutupDetailRiwayat();
    } else if (e.key === "Tab") {
      jebakFokus(e, el.historyModal);
    }
  }
});

/* ---------------------------------------------------------------- bantuan */

const KUNCI_BANTUAN = "plantcare.bantuan";
const MAKS_BANTUAN = 50;

function bacaBantuan() {
  try {
    const isi = JSON.parse(localStorage.getItem(KUNCI_BANTUAN) || "[]");
    return Array.isArray(isi) ? isi : [];
  } catch (_) {
    return [];
  }
}

function tulisBantuan(daftar) {
  try {
    localStorage.setItem(KUNCI_BANTUAN, JSON.stringify(daftar.slice(0, MAKS_BANTUAN)));
  } catch (_) {}
}

function perbaruiBantuan() {
  const jumlah = bacaBantuan().length;
  if (el.bantuanJumlah) el.bantuanJumlah.textContent = String(jumlah);
  if (el.bantuanBersihkan) el.bantuanBersihkan.disabled = jumlah === 0;
}

function simpanBantuan(jenis, data) {
  const daftar = bacaBantuan();
  daftar.unshift({ jenis, waktu: new Date().toISOString(), ...data });
  tulisBantuan(daftar);
  perbaruiBantuan();
  // TODO(backend): ganti penyimpanan lokal dengan fetch ke endpoint banding/pesan.
}

function statusBantuan(target, teks, salah = false) {
  if (!target) return;
  target.textContent = teks;
  target.classList.toggle("is-error", salah);
  target.classList.remove("is-show");
  void target.offsetWidth;
  target.classList.add("is-show");
}

function pasangHitungan(fieldId, outputId) {
  const field = document.getElementById(fieldId);
  const output = document.getElementById(outputId);
  if (!field || !output) return;
  const maks = field.maxLength > 0 ? field.maxLength : 0;
  const segarkan = () => {
    output.textContent = maks ? `${field.value.length}/${maks}` : String(field.value.length);
  };
  field.addEventListener("input", segarkan);
  segarkan();
}

function pasangFormBantuan(form, jenis, status, pesanSukses) {
  if (!form) return;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;

    const wajibKosong = Array.from(form.querySelectorAll("[required]"))
      .some((field) => !field.value.trim());
    if (wajibKosong) {
      statusBantuan(status, "Lengkapi kolom yang wajib diisi.", true);
      return;
    }

    const data = {};
    new FormData(form).forEach((nilai, kunci) => {
      data[kunci] = String(nilai).trim();
    });

    simpanBantuan(jenis, data);
    fetch("api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jenis,
        commodity: data.komoditas || "",
        predicted_label: data.kelas_model || data.topik || "",
        actual_label: data.kelas_benar || "",
        message: data.alasan || data.pesan || "",
        ...data,
      }),
    }).catch(() => {});
    form.reset();
    form.querySelectorAll("textarea").forEach((field) => {
      field.dispatchEvent(new Event("input"));
    });
    statusBantuan(status, pesanSukses);
  });
}

function pasangBantuan() {
  perbaruiBantuan();
  pasangHitungan("bandingAlasan", "hitungBandingAlasan");
  pasangHitungan("pesanIsi", "hitungPesanIsi");

  pasangFormBantuan(
    el.formBanding,
    "banding",
    el.statusBanding,
    "Banding terkirim. Terima kasih.",
  );
  pasangFormBantuan(
    el.formPesan,
    "pesan",
    el.statusPesan,
    "Pesan terkirim. Terima kasih.",
  );

  if (el.bantuanBersihkan) {
    el.bantuanBersihkan.addEventListener("click", () => {
      if (!bacaBantuan().length) return;
      try {
        localStorage.removeItem(KUNCI_BANTUAN);
      } catch (_) {}
      perbaruiBantuan();
      statusBantuan(el.statusBanding, "Semua catatan bantuan dihapus.");
      if (el.statusPesan) el.statusPesan.textContent = "";
    });
  }
}

/* ------------------------------------------------------------------ tema */

const KUNCI_TEMA = "plantcare.tema";

function temaTersimpan() {
  try {
    const isi = localStorage.getItem(KUNCI_TEMA);
    if (isi === "gelap" || isi === "terang") return isi;
  } catch (_) {}
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "gelap"
    : "terang";
}

function terapkanTema(tema, simpan = true) {
  const gelap = tema === "gelap";
  document.documentElement.dataset.theme = gelap ? "dark" : "light";
  if (simpan) {
    try {
      localStorage.setItem(KUNCI_TEMA, tema);
    } catch (_) {}
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", gelap ? "#0b120e" : "#faf8ff");
  if (!el.themeToggle) return;
  const label = gelap ? "Aktifkan mode terang" : "Aktifkan mode gelap";
  el.themeToggle.setAttribute("aria-label", label);
  el.themeToggle.setAttribute("title", label);
  el.themeToggle.setAttribute("aria-pressed", gelap ? "true" : "false");
}

function pasangTema() {
  terapkanTema(temaTersimpan(), false);
  if (window.matchMedia) {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const ikutiSistem = (e) => {
      let tersimpan = null;
      try {
        tersimpan = localStorage.getItem(KUNCI_TEMA);
      } catch (_) {}
      if (!tersimpan) terapkanTema(e.matches ? "gelap" : "terang", false);
    };
    if (media.addEventListener) media.addEventListener("change", ikutiSistem);
    else if (media.addListener) media.addListener(ikutiSistem);
  }
  if (!el.themeToggle) return;
  el.themeToggle.addEventListener("click", () => {
    const gelap = document.documentElement.dataset.theme === "dark";
    terapkanTema(gelap ? "terang" : "gelap");
  });
}

/* ---------------------------------------------------------------- ripple */

function pasangRipple() {
  document.addEventListener("pointerdown", (e) => {
    const target = e.target instanceof Element
      ? e.target.closest(".btn, .filter-chip")
      : null;
    if (!target || target.disabled || target.getAttribute("aria-disabled") === "true") return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const kotak = target.getBoundingClientRect();
    const ukuran = Math.max(kotak.width, kotak.height) * 1.15;
    const ripple = document.createElement("span");
    ripple.className = "ripple";
    ripple.style.width = `${ukuran}px`;
    ripple.style.height = `${ukuran}px`;
    ripple.style.left = `${e.clientX - kotak.left - ukuran / 2}px`;
    ripple.style.top = `${e.clientY - kotak.top - ukuran / 2}px`;
    target.appendChild(ripple);
    ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
  });
}

/* -------------------------------------------------------- sorotan kursor */

function pasangSorotan() {
  if (typeof window.matchMedia !== "function") return;
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const sasaran = ".stat, .module, .help-card";
  let antre = null;
  let bingkai = 0;

  const gambar = () => {
    bingkai = 0;
    if (!antre) return;
    const kotak = antre.kartu.getBoundingClientRect();
    antre.kartu.style.setProperty("--mx", `${antre.x - kotak.left}px`);
    antre.kartu.style.setProperty("--my", `${antre.y - kotak.top}px`);
  };

  document.addEventListener("pointermove", (e) => {
    const kartu = e.target instanceof Element ? e.target.closest(sasaran) : null;
    if (!kartu) return;
    antre = { kartu, x: e.clientX, y: e.clientY };
    if (!bingkai) bingkai = requestAnimationFrame(gambar);
  }, { passive: true });
}

/* ------------------------------------------------- topbar saat digulir */

function pasangTopbarGulir() {
  const topbar = document.querySelector(".topbar");
  if (!topbar) return;

  let menunggu = false;
  const perbarui = () => {
    menunggu = false;
    topbar.classList.toggle("is-scrolled", window.scrollY > 6);
  };

  window.addEventListener("scroll", () => {
    if (menunggu) return;
    menunggu = true;
    requestAnimationFrame(perbarui);
  }, { passive: true });

  perbarui();
}

/* ------------------------------------------------------------------ mulai */

pasangRipple();
pasangSorotan();
pasangTopbarGulir();
pasangBantuan();
pasangTema();
gambarDashboard();
gambarHalamanRiwayat();
gambarKepalaDeteksi();
tampilkanRute();
periksaServer();
