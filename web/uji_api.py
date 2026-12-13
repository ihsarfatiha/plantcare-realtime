# -*- coding: utf-8 -*-
"""Uji server tanpa model asli: interpreter TFLite dipalsukan.

Yang diuji: registry terpusat, pemilihan model yang dipatok (tidak menebak),
kuantisasi masukan, pembacaan keluaran, kontrak JSON, gerbang ketidakpastian,
rute evaluasi, batas unggah, dan rute antarmuka.
"""
import io
import json
import shutil
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

import app as srv

GAGAL = []


def cek(nama, syarat, tambahan=""):
    print(("OK   " if syarat else "GAGAL") + " : " + nama + (" " + tambahan if tambahan else ""))
    if not syarat:
        GAGAL.append(nama)


# ---------- interpreter palsu ----------

class FakeInterp:
    terakhir = {}

    def __init__(self, model_path):
        FakeInterp.terakhir["path"] = str(model_path)
        self.x = None

    def allocate_tensors(self):
        pass

    def get_input_details(self):
        return [{"index": 0, "dtype": np.uint8, "quantization": (0.5, 128)}]

    def get_output_details(self):
        return [{"index": 1, "dtype": np.uint8, "quantization": (1 / 256, 0)}]

    def set_tensor(self, idx, val):
        self.x = val
        FakeInterp.terakhir["x"] = val

    def invoke(self):
        pass

    def get_tensor(self, idx):
        # 12 + 200 + 44 = 256 -> jumlah probabilitas tepat 1,0 tanpa softmax
        return np.array([[12, 200, 44]], dtype=np.uint8)


srv._interpreter = lambda path: FakeInterp(path)

# ---------- artefacts + registry tiruan ----------

tmp = Path(tempfile.mkdtemp(prefix="uji_artefak_"))
for komoditas, arch, acc in [("cabai", "mobilenetv3large", 0.91),
                             ("cabai", "efficientnetv2b0", 0.88),
                             ("terong", "mobilenetv3large", 0.85)]:
    folder = tmp / f"{komoditas}__{arch}"
    folder.mkdir(parents=True)
    (folder / "model.tflite").write_bytes(b"bukan model asli")
    (folder / "labels.json").write_text(json.dumps(["bercak", "hawar", "sehat"]), "utf-8")
    (folder / "meta.json").write_text(json.dumps({
        "tag": folder.name, "commodity": komoditas, "arch": arch, "img_size": 224,
        "input_range": [0, 255], "color_order": "RGB",
        "classes": ["bercak", "hawar", "sehat"],
        "metrics": {"acc": acc}, "quantization": {"mode": "int8", "size_mb": 3.1},
    }), "utf-8")

# cabai sengaja dipatok ke akurasi LEBIH RENDAH untuk membuktikan registry
# tidak lagi memilih otomatis berdasarkan akurasi tertinggi.
srv._REGISTRY = {
    "version": 99,
    "upload_limit_mb": 8,
    "xai_method": "gradcam++",
    "xai": {"gradcam": "Grad-CAM", "gradcam++": "Grad-CAM++"},
    "uncertainty": {"min_confidence": 0.5, "max_entropy": 0.99, "min_leaf_ratio": 0.15},
    "commodities": {
        "cabai": {"bundle": "cabai__efficientnetv2b0", "arch": "efficientnetv2b0",
                  "acc": 0.88, "xai": "gradcam++", "nama": "Cabai"},
        "terong": {"bundle": "terong__mobilenetv3large", "arch": "mobilenetv3large",
                   "acc": 0.85, "xai": "gradcam", "nama": "Terong"},
    },
    "evaluation": {"cabai": [{"file": "tidak_ada.png", "title": "x", "group": "x"}]},
}
srv.ARTEFAK = tmp
srv._TERBAIK = srv.pindai_model()
srv._BUNDEL.clear()

klien = srv.app.test_client()

# ---------- health ----------

r = klien.get("/api/health")
data = r.get_json()
cek("health 200", r.status_code == 200)
cek("model terpilih 2 komoditas", len(data["models"]) == 2, str(data["models"]))
cek("registry mematok bundel (bukan akurasi tertinggi)",
    data["commodities"]["cabai"]["tag"] == "cabai__efficientnetv2b0")
