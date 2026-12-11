/* PlantCare AI — realtime on-device.
   Pratinjau kamera memakai TFLite WASM di perangkat.
   Analisis detail (Grad-CAM / Grad-CAM++) dikirim satu frame ke server Flask. */

const CROPS = {
  cabai: {
    nama: "Cabai",
    model: "cabai__MobileNetV3-Small",
    arch: "MobileNetV3-Small",
    acc: "98,17%",
    xai: "gradcam++",
    note: "Model aktif cabai. Pratinjau dan analisis detail memakai bobot yang sama; laporan cabai membandingkan Grad-CAM dan Grad-CAM++.",
  },
  kentang: {
    nama: "Kentang",
    model: "kentang__EfficientNetV2-B0",
    arch: "EfficientNetV2-B0",
    acc: "98,85%",
    xai: "gradcam",
    note: "Model aktif kentang. Pratinjau dan detail memakai EfficientNetV2-B0 yang sama agar label konsisten; di WASM model ini lebih berat (±6–10 fps pada CPU 2 thread).",
  },
  terong: {
    nama: "Terong",
    model: "terong__MobileNetV3-Large",
    arch: "MobileNetV3-Large",
    acc: "87,34%",
    xai: "gradcam++",
    note: "Model aktif terong, dipilih dari rata-rata 5-fold (87,34% ± 1,53%). Laporan terong memakai Grad-CAM++.",
  },
};

const XAI_LABEL = { gradcam: "Grad-CAM", "gradcam++": "Grad-CAM++" };

/* Ambang kalibrasi & kualitas frame. Nilai ini konservatif: antarmuka lebih
   memilih "belum yakin" daripada menampilkan label berisiko. */
const AMBANG = {
  keyakinan: 0.55,
  margin: 0.12,
  entropi: 0.72,
  daun: 0.12,
  blur: 30,
  lumaMin: 32,
  overMaks: 0.45,
};

/* Kalibrasi suhu: p' = softmax(log(p) / T). T > 1 melembutkan probabilitas
   model yang terlalu percaya diri. Nilai T di sini adalah pilihan konservatif,
   bukan hasil fitting pada set validasi. */
const SUHU_KALIBRASI = 1.35;

/* Thread WASM: 2 thread cukup untuk menaikkan fps tanpa membuat browser
   macet pada build TFLite tertentu. Turunkan ke 1 bila perangkat bermasalah. */
const NUM_THREADS = Math.max(1, Math.min(2, Number(navigator.hardwareConcurrency) || 2));

const LABEL_ID = {
  "Alternaria Leaf Spot": "Bercak Daun Alternaria",
  "Cercospora Leaf Spot": "Bercak Daun Cercospora",
  "Downy mildew": "Bulai (Downy Mildew)",
  "Healthy": "Daun Sehat",
  "Phomopsis Blight": "Hawar Phomopsis",
  "Powdery mildew": "Embun Tepung (Powdery Mildew)",
  "Early_Blight": "Bercak Kering (Early Blight)",
  "Late_Blight": "Hawar Daun (Late Blight)",
  "Anthracnose": "Antraknosa (Patek)",
  "Bacterial_Spot": "Bercak Bakteri",
  "Cercospora_Leaf_Spot": "Bercak Daun Cercospora",
  "Curl_Virus": "Virus Kuning Keriting",
  "Healthy_Leaf": "Daun Sehat",
  "Leaf_Curl_Disease": "Keriting Daun",
};

const el = {
  video: document.getElementById("video"),
  photo: document.getElementById("photo"),
  workCanvas: document.getElementById("workCanvas"),
  stage: document.getElementById("stage"),
  stageEmpty: document.getElementById("stageEmpty"),
  stageLoading: document.getElementById("stageLoading"),

  livePill: document.getElementById("livePill"),
  fpsPill: document.getElementById("fpsPill"),
  liveLabel: document.getElementById("liveLabel"),
  liveMeta: document.getElementById("liveMeta"),
  liveConf: document.getElementById("liveConf"),
  liveConfBar: document.getElementById("liveConfBar"),
  stableText: document.getElementById("stableText"),

  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn"),
  fileInput: document.getElementById("fileInput"),
  detailBtn: document.getElementById("detailBtn"),
  fpsSelect: document.getElementById("fpsSelect"),
  cameraPick: document.getElementById("cameraPick"),
  cameraSelect: document.getElementById("cameraSelect"),
  perfCamera: document.getElementById("perfCamera"),
  stageWarning: document.getElementById("stageWarning"),
  stageWarningText: document.getElementById("stageWarningText"),

  cropTabs: document.getElementById("cropTabs"),
  cropTag: document.getElementById("cropTag"),
  cropNote: document.getElementById("cropNote"),
  classCount: document.getElementById("classCount"),
  probs: document.getElementById("probs"),

  perfModel: document.getElementById("perfModel"),
  perfLatency: document.getElementById("perfLatency"),
  perfFps: document.getElementById("perfFps"),
  perfThreads: document.getElementById("perfThreads"),
  modelStatus: document.getElementById("modelStatus"),
  wasmStatus: document.getElementById("wasmStatus"),
  topFps: document.getElementById("topFps"),
  backendTag: document.getElementById("backendTag"),

  qualityRows: document.getElementById("qualityRows"),
  qualityTag: document.getElementById("qualityTag"),
  historyList: document.getElementById("historyList"),
  historyTag: document.getElementById("historyTag"),
  clearSession: document.getElementById("clearSession"),

  detailDialog: document.getElementById("detailDialog"),
  detailTitle: document.getElementById("detailTitle"),
  detailCam: document.getElementById("detailCam"),
  detailCamCap: document.getElementById("detailCamCap"),
  detailOriginal: document.getElementById("detailOriginal"),
  detailLabel: document.getElementById("detailLabel"),
  detailLatin: document.getElementById("detailLatin"),
  detailConf: document.getElementById("detailConf"),
  detailConfBar: document.getElementById("detailConfBar"),
  detailProbs: document.getElementById("detailProbs"),
  detailMeta: document.getElementById("detailMeta"),
  detailNote: document.getElementById("detailNote"),

  toast: document.getElementById("toast"),
  toastText: document.getElementById("toastText"),
};

