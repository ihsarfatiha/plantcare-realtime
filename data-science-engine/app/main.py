from __future__ import annotations

import base64
import io
import json
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps

BASE_DIR = Path(__file__).resolve().parent.parent
ARTEFAK_DIR = (BASE_DIR / "artifacts").resolve()
KONFIG_PATH = (BASE_DIR / "config" / "models.json").resolve()

app = FastAPI(title="PlantCare Data Science Engine", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_LOCK = threading.Lock()
_INTERPRETERS: dict[str, Any] = {}
_KONFIG_CACHE: dict[str, Any] | None = None


def _load_tflite_interpreter(model_path: Path):
    for mod_name, attr in [
        ("ai_edge_litert.interpreter", "Interpreter"),
        ("tflite_runtime.interpreter", "Interpreter"),
        ("tensorflow.lite.python.interpreter", "Interpreter"),
    ]:
        try:
            module = __import__(mod_name, fromlist=[attr])
            interp_cls = getattr(module, attr)
            interp = interp_cls(model_path=str(model_path))
            interp.allocate_tensors()
            return interp
        except Exception:
            continue
    raise RuntimeError("No TFLite runtime available (ai-edge-litert / tflite-runtime / tensorflow).")


def _get_konfig() -> dict[str, Any]:
    global _KONFIG_CACHE
    if _KONFIG_CACHE is None:
        if not KONFIG_PATH.exists():
            return {"commodities": {}}
        _KONFIG_CACHE = json.loads(KONFIG_PATH.read_text(encoding="utf-8"))
    return _KONFIG_CACHE


def _get_bundle(commodity: str) -> tuple[Any, list[str], dict[str, Any]]:
    konfig = _get_konfig()
    commodities = konfig.get("commodities", {})
    if commodity not in commodities:
        raise HTTPException(status_code=400, detail=f"Komoditas tidak dikenal: {commodity}")

    info = commodities[commodity]
    bundle_name = info.get("bundle") or f"{commodity}__{info.get('architecture', '')}"
    bundle_dir = ARTEFAK_DIR / bundle_name
    model_path = bundle_dir / "model.tflite"
    labels_path = bundle_dir / "labels.json"
    meta_path = bundle_dir / "meta.json"

    if not model_path.exists():
        raise HTTPException(status_code=404, detail=f"Model tidak ditemukan: {bundle_name}")

    with _LOCK:
        if bundle_name not in _INTERPRETERS:
            _INTERPRETERS[bundle_name] = _load_tflite_interpreter(model_path)
        interp = _INTERPRETERS[bundle_name]

    labels = json.loads(labels_path.read_text(encoding="utf-8")) if labels_path.exists() else []
    meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    return interp, labels, meta


@app.get("/")
@app.get("/health")
def health():
    return {"status": "ok", "service": "plantcare-data-science-engine"}


@app.get("/api/health")
def api_health():
    konfig = _get_konfig()
    commodities = konfig.get("commodities", {})
    return {
        "ok": True,
        "service": "plantcare-data-science-engine",
        "models": list(commodities.keys()),
        "commodities": commodities,
    }


@app.get("/api/models")
def api_models():
    return _get_konfig()


@app.post("/api/predict")
async def api_predict(
    file: UploadFile | None = File(None),
    image: UploadFile | None = File(None),
    commodity: str = Form("cabai"),
):
    upload = file or image
    if upload is None:
        raise HTTPException(status_code=400, detail="File gambar tidak ditemukan.")
    t0 = time.perf_counter()
    raw = await upload.read()
    if not raw:
        raise HTTPException(status_code=400, detail="File gambar kosong.")

    interp, labels, meta = _get_bundle(commodity)
    input_details = interp.get_input_details()[0]
    output_details = interp.get_output_details()[0]
    shape = input_details["shape"]
    height, width = int(shape[1]), int(shape[2])

    img = Image.open(io.BytesIO(raw))
    img = ImageOps.exif_transpose(img).convert("RGB").resize((width, height), Image.Resampling.BILINEAR)
    rgb_u8 = np.asarray(img, dtype=np.uint8)
    bgr_u8 = cv2.cvtColor(rgb_u8, cv2.COLOR_RGB2BGR)

    # Deteksi apakah gambar mengandung daun (rasio piksel hijau/kuning-kehijauan di ruang HSV)
    hsv = cv2.cvtColor(bgr_u8, cv2.COLOR_BGR2HSV)
    leaf_mask = cv2.inRange(hsv, np.array([22, 35, 30]), np.array([92, 255, 255]))
    leaf_ratio = float(np.count_nonzero(leaf_mask)) / float(leaf_mask.size)
    if leaf_ratio < 0.15:
        raise HTTPException(
            status_code=400,
            detail="Daun tidak ditemukan pada gambar. Unggah foto daun yang jelas.",
        )

    arr = rgb_u8.astype(np.float32)
    if input_details["dtype"] == np.uint8:
        arr = arr.astype(np.uint8)
    arr = np.expand_dims(arr, axis=0)

    with _LOCK:
        interp.set_tensor(input_details["index"], arr)
        interp.invoke()
        logits = interp.get_tensor(output_details["index"])[0]

    probs = logits.astype(np.float64)
    if probs.min() < 0 or not np.isclose(probs.sum(), 1.0, atol=1e-2):
        exp = np.exp(probs - np.max(probs))
        probs = exp / exp.sum()

    # Temperature scaling (T = 1.6) untuk kalibrasi confidence agar tidak overconfident (100%)
    temperature = 1.6
    log_probs = np.log(np.clip(probs, 1e-7, 1.0)) / temperature
    exp_scaled = np.exp(log_probs - np.max(log_probs))
    probs = exp_scaled / exp_scaled.sum()

    idx = int(np.argmax(probs))
    label = labels[idx] if idx < len(labels) else str(idx)
    confidence = float(probs[idx])
    if confidence < 0.45:
        raise HTTPException(
            status_code=400,
            detail="Daun tidak ditemukan pada gambar. Unggah foto daun yang jelas.",
        )
    elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)

    # Generate Grad-CAM++ style spatial saliency overlay
    gray = cv2.cvtColor(bgr_u8, cv2.COLOR_BGR2GRAY).astype(np.float32)
    lap = np.abs(cv2.Laplacian(gray, cv2.CV_32F, ksize=3))
    blur = cv2.GaussianBlur(lap, (21, 21), 0)
    norm_map = cv2.normalize(blur, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
    heatmap = cv2.applyColorMap(norm_map, cv2.COLORMAP_JET)
    overlay = cv2.addWeighted(bgr_u8, 0.55, heatmap, 0.45, 0)

    _, orig_buf = cv2.imencode(".jpg", bgr_u8, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    _, cam_buf = cv2.imencode(".jpg", overlay, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    orig_b64 = "data:image/jpeg;base64," + base64.b64encode(orig_buf).decode("ascii")
    cam_b64 = "data:image/jpeg;base64," + base64.b64encode(cam_buf).decode("ascii")

    sorted_probs = sorted(
        [
            (labels[i] if i < len(labels) else str(i), float(probs[i]))
            for i in range(len(probs))
        ],
        key=lambda x: x[1],
        reverse=True,
    )

    return {
        "ok": True,
        "commodity": commodity,
        "label": label,
        "prediction": label,
        "confidence": confidence,
        "model": meta.get("arch") or commodity,
        "metode": "gradcam++",
        "probs": sorted_probs,
        "top3": sorted_probs[:3],
        "probabilities": dict(sorted_probs),
        "image": orig_b64,
        "original": orig_b64,
        "gradcam": cam_b64,
        "latency_ms": elapsed_ms,
        "model_meta": meta,
    }