cek("health tanpa path absolut", "artifact_dir" not in data)
cek("health melaporkan batas unggah", data.get("upload_limit_mb") == 8)
cek("health melaporkan metode XAI tunggal", data.get("xai_method") == "gradcam++")
cek("XAI seragam walau registry per komoditas berbeda",
    data["commodities"]["cabai"]["xai"] == "gradcam++"
    and data["commodities"]["terong"]["xai"] == "gradcam++")

# ---------- prediksi ----------

buf = io.BytesIO()
Image.new("RGB", (640, 480), (60, 120, 40)).save(buf, "JPEG")
buf.seek(0)

r = klien.post("/api/predict",
               data={"file": (buf, "daun_leaf03.jpg"), "commodity": "cabai"},
               content_type="multipart/form-data")
hasil = r.get_json()
cek("predict 200", r.status_code == 200, str(hasil)[:90])
cek("label benar", hasil.get("label") == "hawar", hasil.get("label"))
cek("confidence 0,781", abs(hasil.get("confidence", 0) - 0.78125) < 1e-6,
    str(hasil.get("confidence")))
cek("top3 tiga baris", len(hasil.get("top3", [])) == 3)
cek("top3 terurut", hasil["top3"][0][0] == "hawar" and hasil["top3"][0][1] >= hasil["top3"][1][1])
cek("nama model rapi", hasil.get("model") == "efficientnetv2b0 \u00b7 int8", str(hasil.get("model")))
cek("latensi numerik", isinstance(hasil.get("latency_ms"), (int, float)))
cek("citra asli terpisah dari citra 224", bool(hasil.get("original")) and hasil.get("original").startswith("data:image/jpeg"))
cek("metode XAI dilaporkan", hasil.get("metode") == "gradcam++" and hasil.get("metode_label") == "Grad-CAM++")
cek("kualitas citra dilaporkan", isinstance(hasil.get("kualitas"), dict) and "blur" in hasil["kualitas"])

x = FakeInterp.terakhir.get("x")
cek("masukan uint8", getattr(x, "dtype", None) == np.uint8)
cek("bentuk masukan 1x224x224x3", getattr(x, "shape", None) == (1, 224, 224, 3), str(getattr(x, "shape", None)))

# kuantisasi diuji dengan warna pasti, tanpa kompresi JPEG
pasti = Image.fromarray(np.full((8, 8, 3), (0, 255, 0), dtype=np.uint8))
xp = srv.bundel("cabai")._masukan(pasti)
cek("piksel 0 -> 128", int(xp[0, 0, 0, 0]) == 128, str(int(xp[0, 0, 0, 0])))
cek("piksel 255 -> 255 (terpotong)", int(xp[0, 0, 0, 1]) == 255, str(int(xp[0, 0, 0, 1])))

# ---------- gerbang ketidakpastian ----------

kemungkinan = hasil.get("threshold", {})
cek("ambang ketidakpastian dilaporkan", kemungkinan.get("min_confidence") == 0.5)

# gambar nyaris hitam -> leaf_ratio rendah -> uncertain
gelap = io.BytesIO()
Image.new("RGB", (224, 224), (8, 8, 8)).save(gelap, "JPEG")
gelap.seek(0)
r = klien.post("/api/predict",
               data={"file": (gelap, "gelap.jpg"), "commodity": "cabai"},
               content_type="multipart/form-data")
j = r.get_json()
cek("gambar bukan daun ditandai tidak yakin", j.get("uncertain") is True, str(j.get("uncertain_alasan")))

# ---------- jalur galat ----------

r = klien.post("/api/predict",
               data={"file": (io.BytesIO(b"x"), "a.jpg"), "commodity": "kentang"},
               content_type="multipart/form-data")
cek("komoditas tanpa model -> 400", r.status_code == 400, r.get_json().get("error", "")[:60])

r = klien.post("/api/predict",
               data={"file": (io.BytesIO(b"x"), "a.jpg")},
               content_type="multipart/form-data")
cek("tanpa komoditas -> 400", r.status_code == 400)

buf2 = io.BytesIO(b"bukan gambar")
r = klien.post("/api/predict",
               data={"file": (buf2, "x.jpg"), "commodity": "cabai"},
               content_type="multipart/form-data")
cek("berkas rusak -> 400", r.status_code == 400)

r = klien.post("/api/predict", data={"commodity": "cabai"},
               content_type="multipart/form-data")
cek("tanpa berkas -> 400", r.status_code == 400)