const state = {
  crop: "cabai",
  source: null, // "camera" | "image" | null
  cameraOn: false,
  cameraDeviceId: null,
  stream: null,
  darkFrames: 0,
  isDark: false,
  qualityKey: "",
  photoUrl: null,
  model: null,
  modelCrop: null,
  labels: [],
  modelToken: 0,
  busy: false,
  raf: null,
  lastTick: 0,
  buffer: [],
  lastTop: -1,
  stable: 0,
  latencies: [],
  frameStamps: [],
  probNodes: [],
  runToken: 0,
  detailBusy: false,
  toastTimer: 0,
  quality: null,
  badFrames: 0,
  lastRecord: { top: -1, at: 0 },
  riwayat: [],
};

const modelCache = new Map();

/* --------------------------------------------------------------- helpers */

function aman(teks) {
  return String(teks).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function labelId(raw) {
  return LABEL_ID[raw] || raw;
}

function pct(n, desimal = 1) {
  const v = Math.max(0, Math.min(1, Number(n) || 0)) * 100;
  return v.toLocaleString("id-ID", {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  }) + "%";
}

function angka(n, desimal = 1) {
  return (Number(n) || 0).toLocaleString("id-ID", {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  });
}

function toast(teks, galat = false) {
  el.toastText.textContent = teks;
  el.toast.classList.toggle("is-error", galat);
  el.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { el.toast.hidden = true; }, 4200);
}

function setStatus(node, teks, kelas) {
  node.classList.remove("is-live", "is-busy", "is-error");
  if (kelas) node.classList.add(kelas);
  const span = node.querySelector("span") || node.lastElementChild;
  if (span) span.textContent = teks;
}

function setLoading(aktif) {
  el.stageLoading.hidden = !aktif;
}

function setPill(teks, hidup) {
  el.livePill.classList.toggle("is-live", !!hidup);
  el.livePill.lastElementChild.textContent = teks;
}

/* ---------------------------------------------------------------- model */

async function loadModel(crop) {
  const conf = CROPS[crop];
  if (modelCache.has(conf.model)) return modelCache.get(conf.model);

  const res = await fetch(`models/${conf.model}/labels.json`);
  if (!res.ok) throw new Error(`labels.json tidak ditemukan (${res.status})`);
  const labels = await res.json();

  const model = await tflite.loadTFLiteModel(
    `models/${conf.model}/model.tflite`,
    { numThreads: NUM_THREADS }
  );

  const entry = { model, labels };
  modelCache.set(conf.model, entry);
  return entry;
}

async function ensureModel() {
  const crop = state.crop;
  if (state.model && state.modelCrop === crop) return true;

  const token = ++state.modelToken;
  setLoading(true);
  setStatus(el.modelStatus, "Model: memuat…", "is-busy");

  try {
    const entry = await loadModel(crop);
    if (token !== state.modelToken) return false;

    state.model = entry.model;
    state.modelCrop = crop;
    state.labels = entry.labels;
    state.buffer = [];
    state.lastTop = -1;
    state.stable = 0;

    buildProbRows();
    el.classCount.textContent = `${state.labels.length} kelas`;
    el.perfModel.textContent = `${CROPS[crop].arch} · ${CROPS[crop].acc}`;
    if (el.perfThreads) el.perfThreads.textContent = `${NUM_THREADS} thread`;
    setStatus(el.modelStatus, `Model: ${CROPS[crop].arch}`, "is-live");
    setStatus(el.wasmStatus, "WASM siap", "is-live");
    el.backendTag.textContent = `WASM · CPU ${NUM_THREADS}T`;
    return true;
  } catch (err) {
    if (token !== state.modelToken) return false;
    console.error(err);
    setStatus(el.modelStatus, "Model: gagal", "is-error");
    setStatus(el.wasmStatus, "WASM gagal", "is-error");
    toast(`Gagal memuat model: ${err.message || err}`, true);
    return false;
  } finally {
    if (token === state.modelToken) setLoading(false);
  }
}

/* --------------------------------------------------------------- render */

function buildProbRows() {
  el.probs.innerHTML = state.labels.map((raw, i) => `
    <div class="prob-row" data-i="${i}">
      <span class="prob-name" title="${aman(raw)}">${aman(labelId(raw))}</span>
      <span class="prob-val">0,0%</span>
      <div class="prob-track"><i style="width:0%"></i></div>
    </div>
  `).join("");

  state.probNodes = Array.from(el.probs.querySelectorAll(".prob-row")).map((row) => ({
    row,
    val: row.querySelector(".prob-val"),
    bar: row.querySelector(".prob-track i"),
  }));
}

function renderProbRows(probs, topIdx) {
  state.probNodes.forEach((n, i) => {
    const p = probs[i] ?? 0;
    n.val.textContent = pct(p);
    n.bar.style.width = `${(p * 100).toFixed(1)}%`;
    n.row.classList.toggle("is-top", i === topIdx);
  });
}

