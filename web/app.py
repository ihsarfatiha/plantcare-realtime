# -*- coding: utf-8 -*-
"""Server klasifikasi penyakit daun cabai, kentang, dan terong (Flask + TFLite + Grad-CAM++).

Menjalankan antarmuka dan API dari satu proses:

    python app.py            -> http://127.0.0.1:8000

Model dibaca dari folder `artifacts/`:

    artifacts/<komoditas>__<arsitektur>/
        model.tflite
        labels.json
        meta.json
"""

from __future__ import annotations

import base64
import io
import json
import os
import threading
import time
from pathlib import Path

import cv2
import numpy as np
from flask import Flask, jsonify, request, send_from_directory
from PIL import Image, ImageOps

BASE = Path(__file__).resolve().parent
ARTEFAK = (
    (BASE.parent / "artifacts").resolve()
    if (BASE.parent / "artifacts").is_dir()
    else (BASE / "artifacts").resolve()
)

LABEL_ID = {
    # Terong (6 kelas)
    "Alternaria Leaf Spot": "Bercak Daun Alternaria",
    "Cercospora Leaf Spot": "Bercak Daun Cercospora",
    "Downy mildew": "Bulai (Downy Mildew)",
    "Healthy": "Daun Sehat",
    "Phomopsis Blight": "Hawar Phomopsis",
    "Powdery mildew": "Embun Tepung (Powdery Mildew)",
    # Kentang (3 kelas)
    "Early_Blight": "Bercak Kering (Early Blight)",
    "Late_Blight": "Hawar Daun (Late Blight)",
    # Cabai (6 kelas)
    "Anthracnose": "Antraknosa (Patek)",
    "Bacterial_Spot": "Bercak Bakteri",
    "Cercospora_Leaf_Spot": "Bercak Daun Cercospora",
    "Curl_Virus": "Virus Kuning Keriting",
    "Healthy_Leaf": "Daun Sehat",
    "Leaf_Curl_Disease": "Keriting Daun",
}

LATIN = {
    # Terong
    ("terong", "Alternaria Leaf Spot"): "Alternaria solani",
    ("terong", "Cercospora Leaf Spot"): "Cercospora melongenae",
    ("terong", "Downy mildew"): "Peronospora tabacina",
    ("terong", "Healthy"): "Solanum melongena",
    ("terong", "Phomopsis Blight"): "Phomopsis vexans",
    ("terong", "Powdery mildew"): "Erysiphe cichoracearum",
    # Kentang
    ("kentang", "Early_Blight"): "Alternaria solani",
    ("kentang", "Healthy"): "Solanum tuberosum",
    ("kentang", "Late_Blight"): "Phytophthora infestans",
    # Cabai
    ("cabai", "Anthracnose"): "Colletotrichum spp.",
    ("cabai", "Bacterial_Spot"): "Xanthomonas campestris pv. vesicatoria",
    ("cabai", "Cercospora_Leaf_Spot"): "Cercospora capsici",
    ("cabai", "Curl_Virus"): "Begomovirus (PepYLCV)",
    ("cabai", "Healthy_Leaf"): "Capsicum annuum",
    ("cabai", "Leaf_Curl_Disease"): "Kompleks Virus / Thrips-Mite",
}

LATIN_FALLBACK = {
    "Alternaria Leaf Spot": "Alternaria solani",
    "Cercospora Leaf Spot": "Cercospora melongenae",
    "Downy mildew": "Peronospora tabacina",
    "Phomopsis Blight": "Phomopsis vexans",
    "Powdery mildew": "Erysiphe cichoracearum",
    "Early_Blight": "Alternaria solani",
    "Late_Blight": "Phytophthora infestans",
    "Anthracnose": "Colletotrichum spp.",
    "Bacterial_Spot": "Xanthomonas campestris pv. vesicatoria",
    "Cercospora_Leaf_Spot": "Cercospora capsici",
    "Curl_Virus": "Begomovirus (PepYLCV)",
    "Healthy_Leaf": "Capsicum annuum",
    "Leaf_Curl_Disease": "Kompleks Virus / Thrips-Mite",
    "Healthy": "Solanum spp.",
}

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 8 * 1024 * 1024  # 8 MB
app.json.ensure_ascii = False


# --------------------------------------------------------------------------
# pemuat model & Grad-CAM++
# --------------------------------------------------------------------------

