# -*- coding: utf-8 -*-
"""Server klasifikasi penyakit daun cabai, kentang, dan terong.

Menjalankan antarmuka dan API dari satu proses:

    python app.py            -> http://127.0.0.1:8000

Sumber tunggal konfigurasi model ada di `../config/models.json`.
Bundel model dibaca dari `artifacts/<komoditas>__<arsitektur>/`:

    model.tflite
    labels.json
    meta.json

Setiap komoditas dipatok ke satu bundel (lihat `config/models.json`), sehingga
server tidak pernah "menebak" model dan status yang ditampilkan selalu jujur.
"""

from __future__ import annotations

import base64
import io
import json
import math
import os
import threading
import time
from pathlib import Path

import cv2
import numpy as np
from flask import Flask, jsonify, request, send_from_directory
from PIL import Image, ImageOps

BASE = Path(__file__).resolve().parent
ARTEFAK = (BASE / "artifacts").resolve()
KONFIG = (BASE.parent / "config" / "models.json").resolve()
# Aplikasi pratinjau realtime (TFLite WASM) disajikan dari server yang sama
# pada /realtime/ agar masuk ke navigasi utama tanpa proses server kedua.
REALTIME = (BASE.parent / "plantcare-realtime").resolve()
REALTIME_FILES = {"index.html", "app.js", "styles.css", "bench.html"}
REALTIME_DIRS = {
    "vendor": {".js", ".wasm", ".json", ".txt"},
    "models": {".tflite", ".json"},
}

# --------------------------------------------------------------------------
# label & nama ilmiah
# --------------------------------------------------------------------------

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

REGISTRY_DEFAULT = {
    "version": 0,
    "upload_limit_mb": 8,
    "xai": {"gradcam": "Grad-CAM", "gradcam++": "Grad-CAM++"},
    "uncertainty": {"min_confidence": 0.5, "max_entropy": 0.85, "min_leaf_ratio": 0.15},
    "commodities": {},
    "evaluation": {},
}


def _muat_registry() -> dict:
    try:
        isi = json.loads(KONFIG.read_text("utf-8"))
        if isinstance(isi, dict):
            gabung = dict(REGISTRY_DEFAULT)
            gabung.update(isi)
            gabung.setdefault("commodities", {})
            gabung.setdefault("evaluation", {})
            return gabung
    except (OSError, ValueError):
        pass
    return dict(REGISTRY_DEFAULT)


_REGISTRY = _muat_registry()
LIMIT_MB = int(_REGISTRY.get("upload_limit_mb") or 8)
# Satu metode XAI untuk semua komoditas; hanya modelnya yang berbeda.
XAI_METODE = str(_REGISTRY.get("xai_method") or "gradcam++")
if XAI_METODE not in ("gradcam", "gradcam++"):
    XAI_METODE = "gradcam++"

app = Flask(__name__, static_folder=None)
# Batas transport diberi kelonggaran 1 MB untuk overhead multipart; batas
# berkas sebenarnya (LIMIT_MB) diperiksa di handler predict().
app.config["MAX_CONTENT_LENGTH"] = (LIMIT_MB + 1) * 1024 * 1024
app.json.ensure_ascii = False


# --------------------------------------------------------------------------
# pemuat model & XAI
# --------------------------------------------------------------------------

def _interpreter(path: Path):
    """Paket TFLite dengan dukungan pembacaan tensor menengah untuk XAI."""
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


def ukuran_berkas(berkas) -> int:
    """Ukuran isi berkas dalam byte, tanpa bergantung pada Content-Length."""
    try:
        berkas.stream.seek(0, os.SEEK_END)
        n = berkas.stream.tell()
        berkas.stream.seek(0)
        return int(n)
    except (AttributeError, OSError, ValueError):
        return 0


def b64_png(rgb: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    if not ok:
        raise RuntimeError("gagal mengodekan citra")
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


def b64_jpeg(rgb: np.ndarray, kualitas: int = 82) -> str:
    ok, buf = cv2.imencode(
        ".jpg", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR),
        [int(cv2.IMWRITE_JPEG_QUALITY), kualitas],
    )
    if not ok:
        raise RuntimeError("gagal mengodekan citra")
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