function updatePerfCard() {
  const conf = CROPS[state.crop];
  el.cropTag.textContent = conf.nama;
  el.cropNote.textContent = conf.note;
  el.perfModel.textContent = `${conf.arch} · ${conf.acc}`;
  if (el.perfThreads) el.perfThreads.textContent = `${NUM_THREADS} thread`;
  if (el.detailBtn) el.detailBtn.textContent = `Analisis detail · ${XAI_LABEL[conf.xai]}`;
  const catatan = document.getElementById("controlsNote");
  if (catatan) {
    catatan.innerHTML = `Pratinjau berjalan di perangkat (±6–30 fps tergantung model dan jumlah thread). `
      + `Tombol <strong>Analisis detail</strong> mengirim satu frame ke server untuk menghitung `
      + `${XAI_LABEL[conf.xai]} pada ${conf.arch}.`;
  }
}

function resetReadout(pesan = "Menunggu kamera", meta = "Mulai kamera untuk membaca daun.") {
  state.buffer = [];
  state.lastTop = -1;
  state.stable = 0;
  state.latencies = [];
  state.frameStamps = [];

  el.liveLabel.textContent = pesan;
  el.liveMeta.textContent = meta;
  el.liveConf.textContent = "—";
  el.liveConfBar.style.width = "0%";
  el.stableText.textContent = "—";
  el.fpsPill.textContent = "— fps";
  el.perfLatency.textContent = "—";
  el.perfFps.textContent = "—";
  el.topFps.lastElementChild.textContent = "0 fps";

  if (state.labels.length) {
    renderProbRows(new Array(state.labels.length).fill(0), -1);
  }
}

/* -------------------------------------------------------------- inferensi */

function drawSquare(source, canvas, size) {
  const sw = source.videoWidth || source.naturalWidth || 0;
  const sh = source.videoHeight || source.naturalHeight || 0;
  if (!sw || !sh) return null;

  const sisi = Math.min(sw, sh);
  const sx = (sw - sisi) / 2;
  const sy = (sh - sisi) / 2;

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, sx, sy, sisi, sisi, 0, 0, size, size);
  return ctx;
}

function hitungKualitas(ctx, size) {
  let data;
  try {
    data = ctx.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }

  const step = 2;
  const w = Math.floor(size / step);
  if (w < 3) return null;

  const abu = new Float32Array(w * w);
  let n = 0;
  let luma = 0;
  let daun = 0;
  let over = 0;
  let under = 0;

  for (let y = 0; y < w; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y * step) * size + x * step) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      abu[y * w + x] = l;
      luma += l;
      n += 1;
      if (l >= 245) over += 1;
      if (l <= 20) under += 1;

      const maks = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = maks ? (maks - min) / maks : 0;
      if (maks > 32 && sat > 0.18) daun += 1;
    }
  }

  luma /= n || 1;

  // Varians Laplacian pada grid sampel: angka kecil berarti tepi lemah/buram.
  const lap = new Float32Array(Math.max(0, (w - 2) * (w - 2)));
  let mean = 0;
  let count = 0;
  for (let y = 1; y < w - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const v = abu[idx - 1] + abu[idx + 1] + abu[idx - w] + abu[idx + w] - 4 * abu[idx];
      lap[count++] = v;
      mean += v;
    }
  }
  mean /= count || 1;

  let ragam = 0;
  for (let i = 0; i < count; i++) {
    const d = lap[i] - mean;
    ragam += d * d;
  }
  ragam /= count || 1;

  return {
    leaf: daun / (n || 1),
    blur: ragam,
    luma,
    over: over / (n || 1),
    under: under / (n || 1),
  };
}

function masalahKualitas(q) {
  const m = [];
  if (!q) return m;
  if (q.luma < AMBANG.lumaMin) m.push("frame terlalu gelap");
  else if (q.over > AMBANG.overMaks) m.push("terlalu banyak area terang");
  if (q.blur < AMBANG.blur) m.push("gambar buram");
  if (q.leaf < AMBANG.daun) m.push("area daun terlalu sedikit");
  return m;
}

function renderKualitas(q) {
  if (!el.qualityRows || !q) return;

  const baris = [
    {
      label: "Area daun",
      ok: q.leaf >= AMBANG.daun,
      nilai: `${Math.round(q.leaf * 100)}%`,
      hint: q.leaf >= AMBANG.daun ? "daun memenuhi bingkai" : "isi bingkai dengan satu daun",
    },
    {
      label: "Ketajaman",
      ok: q.blur >= AMBANG.blur,
      nilai: Math.round(q.blur).toLocaleString("id-ID"),
      hint: q.blur >= AMBANG.blur ? "tepi daun terlihat" : "tahan kamera, hindari gerak",
    },
    {
      label: "Cahaya",
      ok: q.luma >= AMBANG.lumaMin && q.over <= AMBANG.overMaks,
      nilai: Math.round(q.luma).toLocaleString("id-ID"),
      hint: q.luma < AMBANG.lumaMin
        ? "tambah pencahayaan"
        : (q.over > AMBANG.overMaks ? "kurangi pantulan/overexposure" : "cahaya merata"),
    },
  ];

  const key = baris.map((b) => `${b.ok ? 1 : 0}${b.nilai}`).join("|");
  if (key === state.qualityKey) return;
  state.qualityKey = key;

  el.qualityRows.innerHTML = baris.map((b) => `
    <div class="quality-row ${b.ok ? "is-ok" : "is-warn"}">
      <span class="quality-dot" aria-hidden="true"></span>
      <span class="quality-name">${b.label}</span>
      <span class="quality-value">${b.nilai}</span>
      <span class="quality-hint">${b.hint}</span>
    </div>
  `).join("");

  if (el.qualityTag) {
    const gagal = baris.filter((b) => !b.ok).length;
    el.qualityTag.textContent = gagal ? `${gagal} catatan` : "siap";
    el.qualityTag.classList.toggle("is-warn", gagal > 0);
  }
}

