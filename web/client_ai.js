/* PlantCare AI — Inferensi TFLite langsung di browser (tanpa server Python/ngrok).
   Menggunakan TensorFlow.js + TFLite WASM yang sudah tersedia di folder vendor/. */

(() => {
  "use strict";

  const MODEL_CONFIG = {
    cabai: {
      nama: "Cabai",
      model: "cabai__MobileNetV3-Small",
      arch: "MobileNetV3-Small",
      acc: 0.9817,
    },
    kentang: {
      nama: "Kentang",
      model: "kentang__EfficientNetV2-B0",
      arch: "EfficientNetV2-B0",
      acc: 0.9926,
    },
    terong: {
      nama: "Terong",
      model: "terong__MobileNetV3-Large",
      arch: "MobileNetV3-Large",
      acc: 0.8734,
    },
  };

  const cache = new Map();
  let runtimePromise = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === "1") return resolve();
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error(`Gagal memuat ${src}`)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => {
        s.dataset.loaded = "1";
        resolve();
      };
      s.onerror = () => reject(new Error(`Gagal memuat ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensureRuntime() {
    if (runtimePromise) return runtimePromise;
    runtimePromise = (async () => {
      if (typeof tf === "undefined") await loadScript("vendor/tf.min.js");
      if (typeof tflite === "undefined") await loadScript("vendor/tf-tflite.min.js");
      if (typeof tf === "undefined" || typeof tflite === "undefined") {
        throw new Error("Pustaka TFLite WASM tidak tersedia.");
      }
      tflite.setWasmPath(new URL("vendor/", document.baseURI).href);
      await tf.setBackend("cpu");
      await tf.ready();
    })().catch((err) => {
      runtimePromise = null;
      throw err;
    });
    return runtimePromise;
  }

  async function loadModel(crop) {
    const conf = MODEL_CONFIG[crop];
    if (!conf) throw new Error(`Komoditas "${crop}" tidak dikenal.`);
    if (cache.has(crop)) return cache.get(crop);

    await ensureRuntime();

    const labelsRes = await fetch(`models/${conf.model}/labels.json`);
    if (!labelsRes.ok) {
      throw new Error(`labels.json untuk ${crop} tidak ditemukan (${labelsRes.status})`);
    }
    const labels = await labelsRes.json();
    if (!Array.isArray(labels) || labels.length === 0) {
      throw new Error(`labels.json untuk ${crop} kosong.`);
    }

    const model = await tflite.loadTFLiteModel(`models/${conf.model}/model.tflite`, {
      numThreads: 1,
    });

    // Warmup: inferensi pertama pada TFLite WASM terkadang menghasilkan nol
    const warmup = model.predict(tf.zeros([1, 224, 224, 3], "float32"));
    await warmup.data();
    warmup.dispose();

    const entry = { model, labels, conf };
    cache.set(crop, entry);
    return entry;
  }

  function fileToImage(fileOrBlob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fileOrBlob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Gagal membaca file gambar."));
      };
      img.src = url;
    });
  }

  function normalizeProbs(raw) {
    const arr = Array.from(raw, (v) => (Number.isFinite(v) ? v : 0));
    const sum = arr.reduce((a, b) => a + b, 0);
    const allNonNeg = arr.every((v) => v >= 0);
    if (allNonNeg && sum > 0.98 && sum < 1.02) {
      return arr.map((v) => v / sum);
    }
    const maxV = Math.max(...arr);
    const exps = arr.map((v) => Math.exp(v - maxV));
    const expSum = exps.reduce((a, b) => a + b, 0) || 1;
    return exps.map((v) => v / expSum);
  }

  async function predict(fileOrBlob, crop) {
    const t0 = performance.now();
    const { model, labels, conf } = await loadModel(crop);
    const img = await fileToImage(fileOrBlob);

    const canvas = document.createElement("canvas");
    canvas.width = 224;
    canvas.height = 224;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, 224, 224);

    const outTensor = tf.tidy(() => {
      const input = tf.browser.fromPixels(canvas).toFloat().expandDims(0);
      return model.predict(input);
    });

    const raw = await outTensor.data();
    outTensor.dispose();

    const probsArr = normalizeProbs(raw);
    const pairs = labels
      .map((label, idx) => [label, probsArr[idx] ?? 0])
      .sort((a, b) => b[1] - a[1]);

    const latencyMs = Math.round(performance.now() - t0);

    return {
      label: pairs[0][0],
      confidence: pairs[0][1],
      top3: pairs.slice(0, 3),
      probs: pairs,
      model: conf.model,
      arch: conf.arch,
      latency_ms: latencyMs,
    };
  }

  function getHealthData() {
    const commodities = {};
    for (const [k, v] of Object.entries(MODEL_CONFIG)) {
      commodities[k] = {
        model: v.model,
        arch: v.arch,
        acc: v.acc,
      };
    }
    return {
      status: "ok",
      mode: "browser-tflite",
      models: Object.keys(MODEL_CONFIG),
      commodities,
    };
  }

  window.PlantCareClientAI = {
    predict,
    loadModel,
    getHealthData,
  };
})();