def kualitas_citra(rgb: np.ndarray) -> dict:
    """Metrik kualitas ringan pada citra 224x224 untuk memberi peringatan dini."""
    abu = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    blur = float(cv2.Laplacian(abu, cv2.CV_64F).var())
    luminance = float(abu.mean())
    over = float((abu >= 245).mean())

    r = rgb[..., 0].astype(np.int16)
    g = rgb[..., 1].astype(np.int16)
    b = rgb[..., 2].astype(np.int16)
    hijau = (g > r * 1.05) & (g > b * 1.05) & (g > 40)
    leaf_ratio = float(hijau.mean())

    catatan = []
    if luminance < 35:
        catatan.append("Citra gelap; tambah pencahayaan.")
    if over > 0.25:
        catatan.append("Sebagian citra terlalu terang (overexposed).")
    if blur < 40:
        catatan.append("Citra tampak buram; tahan kamera lebih stabil.")
    if leaf_ratio < 0.15:
        catatan.append("Area daun sedikit; penuhi bingkai dengan satu daun.")

    return {
        "blur": round(blur, 1),
        "luminance": round(luminance, 1),
        "overexposure": round(over, 4),
        "leaf_ratio": round(leaf_ratio, 4),
        "catatan": catatan,
    }


class Bundle:
    """Satu berkas model TFLite beserta label, metadata, dan ekstraktor XAI."""

    def __init__(self, folder: Path, xai: str = "gradcam++"):
        self.folder = folder
        self.tag = folder.name
        self.meta = json.loads((folder / "meta.json").read_text("utf-8"))
        self.labels = json.loads((folder / "labels.json").read_text("utf-8"))
        self.ukuran_mb = round((folder / "model.tflite").stat().st_size / 1048576, 2)
        self.komoditas = self.meta.get("commodity") or self.tag.split("__")[0]
        self.xai = xai if xai in ("gradcam", "gradcam++") else "gradcam++"

        model = _interpreter_siap(folder / "model.tflite")
        self.interp = model
        self.inp = model.get_input_details()[0]
        self.out = model.get_output_details()[0]
        self.kunci = threading.Lock()

        kuant = self.meta.get("quantization") or {}
        self.mode = kuant.get("mode", "float32")
        self.arch = self.meta.get("arch") or self.tag.split("__")[-1]

        self._conv_idx, self._w_idx = self._cari_layer_cam()

    @property
    def label_xai(self) -> str:
        return _REGISTRY.get("xai", {}).get(self.xai, self.xai)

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

    def _tensor_float(self, idx: int) -> np.ndarray:
        """Ambil tensor sebagai float32; dequantisasi bila model int8/uint8."""
        t = self.interp.get_tensor(idx)
        if t.dtype not in (np.int8, np.uint8):
            return t.astype(np.float32)

        detail = {}
        try:
            for d in self.interp.get_tensor_details():
                if int(d["index"]) == idx:
                    detail = d
                    break
        except Exception:
            detail = {}

        skala, nol = detail.get("quantization", (0.0, 0))
        if not skala:
            qp = detail.get("quantization_parameters") or {}
            skala = (qp.get("scales") or [1.0])[0]
            nol = (qp.get("zero_points") or [0])[0]
        return (t.astype(np.float32) - float(nol)) * float(skala or 1.0)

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

    # -- turunan analitik untuk conv -> GAP -> dense -> softmax -------------

    def _cam_dari_aktivasi(self, conv_maps: np.ndarray, W: np.ndarray,
                           probs: np.ndarray, class_idx: int) -> np.ndarray:
        H, Wd, _ = conv_maps.shape
        S = float(H * Wd)

        y = probs[:, None]
        Ew = np.sum(y * W, axis=0)
        dw = W[class_idx] - Ew
        Ew2 = np.sum(y * (W ** 2), axis=0)
        VarW = Ew2 - (Ew ** 2)
        Ew3 = np.sum(y * ((W - Ew) ** 3), axis=0)
        yc = float(max(probs[class_idx], 1e-6))

        g1 = (yc / S) * dw
        g2 = (yc / (S ** 2)) * (dw ** 2 - VarW)
        g3 = (yc / (S ** 3)) * (dw ** 3 - 3.0 * dw * VarW - Ew3)

        if self.xai == "gradcam":
            weights = np.maximum(g1, 0.0)
            cam = np.maximum(np.sum(weights[None, None, :] * conv_maps, axis=-1), 0.0)
            return cam

        # Grad-CAM++: penyebut memakai jumlah aktivasi spasial per kanal
        # (Chattopadhyay et al., 2018, Persamaan 10).
        sumA = np.sum(conv_maps, axis=(0, 1))  # [C]
        denom = 2.0 * g2[None, None, :] + sumA[None, None, :] * g3[None, None, :]
        denom = np.where(np.abs(denom) > 1e-12, denom, 1e-7)
        alpha = g2[None, None, :] / denom

        g1b = np.broadcast_to(g1[None, None, :], conv_maps.shape)
        weights = np.sum(alpha * np.maximum(g1b, 0.0), axis=(0, 1))
        cam = np.maximum(np.sum(weights[None, None, :] * conv_maps, axis=-1), 0.0)

        if float(cam.max()) <= 1e-7:
            weights = np.maximum(g1, 0.0)
            cam = np.maximum(np.sum(weights[None, None, :] * conv_maps, axis=-1), 0.0)
        return cam

    def _hitung_cam(self, probs: np.ndarray, class_idx: int, sisi: int) -> np.ndarray:
        if self._conv_idx is None or self._w_idx is None:
            return np.zeros((sisi, sisi), dtype=np.float32)
        try:
            conv_maps = self._tensor_float(self._conv_idx)
            W = self._tensor_float(self._w_idx)
            if conv_maps.ndim == 4:
                conv_maps = conv_maps[0]
            cam = self._cam_dari_aktivasi(conv_maps, W, probs, class_idx)
            if float(cam.max()) <= 1e-7:
                return np.zeros((sisi, sisi), dtype=np.float32)
            cam = cv2.resize(cam, (sisi, sisi))
            cam = (cam - cam.min()) / (cam.max() - cam.min() + 1e-7)
            return cam
        except Exception:
            return np.zeros((sisi, sisi), dtype=np.float32)

    def prediksi(self, img: Image.Image, top_k: int = 3) -> dict:
        sisi = int(self.meta.get("img_size", 224) or 224)
        rgb = np.asarray(img.convert("RGB").resize((sisi, sisi), Image.BILINEAR), dtype=np.uint8)
        kualitas = kualitas_citra(rgb)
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
            cam = self._hitung_cam(y, idx_utama, sisi)

        heat = cv2.applyColorMap(np.uint8(255 * cam), cv2.COLORMAP_JET)
        heat = cv2.cvtColor(heat, cv2.COLOR_BGR2RGB)
        overlay = np.uint8(0.6 * rgb + 0.4 * heat)

        urut = urut_semua[:top_k]
        raw_utama = self.labels[idx_utama]
        label_utama = LABEL_ID.get(raw_utama, raw_utama)
        latin_utama = LATIN.get((self.komoditas, raw_utama)) or LATIN_FALLBACK.get(raw_utama, "")

        # --- gerbang ketidakpastian (abstention) -------------------------
        pas = _REGISTRY.get("uncertainty", {})
        min_conf = float(pas.get("min_confidence", 0.5))
        max_ent = float(pas.get("max_entropy", 0.85))
        min_leaf = float(pas.get("min_leaf_ratio", 0.15))

        p = np.clip(y.astype(np.float64), 1e-12, 1.0)
        entropi = float(-(p * np.log(p)).sum() / math.log(len(p))) if len(p) > 1 else 0.0
        alasan = []
        if float(y[idx_utama]) < min_conf:
            alasan.append(f"keyakinan di bawah {int(min_conf * 100)}%")
        if entropi > max_ent:
            alasan.append("distribusi probabilitas terlalu menyebar")
        if kualitas["leaf_ratio"] < min_leaf:
            alasan.append("area daun terlalu sedikit di bingkai")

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
            "original": b64_jpeg(_tampilan_asli(img)),
            "gradcam": b64_png(overlay),
            "metode": self.xai,
            "metode_label": self.label_xai,
            "model": self.nama_tampil,
            "arch": self.arch,
            "tag": self.tag,
            "latency_ms": round(latensi, 1),
            "size_mb": self.ukuran_mb,
            "kualitas": kualitas,
            "uncertain": bool(alasan),
            "uncertain_alasan": alasan,
            "entropy": round(entropi, 4),
            "threshold": {
                "min_confidence": min_conf,
                "max_entropy": max_ent,
                "min_leaf_ratio": min_leaf,
            },
        }