function resetKualitas() {
  state.badFrames = 0;
  state.isDark = false;
  state.quality = null;
  state.qualityKey = "";
  el.stageWarning.hidden = true;
  if (el.qualityTag) {
    el.qualityTag.textContent = "—";
    el.qualityTag.classList.remove("is-warn");
  }
  if (el.qualityRows) {
    el.qualityRows.innerHTML = `
      <div class="quality-row"><span class="quality-dot"></span><span class="quality-name">Menunggu frame</span></div>`;
  }
}

function updateKualitas(q) {
  if (!q) return;
  state.quality = q;
  state.isDark = q.luma < AMBANG.lumaMin;
  renderKualitas(q);

  const masalah = masalahKualitas(q);
  if (masalah.length) state.badFrames += 1;
  else state.badFrames = 0;

  const tampil = state.badFrames >= 3;
  el.stageWarning.hidden = !tampil;
  if (tampil) {
    el.stageWarningText.textContent = `Kualitas frame: ${masalah.join(", ")}. `
      + "Dekatkan satu daun, cahaya merata, dan tahan kamera.";
  }
}

function toProbs(values) {
  const sum = values.reduce((a, b) => a + b, 0);
  const rusak = values.some((v) => !Number.isFinite(v) || v < 0)
    || Math.abs(sum - 1) > 0.05;
  if (!rusak) return values;

  const maks = Math.max(...values);
  const eks = values.map((v) => Math.exp(v - maks));
  const total = eks.reduce((a, b) => a + b, 0) || 1;
  return eks.map((v) => v / total);
}

function argmax(arr) {
  let idx = 0;
  for (let i = 1; i < arr.length; i++) if (arr[i] > arr[idx]) idx = i;
  return idx;
}

function averageProbs(buffers) {
  const n = buffers.length;
  const out = new Array(buffers[0].length).fill(0);
  for (const b of buffers) {
    for (let i = 0; i < out.length; i++) out[i] += b[i];
  }
  for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}

/* Kalibrasi suhu pada probabilitas: softmax(log(p)/T). */
function kalibrasi(probs, suhu = SUHU_KALIBRASI) {
  if (!suhu || suhu <= 0) return probs;
  const logit = probs.map((p) => Math.log(Math.max(p, 1e-9)) / suhu);
  const maks = Math.max(...logit);
  const eks = logit.map((v) => Math.exp(v - maks));
  const total = eks.reduce((a, b) => a + b, 0) || 1;
  return eks.map((v) => v / total);
}

function entropiNormal(probs) {
  const n = probs.length;
  if (n < 2) return 0;
  let h = 0;
  for (const p of probs) {
    if (p > 0) h -= p * Math.log(p);
  }
  return h / Math.log(n);
}

function renderRiwayatSesi() {
  if (!el.historyList) return;

  if (el.historyTag) {
    el.historyTag.textContent = state.riwayat.length
      ? `${state.riwayat.length} hasil`
      : "kosong";
  }
  if (el.clearSession) el.clearSession.hidden = state.riwayat.length === 0;

  if (!state.riwayat.length) {
    el.historyList.innerHTML = `
      <li class="history-empty">
        Hasil yang terkunci muncul di sini. Maksimal 8 hasil, hanya selama sesi ini.
      </li>`;
    return;
  }

  el.historyList.innerHTML = state.riwayat.map((r) => {
    const waktu = new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).format(new Date(r.t));
    return `
      <li class="session-item">
        ${r.thumb ? `<span class="session-thumb"><img src="${r.thumb}" alt=""></span>` : ""}
        <div class="session-main">
          <strong>${aman(r.label)}</strong>
          <span>${aman(CROPS[r.crop].nama)} · ${waktu} · ${aman(r.arch)}</span>
        </div>
        <span class="session-conf">${pct(r.conf)}</span>
      </li>`;
  }).join("");
}

function catatRiwayatSesi(topIdx, keyakinan) {
  const now = Date.now();
  const raw = state.labels[topIdx];
  const depan = state.riwayat[0];

  // Hindari duplikat berturut-turut untuk label yang sama dalam 8 detik.
  if (depan && depan.raw === raw && depan.crop === state.crop && now - state.lastRecord.at < 8000) {
    return;
  }
  state.lastRecord = { top: topIdx, at: now };

  let thumb = "";
  try {
    thumb = el.workCanvas.toDataURL("image/jpeg", 0.6);
  } catch { /* canvas tidak terbaca */ }

  state.riwayat.unshift({
    t: now,
    crop: state.crop,
    label: labelId(raw),
    raw,
    conf: keyakinan,
    arch: CROPS[state.crop].arch,
    xai: CROPS[state.crop].xai,
    source: state.source,
    thumb,
  });
  state.riwayat = state.riwayat.slice(0, 8);
  renderRiwayatSesi();
}

