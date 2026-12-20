/* PlantCare AI — deteksi realtime kamera di perangkat (TFLite WASM).
   Modul mandiri agar tidak mengganggu logika analisis gambar di app.js.
   Pratinjau kamera berjalan lokal; tombol analisis detail mengirim satu
   frame ke /api/predict untuk menghitung peta XAI dari model server. */

(() => {
  "use strict";

  const panel = document.getElementById("rtPanel");
  if (!panel) return;

  const XAI_METODE = "gradcam++";
  const XAI_LABEL = { gradcam: "Grad-CAM", "gradcam++": "Grad-CAM++" };

  const CROPS = {
    cabai: {
      nama: "Cabai",
      latin: "Capsicum annuum L.",
      model: "cabai__MobileNetV3-Small",
      arch: "MobileNetV3-Small",
      acc: "98,17%",
    },
    kentang: {
      nama: "Kentang",
      latin: "Solanum tuberosum L.",
      model: "kentang__EfficientNetV2-B0",
      arch: "EfficientNetV2-B0",
      acc: "99,26%",
    },
    terong: {
      nama: "Terong",
      latin: "Solanum melongena L.",
      model: "terong__MobileNetV3-Large",
      arch: "MobileNetV3-Large",
      acc: "87,34%",
    },
  };

  /* Ambang konservatif: lebih baik "Belum yakin" daripada label berisiko. */
  const AMBANG = {
    keyakinan: 0.55,
    margin: 0.12,
    entropi: 0.72,
    daun: 0.12,
    blur: 30,
    lumaMin: 32,
    overMaks: 0.45,
  };

  /* Kalibrasi suhu p' = softmax(log(p) / T); T > 1 melembutkan keyakinan. */
  const SUHU_KALIBRASI = 1.35;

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

  const KAMERA_BURUK = /(infrared|\bir\b|windows hello|\bhello\b|virtual|obs|snap camera|manycam|droidcam|epoccam)/i;
  const DASH = "\u2014";

  /* Multi-thread hanya dipakai bila origin terisolasi (COOP/COEP aktif);
     jika tidak, tetap jalan dengan satu thread tanpa SharedArrayBuffer. */
  const THREADS_MAKS = Math.max(1, Math.min(2, Number(navigator.hardwareConcurrency) || 2));
  const THREADS_AWAL = (window.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined")
    ? THREADS_MAKS
    : 1;

  const $ = (id) => document.getElementById(id);
  const el = {
    panel,
    stage: $("rtStage"),
    video: $("rtVideo"),
    workCanvas: $("rtWorkCanvas"),
    empty: $("rtEmpty"),
    loading: $("rtLoading"),
    loadingText: $("rtLoadingText"),

    livePill: $("rtLivePill"),
    fpsPill: $("rtFpsPill"),
    warning: $("rtWarning"),
    warningText: $("rtWarningText"),
    label: $("rtLabel"),
    meta: $("rtMeta"),
    conf: $("rtConf"),
    confBar: $("rtConfBar"),
    stable: $("rtStable"),
    reticle: panel.querySelector(".rt-reticle"),

    startBtn: $("rtStart"),
    stopBtn: $("rtStop"),
    cameraPick: $("rtCameraPick"),
    cameraSelect: $("rtCameraSelect"),
    detailBtn: $("rtDetail"),
    detailText: $("rtDetailText"),

    wasmChip: $("rtWasmChip"),
    modelChip: $("rtModelChip"),
    classCount: $("rtClassCount"),
    probs: $("rtProbs"),
    qualityTag: $("rtQualityTag"),
    qualityRows: $("rtQualityRows"),

    perfModel: $("rtPerfModel"),
    perfLatency: $("rtPerfLatency"),
    perfFps: $("rtPerfFps"),
    perfThreads: $("rtPerfThreads"),
    perfCamera: $("rtPerfCamera"),
    backendTag: $("rtBackendTag"),
    fpsSelect: $("rtFpsSelect"),

    historyTag: $("rtHistoryTag"),
    historyList: $("rtHistoryList"),
    clearSession: $("rtClearSession"),

    detailDialog: $("rtDetailDialog"),
    detailClose: $("rtDetailClose"),
    detailTitle: $("rtDetailTitle"),
    detailCam: $("rtDetailCam"),
    detailCamCap: $("rtDetailCamCap"),
    detailOriginal: $("rtDetailOriginal"),
    detailLabel: $("rtDetailLabel"),
    detailLatin: $("rtDetailLatin"),
    detailConf: $("rtDetailConf"),
    detailConfBar: $("rtDetailConfBar"),
    detailProbs: $("rtDetailProbs"),
    detailMeta: $("rtDetailMeta"),
    detailNote: $("rtDetailNote"),
  };

  const state = {
    crop: "cabai",
    aktif: false,
    cameraOn: false,
    stream: null,
    source: null,
    cameraDeviceId: null,
    busy: false,
    raf: null,
    lastTick: 0,
    model: null,
    modelCrop: null,
    labels: [],
    modelToken: 0,
    runToken: 0,
    buffer: [],
    lastTop: -1,
    stable: 0,
    latencies: [],
    frameStamps: [],
    probNodes: [],
    quality: null,
    qualityKey: "",
    badFrames: 0,
    lastRecord: { top: -1, at: 0 },
    riwayat: [],
    detailBusy: false,
    wasmSiap: false,
    threads: THREADS_AWAL,
    runtimeSiap: null,
  };

  const modelCache = new Map();

  /* ------------------------------------------------------------- utilitas */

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

  function toast(teks) {
    if (typeof window.toast === "function") window.toast(teks);
    else console.warn(teks);
  }

  function setChip(node, teks, kelas = "") {
    if (!node) return;
    node.textContent = teks;
    node.classList.remove("is-live", "is-busy", "is-error");
    if (kelas) node.classList.add(kelas);
  }

  function setLoading(aktif, teks = "Memuat model realtime\u2026") {
    el.loading.hidden = !aktif;
    if (aktif) el.loadingText.textContent = teks;
  }

  function setPill(teks, hidup) {
    el.livePill.classList.toggle("is-live", !!hidup);
    const span = el.livePill.querySelector("span");
    if (span) span.textContent = teks;
  }

  /* --------------------------------------------------------------- model */

  /* Pustaka TF.js + TFLite WASM dimuat saat kamera pertama kali dinyalakan
     agar halaman utama tetap ringan. */
  function muatSkrip(sumber) {
    // URL absolut: komponen internal TFLite membaca atribut src skrip ini
    // untuk menyusun path WASM; URL relatif akan tersangkut hash rute SPA.
    const src = new URL(sumber, document.baseURI).href;
    return new Promise((resolve, reject) => {
      const ada = document.querySelector(`script[data-rt-vendor="${src}"]`);
      if (ada) {
        if (ada.dataset.siap === "1" || (src.includes("tf.min.js") && typeof tf !== "undefined")
          || (src.includes("tf-tflite") && typeof tflite !== "undefined")) {
          resolve();
          return;
        }
        ada.addEventListener("load", () => resolve(), { once: true });
        ada.addEventListener("error", () => reject(new Error(`Gagal memuat ${sumber}.`)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.dataset.rtVendor = src;
      s.addEventListener("load", () => { s.dataset.siap = "1"; resolve(); }, { once: true });
      s.addEventListener("error", () => {
        s.remove();
        reject(new Error(`Gagal memuat ${sumber}.`));
      }, { once: true });
      document.head.appendChild(s);
    });
  }

  async function muatPustaka() {
    if (typeof tf === "undefined") await muatSkrip("vendor/tf.min.js");
    if (typeof tflite === "undefined") await muatSkrip("vendor/tf-tflite.min.js");
    if (typeof tf === "undefined" || typeof tflite === "undefined") {
      throw new Error("pustaka WASM tidak tersedia");
    }
  }

  function siapkanRuntime() {
    if (state.runtimeSiap) return state.runtimeSiap;
    state.runtimeSiap = (async () => {
      await muatPustaka();
      // Path absolut wajib: loader Emscripten bawaan memakai location.href
      // (termasuk hash rute) bila wasmPath masih relatif.
      tflite.setWasmPath(new URL("vendor/", document.baseURI).href);
      await tf.setBackend("cpu");
      await tf.ready();
      state.wasmSiap = true;
    })().catch((err) => {
      state.runtimeSiap = null;
      state.wasmSiap = false;
      throw err;
    });
    return state.runtimeSiap;
  }

  async function muatModel(crop, threads) {
    const conf = CROPS[crop];
    if (!conf) throw new Error("Komoditas tidak dikenal.");

    await siapkanRuntime();

    const res = await fetch(`models/${conf.model}/labels.json`);
    if (!res.ok) throw new Error(`labels.json tidak ditemukan (${res.status})`);
    const labels = await res.json();
    if (!Array.isArray(labels) || !labels.length) {
      throw new Error("labels.json tidak berisi daftar kelas.");
    }

    const model = await tflite.loadTFLiteModel(
      `models/${conf.model}/model.tflite`,
      { numThreads: threads },
    );

    /* Pemanasan: inferensi pertama setelah model dimuat dapat mengembalikan
       keluaran nol pada runtime TFLite WASM ini. */
    const pemanasan = model.predict(tf.zeros([1, 224, 224, 3], "float32"));
    await pemanasan.data();
    pemanasan.dispose();

    return { model, labels, threads };
  }

  async function loadModel(crop) {
    const conf = CROPS[crop];
    if (!conf) throw new Error("Komoditas tidak dikenal.");
    if (modelCache.has(conf.model)) return modelCache.get(conf.model);

    let entry;
    try {
      entry = await muatModel(crop, THREADS_AWAL);
    } catch (err) {
      if (THREADS_AWAL > 1) {
        console.warn("Model realtime gagal dengan multi-thread, mencoba 1 thread:", err);
        entry = await muatModel(crop, 1);
      } else {
        throw err;
      }
    }

    modelCache.set(conf.model, entry);
    return entry;
  }

  async function ensureModel() {
    const crop = state.crop;
    const conf = CROPS[crop];
    if (state.model && state.modelCrop === crop) return true;

    const token = ++state.modelToken;
    setLoading(true, `Memuat model ${conf.arch} (${conf.acc})\u2026`);
    setChip(el.wasmChip, "Menyiapkan WASM\u2026", "is-busy");
    setChip(el.modelChip, `Model: memuat\u2026`, "is-busy");

    try {
      const entry = await loadModel(crop);
      if (token !== state.modelToken) return false;

      state.model = entry.model;
      state.modelCrop = crop;
      state.labels = entry.labels;
      state.threads = entry.threads || THREADS_AWAL;
      state.buffer = [];
      state.lastTop = -1;
      state.stable = 0;

      buildProbRows();
      el.classCount.textContent = `${state.labels.length} kelas`;
      el.perfModel.textContent = `${conf.arch} \u00b7 ${conf.acc}`;
      el.perfThreads.textContent = `${state.threads} thread`;
      el.backendTag.textContent = `WASM \u00b7 CPU ${state.threads}T`;
      setChip(el.wasmChip, "WASM siap", "is-live");
      setChip(el.modelChip, `Model: ${conf.arch}`, "is-live");
      return true;
    } catch (err) {
      if (token !== state.modelToken) return false;
      console.error(err);
      setChip(el.wasmChip, "WASM gagal", "is-error");
      setChip(el.modelChip, "Model gagal", "is-error");
      toast(`Gagal memuat model realtime: ${err.message || err}`);
      return false;
    } finally {
      if (token === state.modelToken) setLoading(false);
    }
  }

  function updateInfoKomoditas() {
    const conf = CROPS[state.crop] || CROPS.cabai;
    el.perfModel.textContent = `${conf.arch} \u00b7 ${conf.acc}`;
    el.perfThreads.textContent = `${state.threads} thread`;
    el.detailText.textContent = `Analisis detail \u00b7 ${XAI_LABEL[XAI_METODE]}`;
    el.backendTag.textContent = `WASM \u00b7 CPU ${state.threads}T`;

    if (state.model && state.modelCrop === state.crop) {
      setChip(el.modelChip, `Model: ${conf.arch}`, "is-live");
    } else {
      setChip(el.modelChip, `Model: ${conf.arch}`, "");
    }
    setChip(
      el.wasmChip,
      state.wasmSiap ? "WASM siap" : "WASM siap saat mulai",
      state.wasmSiap ? "is-live" : "",
    );
  }

  /* -------------------------------------------------------------- render */

  function buildProbRows() {
    el.probs.innerHTML = state.labels.map((raw, i) => `
      <div class="rt-prob-row" data-i="${i}">
        <span class="rt-prob-name" title="${aman(raw)}">${aman(labelId(raw))}</span>
        <span class="rt-prob-val">0,0%</span>
        <div class="rt-prob-track"><i style="width:0%"></i></div>
      </div>
    `).join("");

    state.probNodes = Array.from(el.probs.querySelectorAll(".rt-prob-row")).map((row) => ({
      row,
      val: row.querySelector(".rt-prob-val"),
      bar: row.querySelector(".rt-prob-track i"),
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

  function tampilkanPlaceholderProbs() {
    state.probNodes = [];
    el.probs.innerHTML = `<p class="rt-placeholder">Mulai kamera untuk melihat peluang tiap kelas.</p>`;
    el.classCount.textContent = DASH;
  }

  function resetReadout(
    pesan = "Menunggu kamera",
    meta = "Mulai kamera untuk membaca daun.",
  ) {
    state.buffer = [];
    state.lastTop = -1;
    state.stable = 0;
    state.latencies = [];
    state.frameStamps = [];

    el.label.textContent = pesan;
    el.meta.textContent = meta;
    el.conf.textContent = DASH;
    el.conf.classList.remove("is-warn");
    el.confBar.style.width = "0%";
    el.confBar.classList.remove("is-warn");
    el.stable.textContent = DASH;
    el.fpsPill.textContent = `${DASH} fps`;
    el.perfLatency.textContent = DASH;
    el.perfFps.textContent = DASH;

    if (state.labels.length) {
      renderProbRows(new Array(state.labels.length).fill(0), -1);
    }
  }

  /* ----------------------------------------------------------- kualitas */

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
    if (!q) return;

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
          : (q.over > AMBANG.overMaks ? "kurangi pantulan atau overexposure" : "cahaya merata"),
      },
    ];

    const key = baris.map((b) => `${b.ok ? 1 : 0}${b.nilai}`).join("|");
    if (key === state.qualityKey) return;
    state.qualityKey = key;

    el.qualityRows.innerHTML = baris.map((b) => `
      <div class="rt-q-row ${b.ok ? "is-ok" : "is-warn"}">
        <span class="rt-q-dot" aria-hidden="true"></span>
        <span class="rt-q-name">${b.label}</span>
        <span class="rt-q-val">${b.nilai}</span>
        <span class="rt-q-hint">${b.hint}</span>
      </div>
    `).join("");

    const gagal = baris.filter((b) => !b.ok).length;
    el.qualityTag.textContent = gagal ? `${gagal} catatan` : "siap";
    el.qualityTag.classList.toggle("is-warn", gagal > 0);
    el.qualityTag.classList.toggle("is-live", gagal === 0);
  }

  function resetKualitas() {
    state.badFrames = 0;
    state.quality = null;
    state.qualityKey = "";
    el.warning.hidden = true;
    el.qualityTag.textContent = DASH;
    el.qualityTag.classList.remove("is-warn", "is-live");
    el.qualityRows.innerHTML = `
      <div class="rt-q-row">
        <span class="rt-q-dot" aria-hidden="true"></span>
        <span class="rt-q-name">Menunggu frame kamera</span>
      </div>`;
  }

  function updateKualitas(q) {
    if (!q) return;
    state.quality = q;
    renderKualitas(q);

    const masalah = masalahKualitas(q);
    if (masalah.length) state.badFrames += 1;
    else state.badFrames = 0;

    const tampil = state.badFrames >= 3;
    el.warning.hidden = !tampil;
    if (tampil) {
      el.warningText.textContent = `Kualitas frame: ${masalah.join(", ")}. `
        + "Dekatkan satu daun, cahaya merata, dan tahan kamera.";
    }
  }

  /* ----------------------------------------------------------- inferensi */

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

    el.historyTag.textContent = state.riwayat.length
      ? `${state.riwayat.length} hasil`
      : "kosong";
    el.clearSession.hidden = state.riwayat.length === 0;

    if (!state.riwayat.length) {
      el.historyList.innerHTML = `
        <li class="rt-session-empty">
          Hasil yang terkunci muncul di sini, maksimal 8 selama sesi.
        </li>`;
      return;
    }

    el.historyList.innerHTML = state.riwayat.map((r) => {
      const waktu = new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      }).format(new Date(r.t));
      const isiThumb = r.thumb
        ? `<img src="${r.thumb}" alt="" >`
        : `<svg aria-hidden="true"><use href="#i-scan"></use></svg>`;
      return `
        <li class="rt-session-item">
          <span class="rt-session-thumb">${isiThumb}</span>
          <span class="rt-session-main">
            <strong>${aman(r.label)}</strong>
            <span>${aman(CROPS[r.crop].nama)} \u00b7 ${waktu} \u00b7 ${aman(r.arch)}</span>
          </span>
          <span class="rt-session-conf">${pct(r.conf)}</span>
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
      xai: XAI_METODE,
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

    const siap = state.stable >= 3 && alasan.length === 0;

    el.conf.textContent = pct(keyakinan);
    el.confBar.style.width = `${(keyakinan * 100).toFixed(1)}%`;
    el.conf.classList.toggle("is-warn", alasan.length > 0);
    el.confBar.classList.toggle("is-warn", alasan.length > 0);

    if (alasan.length) {
      el.label.textContent = "Belum yakin";
      el.meta.textContent = `Perlu perbaikan: ${alasan.slice(0, 3).join(", ")}.`;
      el.stable.textContent = "Tidak dikunci";
    } else if (!siap) {
      el.label.textContent = "Menstabilkan\u2026";
      el.meta.textContent = `Membaca frame ${Math.min(state.stable, 3)}/3`;
      el.stable.textContent = `Stabil ${state.stable}/3`;
    } else {
      el.label.textContent = labelId(state.labels[topIdx]);
      el.meta.textContent = `Kelas model: ${state.labels[topIdx]} \u00b7 kalibrasi T=${angka(SUHU_KALIBRASI, 2)} \u00b7 rata-rata ${state.buffer.length} frame`;
      el.stable.textContent = "Terkunci";
      catatRiwayatSesi(topIdx, keyakinan);
    }

    state.latencies.push(dt);
    if (state.latencies.length > 20) state.latencies.shift();
    const rataLat = state.latencies.reduce((a, b) => a + b, 0) / state.latencies.length;
    el.perfLatency.textContent = `${angka(rataLat, 1)} ms`;

    const now = performance.now();
    state.frameStamps.push(now);
    state.frameStamps = state.frameStamps.filter((t) => now - t <= 1000);
    const fps = state.frameStamps.length;
    el.fpsPill.textContent = `${fps} fps`;
    el.perfFps.textContent = `${fps} fps`;
  }

  function tick(ts) {
    state.raf = requestAnimationFrame(tick);
    if (!state.cameraOn || state.busy || document.hidden) return;
    if (!state.model || state.modelCrop !== state.crop) return;
    if (el.detailDialog.open) return;

    const target = Number(el.fpsSelect.value) || 12;
    if (ts - state.lastTick < 1000 / target) return;
    state.lastTick = ts;

    state.busy = true;
    runInference()
      .catch((err) => {
        console.error(err);
        toast(`Inferensi kamera gagal: ${err.message || err}`);
        stopCamera();
      })
      .finally(() => { state.busy = false; });
  }

  function startLoop() {
    if (state.raf) return;
    state.lastTick = 0;
    state.raf = requestAnimationFrame(tick);
  }

  /* -------------------------------------------------------------- kamera */

  function galatKamera(err) {
    const nama = err && err.name;
    if (nama === "NotAllowedError" || nama === "SecurityError") {
      return "Izin kamera ditolak. Aktifkan izin kamera di browser, lalu coba lagi.";
    }
    if (nama === "NotFoundError" || nama === "OverconstrainedError") {
      return "Kamera tidak ditemukan. Gunakan analisis gambar di atas sebagai gantinya.";
    }
    if (nama === "NotReadableError" || nama === "AbortError") {
      return "Kamera sedang dipakai aplikasi lain atau tidak dapat dibaca.";
    }
    return "Kamera tidak dapat dimulai. Pastikan halaman dibuka lewat localhost atau HTTPS.";
  }

  function perbaruiLabelKamera() {
    const track = state.stream && state.stream.getVideoTracks
      ? state.stream.getVideoTracks()[0]
      : null;
    const label = (track && track.label) || DASH;
    el.perfCamera.textContent = label;
    el.perfCamera.title = label === DASH ? "" : label;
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
    const labelAktif = (cocok && cocok.label) || (track && track.label) || DASH;
    el.perfCamera.textContent = labelAktif;
    el.perfCamera.title = labelAktif === DASH ? "" : labelAktif;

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

    if (!senyap) resetReadout("Membaca\u2026", "Arahkan daun ke dalam bingkai.");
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

  function syncDetail() {
    if (!el.detailBtn) return;
    el.detailBtn.disabled = state.detailBusy || !state.cameraOn || !state.stream;
  }

  async function startCamera() {
    if (!state.aktif) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast("Browser ini tidak mendukung akses kamera. Gunakan analisis gambar di atas.");
      return;
    }

    const tombolTeks = el.startBtn.querySelector("span");
    el.startBtn.disabled = true;
    if (tombolTeks) tombolTeks.textContent = "Menyalakan\u2026";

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

      el.video.hidden = false;
      resetKualitas();
      resetReadout("Membaca\u2026", "Model sedang dimuat.");
      el.video.srcObject = stream;
      await el.video.play();

      const track = stream.getVideoTracks()[0];
      state.cameraDeviceId = track && track.getSettings ? track.getSettings().deviceId : null;
      const facing = track && track.getSettings ? track.getSettings().facingMode : "";
      el.stage.classList.toggle("is-mirrored", facing === "user");
      perbaruiLabelKamera();

      el.empty.hidden = true;
      el.startBtn.hidden = true;
      el.stopBtn.hidden = false;
      setPill("Kamera aktif", true);
      syncDetail();

      await pilihKameraBagus();
      if (!state.cameraOn) return;

      const ok = await ensureModel();
      if (!ok || !state.cameraOn) {
        if (state.cameraOn) stopCamera();
        return;
      }

      resetReadout("Membaca\u2026", "Arahkan daun ke dalam bingkai.");
      startLoop();
    } catch (err) {
      console.error(err);
      toast(galatKamera(err));
      stopCamera();
    } finally {
      el.startBtn.disabled = false;
      if (tombolTeks) tombolTeks.textContent = "Mulai kamera";
      if (!state.cameraOn) {
        el.startBtn.hidden = false;
        el.stopBtn.hidden = true;
      }
      syncDetail();
    }
  }

  function stopCamera() {
    state.cameraOn = false;
    state.runToken += 1;
    state.source = null;
    resetKualitas();
    el.cameraPick.hidden = true;
    el.perfCamera.textContent = DASH;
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
    if (el.video) {
      try { el.video.pause(); } catch { /* abaikan */ }
      el.video.srcObject = null;
      el.video.hidden = true;
    }
    el.stage.classList.remove("is-mirrored");
    setLoading(false);

    el.empty.hidden = false;
    el.startBtn.hidden = false;
    el.stopBtn.hidden = true;
    el.startBtn.disabled = false;
    const tombolTeks = el.startBtn.querySelector("span");
    if (tombolTeks) tombolTeks.textContent = "Mulai kamera";
    setPill("Kamera nonaktif", false);
    resetReadout("Kamera nonaktif", "Mulai kamera atau gunakan analisis gambar di atas.");
    syncDetail();
  }

  /* --------------------------------------------------------------- detail */

  function captureBlob() {
    if (!state.cameraOn || !el.video) return Promise.resolve(null);
    const sw = el.video.videoWidth || 0;
    const sh = el.video.videoHeight || 0;
    if (!sw || !sh) return Promise.resolve(null);

    const sisi = Math.min(sw, sh, 960);
    const kanvas = document.createElement("canvas");
    if (!drawSquare(el.video, kanvas, sisi)) return Promise.resolve(null);

    return new Promise((resolve) => kanvas.toBlob(resolve, "image/jpeg", 0.9));
  }

  function renderDetailProbs(daftar) {
    el.detailProbs.innerHTML = daftar.map(([nama, p], i) => `
      <div class="rt-prob-row ${i === 0 ? "is-top" : ""}">
        <span class="rt-prob-name">${aman(nama)}</span>
        <span class="rt-prob-val">${pct(p)}</span>
        <div class="rt-prob-track"><i style="width:${(Math.max(0, Math.min(1, Number(p) || 0)) * 100).toFixed(1)}%"></i></div>
      </div>
    `).join("");
  }

  function dataUri(gambar) {
    if (!gambar) return "";
    return gambar.startsWith("data:") ? gambar : `data:image/png;base64,${gambar}`;
  }

  function tutupDetail() {
    if (!el.detailDialog) return;
    if (el.detailDialog.open && typeof el.detailDialog.close === "function") {
      el.detailDialog.close();
    } else {
      el.detailDialog.removeAttribute("open");
    }
    document.body.classList.remove("rt-dialog-open");
  }

  function showDetail(data, crop = state.crop) {
    const conf = CROPS[crop] || CROPS.cabai;
    const metode = XAI_LABEL[data.metode] || XAI_LABEL[XAI_METODE] || "Grad-CAM++";

    el.detailTitle.textContent = `Daun ${conf.nama}`;
    el.detailCam.src = dataUri(data.gradcam);
    el.detailOriginal.src = dataUri(data.original || data.image);
    if (el.detailCamCap) el.detailCamCap.textContent = metode;

    el.detailLabel.textContent = data.label || data.kelas || DASH;
    el.detailLatin.textContent = data.latin || conf.latin || "";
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
    ].filter(Boolean).join(" \u00b7 ");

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

    document.body.classList.add("rt-dialog-open");
    if (el.detailDialog.open) return;
    if (typeof el.detailDialog.showModal === "function") {
      el.detailDialog.showModal();
    } else {
      el.detailDialog.setAttribute("open", "");
    }
  }

  async function analyzeDetail() {
    if (state.detailBusy || !state.cameraOn) return;

    state.detailBusy = true;
    syncDetail();
    const teksAwal = el.detailText.textContent;
    el.detailText.textContent = "Menganalisis\u2026";
    const crop = state.crop;

    try {
      const blob = await captureBlob();
      if (!blob) throw new Error("Frame belum siap. Coba lagi sebentar.");

      const data = new FormData();
      data.append("file", blob, "frame.jpg");
      data.append("commodity", crop);

      let isi = null;
      try {
        const res = await fetch("api/predict", { method: "POST", body: data });
        try { isi = await res.json(); } catch { /* bukan JSON */ }
        if (!res.ok || !isi) {
          throw new Error((isi && isi.error) || `Server menolak permintaan (${res.status}).`);
        }
      } catch (serverErr) {
        if (window.PlantCareClientAI) {
          isi = await window.PlantCareClientAI.predict(blob, crop);
        } else {
          throw serverErr;
        }
      }
      if (!state.aktif) return;

      showDetail(isi, crop);
    } catch (err) {
      console.error(err);
      toast(`${err.message || err} Pastikan server analisis berjalan.`);
    } finally {
      state.detailBusy = false;
      el.detailText.textContent = teksAwal;
      syncDetail();
    }
  }

  /* ------------------------------------------------------------- router */

  function sinkronkan(nama, crop) {
    const aktif = nama === "deteksi" && !!CROPS[crop];

    if (!aktif) {
      state.aktif = false;
      if (state.cameraOn || state.stream) stopCamera();
      tutupDetail();
      return;
    }

    state.aktif = true;
    const ganti = crop !== state.crop;

    if (ganti) {
      if (state.cameraOn || state.stream) stopCamera();
      state.crop = crop;
      state.model = null;
      state.modelCrop = null;
      state.labels = [];
      state.modelToken += 1;
      state.runToken += 1;
      state.qualityKey = "";
      state.threshold = null;
      tampilkanPlaceholderProbs();
      resetKualitas();
      resetReadout("Menunggu kamera", "Mulai kamera untuk membaca daun.");
      updateInfoKomoditas();
    } else {
      updateInfoKomoditas();
    }

    if (!state.cameraOn) syncDetail();
  }

  /* ----------------------------------------------------------------- event */

  el.startBtn.addEventListener("click", startCamera);
  el.stopBtn.addEventListener("click", () => stopCamera());
  el.detailBtn.addEventListener("click", analyzeDetail);

  el.cameraSelect.addEventListener("change", async (e) => {
    const id = e.target.value;
    try {
      await gantiKamera(id);
      toast("Kamera diganti.");
    } catch (err) {
      console.error(err);
      toast(`Gagal mengganti kamera: ${err.message || err}`);
      await daftarKamera();
    }
  });

  el.fpsSelect.addEventListener("change", () => {
    state.lastTick = 0;
  });

  el.clearSession.addEventListener("click", () => {
    state.riwayat = [];
    state.lastRecord = { top: -1, at: 0 };
    renderRiwayatSesi();
    toast("Riwayat sesi dikosongkan.");
  });

  el.detailClose.addEventListener("click", tutupDetail);
  el.detailDialog.addEventListener("close", () => {
    document.body.classList.remove("rt-dialog-open");
  });
  el.detailDialog.addEventListener("click", (e) => {
    if (e.target !== el.detailDialog) return;
    const kotak = el.detailDialog.getBoundingClientRect();
    const luar = e.clientX < kotak.left || e.clientX > kotak.right
      || e.clientY < kotak.top || e.clientY > kotak.bottom;
    if (luar) tutupDetail();
  });

  window.addEventListener("pagehide", () => {
    if (state.cameraOn || state.stream) stopCamera();
  });

  /* ------------------------------------------------------------------ init */

  updateInfoKomoditas();
  resetReadout();
  resetKualitas();
  renderRiwayatSesi();
  syncDetail();

  window.PlantCareRealtime = {
    sinkronkan,
    hentikan: () => stopCamera(),
  };
})();