def _tampilan_asli(img: Image.Image, maks: int = 640) -> np.ndarray:
    """Citra asli (setelah orientasi EXIF) yang diperkecil untuk ditampilkan."""
    rgb = img.convert("RGB")
    skala = min(1.0, maks / max(rgb.width, rgb.height))
    if skala < 1.0:
        rgb = rgb.resize((max(1, int(rgb.width * skala)), max(1, int(rgb.height * skala))), Image.BILINEAR)
    return np.asarray(rgb, dtype=np.uint8)


# --------------------------------------------------------------------------
# pendaftaran model (dari registry terpusat)
# --------------------------------------------------------------------------

_TERBAIK: dict[str, dict] = {}
_BUNDEL: dict[str, Bundle] = {}
_KUNCI_BUNDEL = threading.Lock()


def _catatan_bundle(folder: Path, info: dict) -> dict | None:
    if not all((folder / nama).exists() for nama in ("model.tflite", "labels.json", "meta.json")):
        return None
    try:
        meta = json.loads((folder / "meta.json").read_text("utf-8"))
        labels = json.loads((folder / "labels.json").read_text("utf-8"))
    except (OSError, ValueError):
        return None

    raw_classes = list(meta.get("classes") or labels)
    return {
        "tag": folder.name,
        "commodity": meta.get("commodity") or folder.name.split("__")[0],
        "arch": meta.get("arch") or folder.name.split("__")[-1],
        "acc": float((meta.get("metrics") or {}).get("acc") or info.get("acc") or 0.0),
        "f1_macro": float((meta.get("metrics") or {}).get("f1_macro") or info.get("f1_macro") or 0.0),
        "classes": [LABEL_ID.get(c, c) for c in raw_classes],
        "raw_classes": raw_classes,
        "mode": (meta.get("quantization") or {}).get("mode", "float32"),
        "size_mb": round((folder / "model.tflite").stat().st_size / 1048576, 2),
        "xai": XAI_METODE,
        "nama": info.get("nama", folder.name.split("__")[0].title()),
        "latin": info.get("latin", ""),
    }