async function predictFrom(source) {
  if (!state.model || state.modelCrop !== state.crop) return null;
  const ctx = drawSquare(source, el.workCanvas, 224);
  if (!ctx) return null;
  updateKualitas(hitungKualitas(ctx, 224));

  const token = state.runToken;
  const mulai = performance.now();
  const input = tf.tidy(() =>
    tf.browser.fromPixels(el.workCanvas).toFloat().expandDims(0)
  );

  let keluaran = null;
  try {
    keluaran = state.model.predict(input);
    const mentah = await keluaran.data();
    if (token !== state.runToken) return null;
    return {
      probs: toProbs(Array.from(mentah)),
      dt: performance.now() - mulai,
    };
  } finally {
    input.dispose();
    if (keluaran) keluaran.dispose();
  }
}

async function runInference() {
  const hasil = await predictFrom(el.video);
  if (hasil) updateReadout(hasil.probs, hasil.dt);
}

function updateReadout(probs, dt) {
  state.buffer.push(probs);
  if (state.buffer.length > 6) state.buffer.shift();

  const rata = kalibrasi(averageProbs(state.buffer));
  const topIdx = argmax(rata);

  if (topIdx === state.lastTop) state.stable += 1;
  else { state.lastTop = topIdx; state.stable = 1; }

  renderProbRows(rata, topIdx);

  const keyakinan = rata[topIdx];
  const kedua = rata.length > 1
    ? rata.slice().sort((a, b) => b - a)[1]
    : 0;
  const margin = keyakinan - kedua;
  const entropi = entropiNormal(rata);
  const q = state.quality || {};

  const alasan = [];
  if (Number.isFinite(q.luma) && q.luma < AMBANG.lumaMin) alasan.push("frame gelap");
  else if (Number.isFinite(q.over) && q.over > AMBANG.overMaks) alasan.push("terlalu banyak area terang");
  if (Number.isFinite(q.blur) && q.blur < AMBANG.blur) alasan.push("gambar buram");
  if (Number.isFinite(q.leaf) && q.leaf < AMBANG.daun) alasan.push("area daun sedikit");
  if (keyakinan < AMBANG.keyakinan) alasan.push(`keyakinan < ${Math.round(AMBANG.keyakinan * 100)}%`);
  if (margin < AMBANG.margin) alasan.push("dua kelas teratas berdekatan");
  if (entropi > AMBANG.entropi) alasan.push("probabilitas menyebar");

  const siap = (state.source === "image" || state.stable >= 3) && alasan.length === 0;

  el.liveConf.textContent = pct(keyakinan);
  el.liveConfBar.style.width = `${(keyakinan * 100).toFixed(1)}%`;
  el.liveConf.classList.toggle("is-warn", alasan.length > 0);
  el.liveConfBar.classList.toggle("is-warn", alasan.length > 0);

  if (alasan.length) {
    el.liveLabel.textContent = "Belum yakin";
    el.liveMeta.textContent = `Perlu perbaikan: ${alasan.slice(0, 3).join(", ")}.`;
    el.stableText.textContent = "Tidak dikunci";
  } else if (!siap) {
    el.liveLabel.textContent = "Menstabilkan…";
    el.liveMeta.textContent = `Membaca frame ${Math.min(state.stable, 3)}/3`;
    el.stableText.textContent = state.source === "image"
      ? "Satu frame"
      : `Stabil ${state.stable}/3`;
  } else {
    el.liveLabel.textContent = labelId(state.labels[topIdx]);
    el.liveMeta.textContent = `Kelas model: ${state.labels[topIdx]} · kalibrasi T=${angka(SUHU_KALIBRASI, 2)} · rata-rata ${state.buffer.length} frame`;
    el.stableText.textContent = state.source === "image" ? "Satu frame" : "Terkunci";
    catatRiwayatSesi(topIdx, keyakinan);
  }

  state.latencies.push(dt);
  if (state.latencies.length > 20) state.latencies.shift();
  const rataLat = state.latencies.reduce((a, b) => a + b, 0) / state.latencies.length;
  el.perfLatency.textContent = `${angka(rataLat, 1)} ms`;

  if (state.source === "camera") {
    const now = performance.now();
    state.frameStamps.push(now);
    state.frameStamps = state.frameStamps.filter((t) => now - t <= 1000);
    const fps = state.frameStamps.length;
    el.fpsPill.textContent = `${fps} fps`;
    el.perfFps.textContent = `${fps} fps`;
    el.topFps.lastElementChild.textContent = `${fps} fps`;
  }
}

function tick(ts) {
  state.raf = requestAnimationFrame(tick);
  if (!state.cameraOn || state.busy || document.hidden) return;
  if (!state.model || state.modelCrop !== state.crop) return;

  const target = Number(el.fpsSelect.value) || 15;
  if (ts - state.lastTick < 1000 / target) return;
  state.lastTick = ts;

  state.busy = true;
  runInference()
    .catch((err) => {
      console.error(err);
      toast(`Inferensi gagal: ${err.message || err}`, true);
      stopCamera();
    })
    .finally(() => { state.busy = false; });
}

function startLoop() {
  if (state.raf) return;
  state.lastTick = 0;
  state.raf = requestAnimationFrame(tick);
}

/* --------------------------------------------------------------- kamera */