# ---------- evaluasi & antarmuka ----------

r = klien.get("/api/evaluation")
cek("evaluation 200", r.status_code == 200 and isinstance(r.get_json(), dict))
cek("evaluation hanya menyajikan berkas yang ada",
    all(len(v) == 0 for v in r.get_json().values()))

r = klien.get("/")
cek("halaman utama 200", r.status_code == 200 and b"PlantCare AI" in r.data)
r = klien.get("/styles.css")
cek("styles.css 200", r.status_code == 200 and b"--primary-container" in r.data)
r = klien.get("/app.js")
cek("app.js 200", r.status_code == 200 and b"periksaServer" in r.data)
r = klien.get("/app.py")
cek("app.py tidak disajikan", r.status_code == 404)
r = klien.get("/training_assets/../app.py")
cek("path traversal ditolak", r.status_code == 404)

for foto in ("daun_cabai.jpg", "daun_kentang.jpg", "daun_terong.jpg"):
    r = klien.get(f"/assets/{foto}")
    cek(f"foto {foto} 200", r.status_code == 200 and r.mimetype == "image/jpeg")
r = klien.get("/assets/../app.py")
cek("path traversal assets ditolak", r.status_code == 404)
r = klien.get("/assets/source/daun_cabai.jpg")
cek("subfolder assets tidak disajikan", r.status_code == 404)

# ---------- umpan balik ----------

srv.UMPAN_BALIK = tmp / "feedback"
berkas_umpan = tmp / "feedback" / "umpan_balik.jsonl"

r = klien.get("/api/feedback")
cek("rekap umpan balik awal 0", r.status_code == 200 and r.get_json().get("total") == 0)

kirim = {
    "crop": "cabai", "label_model": "Hawar Daun", "kelas_model": "Late_Blight",
    "confidence": 0.7812,
    "model": "efficientnetv2b0 · int8", "metode": "gradcam++",
    "label_benar": "Bercak Bakteri", "catatan": "bercak di tepi daun",
}
r = klien.post("/api/feedback", json=kirim)
d = r.get_json()
cek("umpan balik 200", r.status_code == 200 and d.get("ok") is True, str(d)[:80])
cek("umpan balik nomor & total", d.get("id") == 1 and d.get("total") == 1)
cek("umpan balik tersimpan satu baris",
    berkas_umpan.is_file() and len(berkas_umpan.read_text("utf-8").strip().splitlines()) == 1)

baris = json.loads(berkas_umpan.read_text("utf-8").strip())
cek("umpan balik hanya metadata (tanpa foto)",
    {"komoditas", "label_model", "kelas_model", "label_benar", "waktu"} <= set(baris)
    and not any("foto" in k or "image" in k for k in baris))
cek("umpan balik menyimpan koreksi", baris.get("label_benar") == "Bercak Bakteri")
cek("umpan balik menyimpan kelas mentah", baris.get("kelas_model") == "Late_Blight")

r = klien.post("/api/feedback", json={**kirim, "label_benar": ""})
cek("kelas benar wajib -> 400", r.status_code == 400)
r = klien.post("/api/feedback", json={**kirim, "crop": "jagung"})
cek("komoditas asing -> 400", r.status_code == 400)
r = klien.post("/api/feedback", json={**kirim, "catatan": "x" * 401})
cek("catatan > 400 karakter -> 400", r.status_code == 400)
r = klien.post("/api/feedback", json={**kirim, "label_benar": ["bukan", "teks"]})
cek("label bukan teks -> 400", r.status_code == 400)
r = klien.post("/api/feedback", data="bukan json", content_type="text/plain")
cek("body bukan JSON -> 400", r.status_code == 400)

r = klien.post("/api/feedback", json={**kirim, "catatan": "baris\nbaru\trapi"})
baris = json.loads(berkas_umpan.read_text("utf-8").strip().splitlines()[-1])
cek("catatan dirapikan satu baris", baris.get("catatan") == "baris baru rapi")

r = klien.get("/api/feedback")
cek("rekap naik menjadi 2", r.status_code == 200 and r.get_json().get("total") == 2)

shutil.rmtree(tmp, ignore_errors=True)

print()
print("SEMUA LOLOS" if not GAGAL else f"{len(GAGAL)} GAGAL: {GAGAL}")
raise SystemExit(0 if not GAGAL else 1)