def pindai_model() -> dict[str, dict]:
    """Baca registry dan verifikasi bundel yang dipatok. Tidak menebak model."""
    terbaik: dict[str, dict] = {}
    komoditas_cfg = _REGISTRY.get("commodities") or {}

    if komoditas_cfg:
        for kom, info in komoditas_cfg.items():
            bundle = info.get("bundle")
            if not bundle:
                continue
            catatan = _catatan_bundle(ARTEFAK / bundle, info)
            if catatan is None:
                continue
            if catatan["commodity"] != kom:
                continue
            terbaik[kom] = catatan
        return terbaik

    # Cadangan: tanpa registry, pilih akurasi tertinggi (perilaku lama).
    if not ARTEFAK.is_dir():
        return terbaik
    for folder in sorted(ARTEFAK.iterdir()):
        if not folder.is_dir():
            continue
        catatan = _catatan_bundle(folder, {})
        if catatan is None:
            continue
        lama = terbaik.get(catatan["commodity"])
        if lama is None or catatan["acc"] > lama["acc"]:
            terbaik[catatan["commodity"]] = catatan
    return terbaik


def bundel(komoditas: str) -> Bundle:
    """Muat (sekali saja) model yang dipatok untuk komoditas tertentu."""
    with _KUNCI_BUNDEL:
        if komoditas not in _BUNDEL:
            info = _TERBAIK[komoditas]
            _BUNDEL[komoditas] = Bundle(ARTEFAK / info["tag"], XAI_METODE)
        return _BUNDEL[komoditas]


_TERBAIK = pindai_model()


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------

@app.after_request
def _header_aman(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["X-Frame-Options"] = "DENY"

    if request.path.startswith("/realtime"):
        # Halaman realtime memakai TFLite WASM multi-thread (SharedArrayBuffer),
        # jadi dokumennya harus cross-origin isolated seperti di serve.py.
        resp.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        resp.headers["Cross-Origin-Embedder-Policy"] = "require-corp"
        resp.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        resp.headers["Permissions-Policy"] = "camera=(self), microphone=()"
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' blob:; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "media-src 'self' blob:; "
            "connect-src 'self'; "
            "worker-src 'self' blob:; "
            "font-src 'self' data:; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
        )
        if request.path.startswith(("/realtime/vendor/", "/realtime/models/")):
            resp.headers["Cache-Control"] = "public, max-age=3600"
        else:
            resp.headers["Cache-Control"] = "no-store"
        return resp

    resp.headers.setdefault("Cache-Control", "no-store")
    return resp