function galatKamera(err) {
  const nama = err && err.name;
  if (nama === "NotAllowedError" || nama === "SecurityError") {
    return "Izin kamera ditolak. Aktifkan izin kamera di browser, lalu coba lagi.";
  }
  if (nama === "NotFoundError" || nama === "OverconstrainedError") {
    return "Kamera tidak ditemukan. Gunakan unggah gambar sebagai gantinya.";
  }
  if (nama === "NotReadableError" || nama === "AbortError") {
    return "Kamera sedang dipakai aplikasi lain atau tidak dapat dibaca.";
  }
  return "Kamera tidak dapat dimulai. Pastikan halaman dibuka lewat localhost atau HTTPS.";
}

const KAMERA_BURUK = /(infrared|\bir\b|windows hello|\bhello\b|virtual|obs|snap camera|manycam|droidcam|epoccam)/i;

function perbaruiLabelKamera() {
  const track = state.stream && state.stream.getVideoTracks
    ? state.stream.getVideoTracks()[0]
    : null;
  el.perfCamera.textContent = (track && track.label) || "—";
  el.perfCamera.title = (track && track.label) || "";
}

async function daftarKamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    el.cameraPick.hidden = true;
    return [];
  }

  let devices = [];
  try {
    devices = await navigator.mediaDevices.enumerateDevices();
  } catch {
    el.cameraPick.hidden = true;
    return [];
  }

  const kamera = devices.filter((d) => d.kind === "videoinput");
  if (!kamera.length) {
    el.cameraPick.hidden = true;
    return [];
  }

  el.cameraSelect.innerHTML = kamera.map((d, i) => {
    const label = d.label || `Kamera ${i + 1}`;
    return `<option value="${aman(d.deviceId)}">${aman(label)}</option>`;
  }).join("");

  const track = state.stream && state.stream.getVideoTracks
    ? state.stream.getVideoTracks()[0]
    : null;
  const aktif = track && track.getSettings ? track.getSettings().deviceId : "";
  if (aktif) el.cameraSelect.value = aktif;

  const cocok = kamera.find((d) => d.deviceId === aktif);
  const labelAktif = (cocok && cocok.label) || (track && track.label) || "—";
  el.perfCamera.textContent = labelAktif;
  el.perfCamera.title = labelAktif;

  el.cameraPick.hidden = !state.cameraOn || kamera.length <= 1;
  return kamera;
}

async function gantiKamera(deviceId, senyap = false) {
  if (!deviceId) return;

  const trackLama = state.stream && state.stream.getVideoTracks
    ? state.stream.getVideoTracks()[0]
    : null;
  const idLama = trackLama && trackLama.getSettings
    ? trackLama.getSettings().deviceId
    : "";
  if (deviceId === idLama) return;

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      deviceId: { exact: deviceId },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  });

  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
  state.stream = stream;
  state.cameraDeviceId = deviceId;
  state.runToken += 1;
  resetKualitas();

  el.video.srcObject = stream;
  await el.video.play();

  const track = stream.getVideoTracks()[0];
  const facing = track && track.getSettings ? track.getSettings().facingMode : "";
  el.stage.classList.toggle("is-mirrored", facing === "user");
  perbaruiLabelKamera();
  await daftarKamera();

  if (!senyap) resetReadout("Membaca…", "Arahkan daun ke dalam bingkai.");
}

async function pilihKameraBagus() {
  const kamera = await daftarKamera();
  if (!kamera.length) return;

  const track = state.stream && state.stream.getVideoTracks
    ? state.stream.getVideoTracks()[0]
    : null;
  const idAktif = track && track.getSettings ? track.getSettings().deviceId : "";
  const aktif = kamera.find((d) => d.deviceId === idAktif);
  if (!aktif || !KAMERA_BURUK.test(aktif.label || "")) return;

  const lain = kamera.find((d) => d.deviceId && !KAMERA_BURUK.test(d.label || ""));
  if (!lain) return;

  try {
    await gantiKamera(lain.deviceId, true);
    toast(`Beralih dari "${aktif.label || "kamera IR"}" ke "${lain.label || "kamera utama"}" agar gambar tidak hitam.`);
  } catch (err) {
    console.warn("Gagal beralih kamera:", err);
  }
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast("Browser ini tidak mendukung akses kamera. Gunakan unggah gambar.", true);
    return;
  }

  el.startBtn.disabled = true;
  el.startBtn.textContent = "Menyalakan…";

  try {
    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });

    state.stream = stream;
    state.cameraOn = true;
    state.source = "camera";
    state.runToken += 1;

    if (state.photoUrl) {
      URL.revokeObjectURL(state.photoUrl);
      state.photoUrl = null;
    }
    el.photo.hidden = true;
    el.photo.removeAttribute("src");
    el.video.hidden = false;
    resetKualitas();
    el.video.srcObject = stream;
    await el.video.play();

    const track = stream.getVideoTracks()[0];
    state.cameraDeviceId = track && track.getSettings ? track.getSettings().deviceId : null;
    const facing = track && track.getSettings ? track.getSettings().facingMode : "";
    el.stage.classList.toggle("is-mirrored", facing === "user");
    perbaruiLabelKamera();

    el.stageEmpty.hidden = true;
    el.startBtn.hidden = true;
    el.stopBtn.hidden = false;
    setPill("Kamera aktif", true);
    syncDetail();
    resetReadout("Membaca…", "Model sedang dimuat.");

    await pilihKameraBagus();

    const ok = await ensureModel();
    if (!ok) return;

    resetReadout("Membaca…", "Arahkan daun ke dalam bingkai.");
    startLoop();
  } catch (err) {
    console.error(err);
    toast(galatKamera(err), true);
    state.cameraOn = false;
    state.source = null;
    el.stageEmpty.hidden = false;
    el.cameraPick.hidden = true;
    el.perfCamera.textContent = "—";
    setPill("Kamera nonaktif", false);
  } finally {
    el.startBtn.disabled = false;
    el.startBtn.textContent = "Mulai kamera";
    if (!state.cameraOn) {
      el.startBtn.hidden = false;
      el.stopBtn.hidden = true;
    }
    syncDetail();
  }
}

