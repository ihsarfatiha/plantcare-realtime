"""Server lokal untuk PlantCare AI Realtime.

- Menyajikan berkas statis dari folder ini (index.html, app.js, vendor/, models/).
- Meneruskan /api/* ke server Flask utama di http://127.0.0.1:8000 agar
  analisis detail Grad-CAM++ memakai model dan kode yang sama.

Jalankan:
    python serve.py

Lalu buka http://127.0.0.1:8011
"""

from __future__ import annotations

import mimetypes
import os
import urllib.error
import urllib.request
from pathlib import Path

from flask import Flask, Response, jsonify, request, send_from_directory

BASE = Path(__file__).resolve().parent
BACKEND = os.environ.get("PLANTCARE_BACKEND", "http://127.0.0.1:8000").rstrip("/")
PORT = int(os.environ.get("PORT", "8011"))

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".tflite")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/json", ".json")

app = Flask(__name__, static_folder=None)


@app.after_request
def pasang_header(resp: Response) -> Response:
    # Diperlukan bila WASM memakai SharedArrayBuffer (mode multi-thread).
    resp.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    resp.headers.setdefault("Cross-Origin-Embedder-Policy", "require-corp")

    jalur = request.path
    if jalur.startswith(("/vendor/", "/models/")):
        resp.headers.setdefault("Cache-Control", "public, max-age=3600")
    else:
        resp.headers.setdefault("Cache-Control", "no-store")
    return resp


@app.get("/")
def beranda() -> Response:
    return send_from_directory(BASE, "index.html")


@app.route("/api/<path:jalur>", methods=["GET", "POST"])
def proksi(jalur: str) -> Response:
    url = f"{BACKEND}/api/{jalur}"
    data = request.get_data() if request.method == "POST" else None

    headers: dict[str, str] = {}
    if request.content_type:
        headers["Content-Type"] = request.content_type

    req = urllib.request.Request(url, data=data, headers=headers, method=request.method)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            isi = r.read()
            return Response(
                isi,
                status=r.status,
                content_type=r.headers.get("Content-Type", "application/json"),
            )
    except urllib.error.HTTPError as exc:
        return Response(
            exc.read(),
            status=exc.code,
            content_type=exc.headers.get("Content-Type", "application/json"),
        )
    except Exception:
        return jsonify({
            "error": "Server analisis belum berjalan. Jalankan `python app.py` "
                     "di folder web/web, lalu coba lagi."
        }), 502


@app.get("/<path:nama>")
def berkas_statik(nama: str) -> Response:
    if nama.startswith("api/"):
        return jsonify({"error": "tidak ditemukan"}), 404
    return send_from_directory(BASE, nama)


if __name__ == "__main__":
    print(f"Realtime     : http://127.0.0.1:{PORT}")
    print(f"Backend detail: {BACKEND}")
    app.run(host="127.0.0.1", port=PORT, debug=False, threaded=True)