@app.get("/api/health")
def health():
    return jsonify({
        "status": "siap" if _TERBAIK else "tanpa model",
        "models": [v["tag"] for v in _TERBAIK.values()],
        "commodities": _TERBAIK,
        "upload_limit_mb": LIMIT_MB,
        "registry_version": _REGISTRY.get("version", 0),
        "xai_method": XAI_METODE,
        "xai": _REGISTRY.get("xai", {}),
    })


@app.get("/api/models")
def daftar_model():
    """Registry publik tanpa path absolut, hanya metadata yang aman."""
    return jsonify({
        "version": _REGISTRY.get("version", 0),
        "upload_limit_mb": LIMIT_MB,
        "xai_method": XAI_METODE,
        "xai": _REGISTRY.get("xai", {}),
        "uncertainty": _REGISTRY.get("uncertainty", {}),
        "commodities": _TERBAIK,
    })


@app.get("/api/evaluation")
def daftar_evaluasi():
    """Daftar aset evaluasi yang tersedia untuk halaman Evaluasi Model."""
    hasil: dict[str, list] = {}
    for kom, item in (_REGISTRY.get("evaluation") or {}).items():
        bersih = []
        for entri in item:
            nama = str(entri.get("file", ""))
            if not nama.endswith(".png"):
                continue
            if (BASE / "training_assets" / nama).is_file():
                bersih.append({
                    "file": nama,
                    "title": entri.get("title", nama),
                    "group": entri.get("group", "Lainnya"),
                })
        hasil[kom] = bersih
    return jsonify(hasil)


# --------------------------------------------------------------------------
# umpan balik "hasil kurang tepat"
#
# Hanya metadata koreksi yang disimpan (tanpa foto), satu baris JSON per
# laporan di `feedback/umpan_balik.jsonl`. Berkas ini sengaja di luar git.
# --------------------------------------------------------------------------

UMPAN_BALIK = (BASE / "feedback").resolve()
_KUNCI_UMPAN = threading.Lock()
_MAKS_CATATAN = 400


def _berkas_umpan() -> Path:
    return UMPAN_BALIK / "umpan_balik.jsonl"


def _hitung_umpan() -> int:
    try:
        with _berkas_umpan().open("r", encoding="utf-8") as f:
            return sum(1 for baris in f if baris.strip())
    except OSError:
        return 0


def _teks_umpan(data: dict, kunci: str, maks: int) -> str:
    nilai = data.get(kunci)
    if nilai is None:
        return ""
    if not isinstance(nilai, str):
        raise ValueError(f"'{kunci}' harus berupa teks.")
    nilai = " ".join(nilai.split())[: maks + 1]
    if len(nilai) > maks:
        raise ValueError(f"'{kunci}' melebihi {maks} karakter.")
    return nilai


@app.get("/api/feedback")
def rekap_umpan_balik():
    with _KUNCI_UMPAN:
        return jsonify({"total": _hitung_umpan()})


@app.post("/api/feedback")
def umpan_balik():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Body harus berupa JSON."}), 400

    komoditas = str(data.get("crop") or "").strip().lower()
    dikenal = set(_TERBAIK) | set((_REGISTRY.get("commodities") or {}).keys())
    if komoditas not in dikenal:
        return jsonify({"error": "Komoditas tidak dikenal."}), 400

    try:
        label_benar = _teks_umpan(data, "label_benar", 80)
        label_model = _teks_umpan(data, "label_model", 80)
        kelas_model = _teks_umpan(data, "kelas_model", 80)
        model = _teks_umpan(data, "model", 80)
        metode = _teks_umpan(data, "metode", 40)
        catatan = _teks_umpan(data, "catatan", _MAKS_CATATAN)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    if not label_benar:
        return jsonify({"error": "Kelas yang benar wajib diisi."}), 400

    try:
        keyakinan = min(max(float(data.get("confidence") or 0.0), 0.0), 1.0)
    except (TypeError, ValueError):
        keyakinan = 0.0

    entri = {
        "waktu": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "komoditas": komoditas,
        "label_model": label_model,
        "kelas_model": kelas_model,
        "keyakinan": round(keyakinan, 4),
        "model": model,
        "metode": metode,
        "label_benar": label_benar,
        "catatan": catatan,
        "demo": bool(data.get("demo")),
    }

    try:
        with _KUNCI_UMPAN:
            UMPAN_BALIK.mkdir(parents=True, exist_ok=True)
            with _berkas_umpan().open("a", encoding="utf-8") as f:
                f.write(json.dumps(entri, ensure_ascii=False) + "\n")
            total = _hitung_umpan()
    except OSError:
        return jsonify({"error": "Umpan balik tidak dapat disimpan di server."}), 500

    return jsonify({"ok": True, "id": total, "total": total})