function stopCamera(keepsSource = false) {
  state.cameraOn = false;
  state.runToken += 1;
  resetKualitas();
  el.cameraPick.hidden = true;
  el.perfCamera.textContent = "—";
  el.perfCamera.title = "";
  state.cameraDeviceId = null;
  if (state.raf) {
    cancelAnimationFrame(state.raf);
    state.raf = null;
  }
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  el.video.srcObject = null;
  el.video.hidden = true;
  el.stage.classList.remove("is-mirrored");

  if (!keepsSource) {
    state.source = null;
    el.photo.hidden = true;
    el.stageEmpty.hidden = false;
    setPill("Kamera nonaktif", false);
    resetReadout("Kamera nonaktif", "Mulai kamera atau unggah foto daun.");
  }

  el.startBtn.hidden = false;
  el.stopBtn.hidden = true;
  syncDetail();
}

/* ---------------------------------------------------------------- foto */

async function loadPhoto(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    toast("Berkas harus berupa gambar.", true);
    return;
  }

  stopCamera(true);

  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photoUrl = URL.createObjectURL(file);

  // Tunggu event load/error, bukan decode(): decode() bisa menggantung
  // pada sebagian build peramban dan membuat unggahan tidak pernah selesai.
  el.photo.removeAttribute("src");
  const siap = new Promise((resolve, reject) => {
    const bersih = () => {
      el.photo.removeEventListener("load", onLoad);
      el.photo.removeEventListener("error", onError);
    };
    const onLoad = () => { bersih(); resolve(); };
    const onError = () => { bersih(); reject(new Error("gambar tidak valid")); };
    el.photo.addEventListener("load", onLoad);
    el.photo.addEventListener("error", onError);
  });

  try {
    el.photo.src = state.photoUrl;
    await siap;
  } catch {
    toast("Gambar tidak dapat dibaca.", true);
    if (state.photoUrl) {
      URL.revokeObjectURL(state.photoUrl);
      state.photoUrl = null;
    }
    el.photo.removeAttribute("src");
    stopCamera();
    return;
  }

  state.source = "image";
  el.video.hidden = true;
  el.photo.hidden = false;
  el.stageEmpty.hidden = true;
  setPill("Foto diunggah", false);
  syncDetail();
  resetReadout("Membaca foto…", "Menjalankan model di perangkat.");

  const ok = await ensureModel();
  if (!ok) return;

  try {
    const hasil = await predictFrom(el.photo);
    if (hasil) updateReadout(hasil.probs, hasil.dt);
  } catch (err) {
    console.error(err);
    toast(`Gagal membaca foto: ${err.message || err}`, true);
  }
}

/* ------------------------------------------------------------- detail */

function syncDetail() {
  el.detailBtn.disabled = state.detailBusy || !state.source;
}

function captureBlob() {
  const sumber = state.source === "camera" ? el.video : el.photo;
  if (!sumber) return Promise.resolve(null);

  const sw = sumber.videoWidth || sumber.naturalWidth || 0;
  const sh = sumber.videoHeight || sumber.naturalHeight || 0;
  if (!sw || !sh) return Promise.resolve(null);

  const sisi = Math.min(sw, sh, 960);
  const kanvas = document.createElement("canvas");
  if (!drawSquare(sumber, kanvas, sisi)) return Promise.resolve(null);

  return new Promise((resolve) => kanvas.toBlob(resolve, "image/jpeg", 0.9));
}

function renderDetailProbs(daftar) {
  el.detailProbs.innerHTML = daftar.map(([nama, p], i) => `
    <div class="prob-row ${i === 0 ? "is-top" : ""}">
      <span class="prob-name">${aman(nama)}</span>
      <span class="prob-val">${pct(p)}</span>
      <div class="prob-track"><i style="width:${(Math.max(0, Math.min(1, Number(p) || 0)) * 100).toFixed(1)}%"></i></div>
    </div>
  `).join("");
}

function dataUri(gambar) {
  if (!gambar) return "";
  return gambar.startsWith("data:") ? gambar : `data:image/png;base64,${gambar}`;
}

