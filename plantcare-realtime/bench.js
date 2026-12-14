/* Benchmark TFLite WASM untuk semua bundel pratinjau.
   Dipisah dari bench.html agar tetap patuh pada CSP `script-src 'self'`
   (tanpa 'unsafe-inline'). Semua model diuji dengan 1 thread supaya
   perbandingan antararsitektur setara. */
const MODELS = {
  'Cabai · MobileNetV3-Small': 'models/cabai__MobileNetV3-Small/model.tflite',
  'Kentang · MobileNetV3-Small': 'models/kentang__MobileNetV3-Small/model.tflite',
  'Kentang · EfficientNetV2-B0': 'models/kentang__EfficientNetV2-B0/model.tflite',
  'Terong · MobileNetV3-Large': 'models/terong__MobileNetV3-Large/model.tflite',
};
const out = document.getElementById('out');
const log = (s) => { out.textContent += s + '\n'; };

(async () => {
  tflite.setWasmPath('vendor/');
  await tf.setBackend('cpu');
  await tf.ready();
  out.textContent = '';

  const canvas = document.createElement('canvas');
  canvas.width = 224; canvas.height = 224;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 224, 224);
  g.addColorStop(0, '#1f5c2e');
  g.addColorStop(0.5, '#6fae4b');
  g.addColorStop(1, '#c9d86a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 224, 224);

  for (const [name, url] of Object.entries(MODELS)) {
    try {
      const t0 = performance.now();
      const model = await tflite.loadTFLiteModel(url, { numThreads: 1 });
      const loadMs = performance.now() - t0;

      const input = tf.browser.fromPixels(canvas).toFloat().expandDims(0);
      for (let i = 0; i < 3; i++) model.predict(input).dispose();

      const times = [];
      for (let i = 0; i < 15; i++) {
        const a = performance.now();
        const y = model.predict(input);
        await y.data();
        times.push(performance.now() - a);
        y.dispose();
      }
      input.dispose();

      times.sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const med = times[Math.floor(times.length / 2)];

      log(`=== ${name} ===`);
      log(`  muat model : ${loadMs.toFixed(0)} ms`);
      log(`  input      : ${JSON.stringify(model.inputs[0].shape)}`);
      log(`  inferensi  : rata-rata ${avg.toFixed(1)} ms · median ${med.toFixed(1)} ms`);
      log(`  perkiraan  : ${(1000 / avg).toFixed(1)} fps\n`);
    } catch (e) {
      log(`ERROR ${name}: ${e && (e.stack || e.message || e)}\n`);
    }
  }
  log('SELESAI');
})().catch((e) => { out.textContent = 'GAGAL ' + (e && (e.stack || e)); });