@app.post("/api/predict")
def predict():
    komoditas = (request.form.get("commodity") or "").strip().lower()
    berkas = request.files.get("file")

    if not berkas or berkas.filename == "":
        return jsonify({"error": "Tidak ada berkas gambar yang dikirim."}), 400
    if ukuran_berkas(berkas) > LIMIT_MB * 1024 * 1024:
        return jsonify({"error": f"Ukuran gambar melebihi {LIMIT_MB} MB."}), 413
    if not komoditas:
        tersedia = ", ".join(sorted(_TERBAIK)) or "belum ada"
        return jsonify({"error": f"Komoditas wajib dipilih (tersedia: {tersedia})."}), 400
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
    return jsonify({"error": f"Ukuran gambar melebihi {LIMIT_MB} MB."}), 413


@app.errorhandler(404)
def tidak_ditemukan(_):
    return jsonify({"error": "tidak ditemukan"}), 404


# --------------------------------------------------------------------------
# berkas antarmuka (allowlist, tanpa menyajikan kode sumber)
# --------------------------------------------------------------------------

@app.get("/")
def beranda():
    return send_from_directory(BASE, "index.html")


@app.get("/<path:nama>")
def berkas_statika(nama: str):
    if nama in {"styles.css", "app.js"}:
        return send_from_directory(BASE, nama)
    if nama.startswith("training_assets/"):
        berkas = nama.split("/", 1)[1]
        if "/" in berkas or "\\" in berkas or not berkas.endswith(".png"):
            return jsonify({"error": "tidak ditemukan"}), 404
        return send_from_directory(BASE / "training_assets", berkas)
    if nama.startswith("assets/"):
        # hanya berkas gambar di satu tingkat folder, tanpa subfolder
        berkas = nama.split("/", 1)[1]
        ekstensi = Path(berkas).suffix.lower()
        if "/" in berkas or "\\" in berkas or ekstensi not in {".jpg", ".jpeg", ".png", ".webp"}:
            return jsonify({"error": "tidak ditemukan"}), 404
        resp = send_from_directory(BASE / "assets", berkas)
        # gambar jarang berubah: izinkan cache peramban agar tidak diunduh ulang
        resp.headers["Cache-Control"] = "public, max-age=86400"
        return resp
    return jsonify({"error": "tidak ditemukan"}), 404


# --------------------------------------------------------------------------
# aplikasi realtime (dilayani di /realtime/ agar satu server)
# --------------------------------------------------------------------------

def _realtime_diizinkan(nama: str) -> bool:
    """True hanya untuk berkas antarmuka realtime yang dikenal."""
    nama = nama.replace("\\", "/").lstrip("/")
    if not nama or ".." in nama.split("/"):
        return False

    bagian = [p for p in nama.split("/") if p]
    if not bagian or any(p.startswith(".") for p in bagian):
        return False

    if len(bagian) == 1:
        return bagian[0] in REALTIME_FILES

    folder = bagian[0]
    if folder not in REALTIME_DIRS or len(bagian) < 2:
        return False
    return Path(bagian[-1]).suffix.lower() in REALTIME_DIRS[folder]


@app.get("/realtime/")
def realtime_beranda():
    return send_from_directory(REALTIME, "index.html")


@app.get("/realtime/<path:nama>")
def realtime_berkas(nama: str):
    if not _realtime_diizinkan(nama):
        return jsonify({"error": "tidak ditemukan"}), 404
    return send_from_directory(REALTIME, nama)


@app.post("/realtime/api/predict")
def realtime_predict():
    """Alias API untuk halaman realtime yang memakai path relatif `api/predict`."""
    return predict()


if __name__ == "__main__":
    jumlah = len(_TERBAIK)
    port = int(os.environ.get("PORT", "8000"))
    print(f"Model terpasang: {jumlah} komoditas"
          + (f" ({', '.join(sorted(_TERBAIK))})" if jumlah else " — belum ada model"))
    print(f"Registry     : {KONFIG}")
    print(f"Buka http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, debug=False)