function showDetail(data, crop = state.crop) {
  const conf = CROPS[crop];
  const metode = XAI_LABEL[data.metode] || XAI_LABEL[conf.xai] || "Grad-CAM";
  el.detailTitle.textContent = `Daun ${conf.nama}`;
  el.detailCam.src = dataUri(data.gradcam);
  el.detailOriginal.src = dataUri(data.original || data.image);
  if (el.detailCamCap) el.detailCamCap.textContent = metode;
  el.detailLabel.textContent = data.label || data.kelas || "—";
  el.detailLatin.textContent = data.latin || "";
  el.detailConf.textContent = pct(data.confidence || 0);
  el.detailConfBar.style.width = `${Math.max(0, Math.min(1, Number(data.confidence) || 0)) * 100}%`;

  const daftar = Array.isArray(data.probs) && data.probs.length
    ? data.probs
    : (Array.isArray(data.top3) ? data.top3 : []);
  renderDetailProbs(daftar);

  el.detailMeta.textContent = [
    data.model || data.arch || "",
    `inferensi ${angka(data.latency_ms, 1)} ms`,
    data.size_mb ? `${angka(data.size_mb, 2)} MB` : "",
    data.tag || "",
  ].filter(Boolean).join(" · ");

  const catatan = [];
  if (data.uncertain && Array.isArray(data.uncertain_alasan) && data.uncertain_alasan.length) {
    catatan.push(`Model ragu: ${data.uncertain_alasan.join("; ")}.`);
  }
  if (data.kualitas && Array.isArray(data.kualitas.catatan) && data.kualitas.catatan.length) {
    catatan.push(data.kualitas.catatan.join(" "));
  }
  if (!catatan.length && data.kualitas) {
    catatan.push(`Kualitas frame: ketajaman ${angka(data.kualitas.blur, 0)}, `
      + `luminance ${angka(data.kualitas.luminance, 0)}, area daun ${pct(data.kualitas.leaf_ratio)}.`);
  }
  el.detailNote.hidden = catatan.length === 0;
  el.detailNote.textContent = catatan.join(" ");

  if (el.detailDialog.open) return;
  if (typeof el.detailDialog.showModal === "function") {
    el.detailDialog.showModal();
  } else {
    el.detailDialog.setAttribute("open", "");
  }
}

async function analyzeDetail() {
  if (state.detailBusy || !state.source) return;

  state.detailBusy = true;
  syncDetail();
  const teksAwal = el.detailBtn.textContent;
  el.detailBtn.textContent = "Menganalisis…";

  try {
    const crop = state.crop;
    const blob = await captureBlob();
    if (!blob) throw new Error("Frame belum siap. Coba lagi sebentar.");

    const data = new FormData();
    data.append("file", blob, "frame.jpg");
    data.append("commodity", crop);

    const res = await fetch("api/predict", { method: "POST", body: data });
    let isi = null;
    try { isi = await res.json(); } catch { /* bukan JSON */ }

    if (!res.ok) {
      throw new Error((isi && isi.error) || `Server menolak permintaan (${res.status}).`);
    }
    if (!isi) throw new Error("Server mengirim respons yang tidak dikenali.");

    showDetail(isi, crop);
  } catch (err) {
    console.error(err);
    toast(
      `${err.message || err} Pastikan server analisis berjalan (python app.py di folder web).`,
      true
    );
  } finally {
    state.detailBusy = false;
    el.detailBtn.textContent = teksAwal;
    syncDetail();
  }
}

/* ---------------------------------------------------------------- event */

function pilihKomoditas(crop) {
  if (!CROPS[crop] || crop === state.crop) return;

  state.crop = crop;
  state.runToken += 1;
  el.cropTabs.querySelectorAll("[data-crop]").forEach((btn) => {
    const aktif = btn.dataset.crop === crop;
    btn.classList.toggle("is-active", aktif);
    btn.setAttribute("aria-selected", String(aktif));
  });

  updatePerfCard();
  el.classCount.textContent = "—";
  state.labels = [];
  state.model = null;
  state.modelCrop = null;
  el.probs.innerHTML = "";
  resetReadout(
    state.source ? "Membaca ulang…" : "Menunggu kamera",
    state.source ? "Memuat model komoditas." : "Mulai kamera untuk membaca daun."
  );

  (async () => {
    const ok = await ensureModel();
    if (!ok) return;
    if (state.source === "image") {
      try {
        const hasil = await predictFrom(el.photo);
        if (hasil) updateReadout(hasil.probs, hasil.dt);
      } catch (err) {
        console.error(err);
        toast(`Gagal membaca foto: ${err.message || err}`, true);
      }
    } else if (state.cameraOn) {
      resetReadout("Membaca…", "Arahkan daun ke dalam bingkai.");
    }
  })();
}

el.cropTabs.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-crop]");
  if (btn) pilihKomoditas(btn.dataset.crop);
});

el.startBtn.addEventListener("click", startCamera);
el.stopBtn.addEventListener("click", () => stopCamera());

el.fileInput.addEventListener("change", (e) => {
  const file = e.target.files && e.target.files[0];
  loadPhoto(file);
  e.target.value = "";
});

el.detailBtn.addEventListener("click", analyzeDetail);

if (el.clearSession) {
  el.clearSession.addEventListener("click", () => {
    state.riwayat = [];
    state.lastRecord = { top: -1, at: 0 };
    renderRiwayatSesi();
    toast("Riwayat sesi dikosongkan.");
  });
}

el.cameraSelect.addEventListener("change", async (e) => {
  const id = e.target.value;
  try {
    await gantiKamera(id);
    toast("Kamera diganti.");
  } catch (err) {
    console.error(err);
    toast(`Gagal mengganti kamera: ${err.message || err}`, true);
    await daftarKamera();
  }
});

el.detailDialog.addEventListener("click", (e) => {
  if (e.target === el.detailDialog) el.detailDialog.close();
});

window.addEventListener("pagehide", () => {
  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
});

/* ----------------------------------------------------------------- init */

(async function init() {
  updatePerfCard();
  el.cropNote.textContent = CROPS[state.crop].note;
  resetReadout();
  resetKualitas();
  renderRiwayatSesi();

  try {
    tflite.setWasmPath("vendor/");
    await tf.setBackend("cpu");
    await tf.ready();
  } catch (err) {
    console.error(err);
    setStatus(el.wasmStatus, "WASM gagal", "is-error");
    toast("Backend WASM tidak dapat disiapkan.", true);
    return;
  }

  await ensureModel();
  resetReadout("Kamera belum aktif", "Mulai kamera atau unggah foto daun.");
})();