def _interpreter(path: Path):
    """Paket TFLite dengan dukungan pembacaan tensor menengah untuk Grad-CAM++."""
    try:
        import tensorflow as tf

        return tf.lite.Interpreter(
            model_path=str(path),
            experimental_preserve_all_tensors=True,
        )
    except ImportError:
        pass
    try:
        from ai_edge_litert.interpreter import Interpreter

        return Interpreter(model_path=str(path))
    except ImportError:
        pass
    from tflite_runtime.interpreter import Interpreter

    return Interpreter(model_path=str(path))


def _interpreter_siap(path: Path):
    """Buat interpreter dan alokasikan tensor, dengan cadangan tanpa XNNPACK."""
    model = _interpreter(path)
    try:
        model.allocate_tensors()
        return model
    except (RuntimeError, ValueError) as exc:
        if "XNNPACK" not in str(exc):
            raise
        import tensorflow as tf

        model = tf.lite.Interpreter(
            model_path=str(path),
            experimental_op_resolver_type=(
                tf.lite.experimental.OpResolverType.BUILTIN_WITHOUT_DEFAULT_DELEGATES
            ),
            experimental_preserve_all_tensors=True,
        )
        model.allocate_tensors()
        return model


def b64_png(rgb: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    if not ok:
        raise RuntimeError("gagal mengodekan citra")
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


class Bundle:
    """Satu berkas model TFLite beserta label, metadata, dan ekstraktor Grad-CAM++."""

    def __init__(self, folder: Path):
        self.folder = folder
        self.tag = folder.name
        self.meta = json.loads((folder / "meta.json").read_text("utf-8"))
        self.labels = json.loads((folder / "labels.json").read_text("utf-8"))
        self.ukuran_mb = round((folder / "model.tflite").stat().st_size / 1048576, 2)
        self.komoditas = self.meta.get("commodity") or self.tag.split("__")[0]

        model = _interpreter_siap(folder / "model.tflite")
        self.interp = model
        self.inp = model.get_input_details()[0]
        self.out = model.get_output_details()[0]
        self.kunci = threading.Lock()

        kuant = self.meta.get("quantization") or {}
        self.mode = kuant.get("mode", "float32")
        self.arch = self.meta.get("arch") or self.tag.split("__")[-1]

        self._conv_idx, self._w_idx = self._cari_layer_cam()

    def _cari_layer_cam(self) -> tuple[int | None, int | None]:
        get_details = getattr(self.interp, "get_tensor_details", None)
        if not callable(get_details):
            return None, None
        try:
            details = get_details()
        except Exception:
            return None, None

        n_kelas = len(self.labels)
        conv_idx = None
        conv_ch = None
        for d in details:
            sh = tuple(int(x) for x in d.get("shape", ()))
            if len(sh) == 4 and sh[0] == 1 and sh[1] in (7, 14) and sh[2] in (7, 14) and sh[3] >= 96:
                conv_idx = int(d["index"])
                conv_ch = sh[3]

        w_idx = None
        if conv_ch is not None:
            for d in details:
                sh = tuple(int(x) for x in d.get("shape", ()))
                if len(sh) == 2 and sh[0] == n_kelas and sh[1] == conv_ch:
                    w_idx = int(d["index"])
                    break
        return conv_idx, w_idx

    @property
    def nama_tampil(self) -> str:
        return f"{self.arch} · {self.mode}"

    def _masukan(self, img: Image.Image) -> np.ndarray:
        sisi = int(self.meta.get("img_size", 224) or 224)
        x = np.asarray(img.convert("RGB").resize((sisi, sisi), Image.BILINEAR), dtype=np.float32)

        dt = self.inp["dtype"]
        skala, nol = self.inp["quantization"]
        if dt == np.uint8:
            x = np.clip(np.round(x / (skala or 1.0) + nol), 0, 255).astype(np.uint8)
        elif dt == np.int8:
            x = np.clip(np.round(x / (skala or 1.0) + nol), -128, 127).astype(np.int8)
        else:
            x = x.astype(np.float32)
        return x[None]

    def _hitung_gradcam_pp(self, probs: np.ndarray, class_idx: int, sisi: int) -> np.ndarray:
        """Hitung peta panas Grad-CAM++ dari aktivasi konvolusi terakhir dan bobot klasifikasi."""
        if self._conv_idx is not None and self._w_idx is not None:
            try:
                conv_maps = self.interp.get_tensor(self._conv_idx)[0].astype(np.float32)
                W = self.interp.get_tensor(self._w_idx).astype(np.float32)
                S = float(conv_maps.shape[0] * conv_maps.shape[1])
                y = probs[:, None]
                Ew = np.sum(y * W, axis=0)
                dw = W[class_idx] - Ew
                Ew2 = np.sum(y * (W ** 2), axis=0)
                VarW = Ew2 - (Ew ** 2)
                Ew3 = np.sum(y * ((W - Ew) ** 3), axis=0)

                yc = float(max(probs[class_idx], 1e-6))
                g1_k = (yc / S) * dw
                g2_k = (yc / (S ** 2)) * (dw ** 2 - VarW)
                g3_k = (yc / (S ** 3)) * (dw ** 3 - 3.0 * dw * VarW - Ew3)

                g1 = np.broadcast_to(g1_k, conv_maps.shape)
                g2 = np.broadcast_to(g2_k, conv_maps.shape)
                g3 = np.broadcast_to(g3_k, conv_maps.shape)

                denom = 2.0 * g2 + conv_maps * g3
                denom = np.where(np.abs(denom) > 1e-12, denom, 1e-7)
                alpha = g2 / denom
                weights = np.sum(alpha * np.maximum(g1, 0.0), axis=(0, 1))
                cam = np.maximum(np.sum(weights * conv_maps, axis=-1), 0.0)
                if float(cam.max()) <= 1e-7:
                    cam = np.maximum(np.sum(np.maximum(dw, 0.0) * conv_maps, axis=-1), 0.0)
                cam = cv2.resize(cam, (sisi, sisi))
                cam = (cam - cam.min()) / (cam.max() - cam.min() + 1e-7)
                return cam
            except Exception:
                pass
        return np.zeros((sisi, sisi), dtype=np.float32)

    def prediksi(self, img: Image.Image, top_k: int = 3) -> dict:
        sisi = int(self.meta.get("img_size", 224) or 224)
        rgb = np.asarray(img.convert("RGB").resize((sisi, sisi), Image.BILINEAR), dtype=np.uint8)
        x = self._masukan(img)

        with self.kunci:
            self.interp.set_tensor(self.inp["index"], x)
            mulai = time.perf_counter()
            self.interp.invoke()
            latensi = (time.perf_counter() - mulai) * 1000
            y = self.interp.get_tensor(self.out["index"])[0].astype(np.float32)

            if self.out["dtype"] in (np.uint8, np.int8):
                skala, nol = self.out["quantization"]
                y = (y - nol) * (skala or 1.0)

            if y.min() < 0 or abs(float(y.sum()) - 1.0) > 0.05:
                e = np.exp(y - float(y.max()))
                y = e / e.sum()

            urut_semua = np.argsort(y)[::-1]
            idx_utama = int(urut_semua[0])
            cam = self._hitung_gradcam_pp(y, idx_utama, sisi)

        heat = cv2.applyColorMap(np.uint8(255 * cam), cv2.COLORMAP_JET)
        heat = cv2.cvtColor(heat, cv2.COLOR_BGR2RGB)
        overlay = np.uint8(0.6 * rgb + 0.4 * heat)

        urut = urut_semua[:top_k]
        raw_utama = self.labels[idx_utama]
        label_utama = LABEL_ID.get(raw_utama, raw_utama)
        latin_utama = LATIN.get((self.komoditas, raw_utama)) or LATIN_FALLBACK.get(raw_utama, "")

        return {
            "label": label_utama,
            "kelas": raw_utama,
            "latin": latin_utama,
            "confidence": float(y[idx_utama]),
            "top3": [
                [LABEL_ID.get(self.labels[int(i)], self.labels[int(i)]), round(float(y[i]), 4)]
                for i in urut
            ],
            "probs": [
                [LABEL_ID.get(self.labels[int(i)], self.labels[int(i)]), round(float(y[i]), 4)]
                for i in urut_semua
            ],
            "image": b64_png(rgb),
            "gradcam": b64_png(overlay),
            "model": self.nama_tampil,
            "arch": self.arch,
            "tag": self.tag,
            "latency_ms": round(latensi, 1),
            "size_mb": self.ukuran_mb,
        }


# --------------------------------------------------------------------------
# pendaftaran model
# --------------------------------------------------------------------------

_TERBAIK: dict[str, dict] = {}
_BUNDEL: dict[str, Bundle] = {}
_KUNCI_BUNDEL = threading.Lock()


def pindai_model() -> dict[str, dict]:
    """Pilih satu model terbaik tiap komoditas berdasarkan akurasi di meta.json."""
    terbaik: dict[str, dict] = {}
    if not ARTEFAK.is_dir():
        return terbaik

    for folder in sorted(ARTEFAK.iterdir()):
        if not folder.is_dir():
            continue
        if not all((folder / nama).exists()
                   for nama in ("model.tflite", "labels.json", "meta.json")):
            continue
        try:
            meta = json.loads((folder / "meta.json").read_text("utf-8"))
        except (OSError, ValueError):
            continue

        komoditas = meta.get("commodity") or folder.name.split("__")[0]
        metrik = meta.get("metrics") or {}
        raw_classes = list(meta.get("classes") or [])
        catatan = {
            "tag": folder.name,
            "commodity": komoditas,
            "arch": meta.get("arch") or folder.name.split("__")[-1],
            "acc": float(metrik.get("acc") or 0.0),
            "classes": [LABEL_ID.get(c, c) for c in raw_classes],
            "raw_classes": raw_classes,
            "mode": (meta.get("quantization") or {}).get("mode", "float32"),
            "size_mb": round((folder / "model.tflite").stat().st_size / 1048576, 2),
        }
        lama = terbaik.get(komoditas)
        if lama is None or catatan["acc"] > lama["acc"]:
            terbaik[komoditas] = catatan

    return terbaik


def bundel(komoditas: str) -> Bundle:
    """Muat (sekali saja) model terbaik untuk komoditas tertentu."""
    with _KUNCI_BUNDEL:
        if komoditas not in _BUNDEL:
            _BUNDEL[komoditas] = Bundle(ARTEFAK / _TERBAIK[komoditas]["tag"])
        return _BUNDEL[komoditas]


_TERBAIK = pindai_model()


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------

@app.get("/api/health")
def health():
    return jsonify({
        "status": "siap" if _TERBAIK else "tanpa model",
        "models": [v["tag"] for v in _TERBAIK.values()],
        "commodities": _TERBAIK,
        "artifact_dir": str(ARTEFAK),
    })


@app.post("/api/predict")
def predict():
    komoditas = (request.form.get("commodity") or "terong").strip().lower()
    berkas = request.files.get("file")

    if not berkas or berkas.filename == "":
        return jsonify({"error": "Tidak ada berkas gambar yang dikirim."}), 400
    if komoditas not in _TERBAIK:
        tersedia = ", ".join(sorted(_TERBAIK)) or "belum ada"
        return jsonify({"error": f"Model untuk komoditas '{komoditas}' belum tersedia "
                                 f"(tersedia: {tersedia})."}), 400

    try:
        img = Image.open(berkas.stream)
        img.load()
        img = ImageOps.exif_transpose(img)
    except Exception:
        return jsonify({"error": "Berkas tidak dapat dibaca sebagai gambar."}), 400

    try:
        hasil = bundel(komoditas).prediksi(img)
    except Exception as exc:
        return jsonify({"error": f"Gagal menjalankan model: {exc}"}), 500

    return jsonify(hasil)


@app.errorhandler(413)
def terlalu_besar(_):
    return jsonify({"error": "Ukuran gambar melebihi 8 MB."}), 413


# --------------------------------------------------------------------------
# berkas antarmuka
# --------------------------------------------------------------------------

@app.get("/")
def beranda():
    return send_from_directory(BASE, "index.html")


@app.get("/<path:nama>")
def berkas_statika(nama: str):
    if nama in {"styles.css", "app.js"}:
        return send_from_directory(BASE, nama)
    if nama.startswith("training_assets/"):
        return send_from_directory(BASE / "training_assets", nama.split("/", 1)[1])
    return jsonify({"error": "tidak ditemukan"}), 404


if __name__ == "__main__":
    jumlah = len(_TERBAIK)
    port = int(os.environ.get("PORT", "8000"))
    print(f"Model terpasang: {jumlah} komoditas"
          + (f" ({', '.join(sorted(_TERBAIK))})" if jumlah else " — belum ada model"))
    print(f"Buka http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, debug=False)
