"""Server lokal untuk PlantCare AI Realtime.

- Menyajikan berkas statis dari folder ini (index.html, app.js, vendor/, models/).
- Meneruskan /api/* ke server Flask utama di http://127.0.0.1:8000 agar
  analisis detail memakai model dan kode yang sama.

Jalankan:
    python serve.py

Lalu buka http://127.0.0.1:8011

Catatan keamanan
----------------
Server ini hanya untuk lokal (default 127.0.0.1). Jangan bind ke 0.0.0.0
tanpa reverse proxy, autentikasi, dan HTTPS. Hanya berkas antarmuka yang
di-allowlist yang disajikan; kode sumber, README, .git, dan __pycache__
tidak pernah dikirim ke peramban.

Header COOP/COEP dipasang karena TFLite WASM dapat memakai SharedArrayBuffer
untuk inferensi multi-thread. `Cross-Origin-Embedder-Policy: require-corp`
mengharuskan setiap sumber daya lintas-origin memiliki header CORP; semua
aset di sini berasal dari origin yang sama sehingga aman.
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
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8011"))
MAKS_MB = int(os.environ.get("PLANTCARE_MAX_MB", "8"))
# Transport diberi kelonggaran 1 MB untuk overhead multipart; backend tetap
# menolak berkas yang isinya melebihi MAKS_MB.
BATAS_TRANSPORT = (MAKS_MB + 1) * 1024 * 1024

# Hanya berkas ini yang boleh disajikan dari akar folder.
STATIC_FILES = {"index.html", "app.js", "styles.css", "bench.html", "bench.js"}

# Folder yang boleh disajikan, beserta ekstensi yang diizinkan.
STATIC_DIRS = {
    "assets": {".png"},
    "vendor": {".js", ".wasm", ".json", ".txt"},
    "models": {".tflite", ".json"},
}

API_GET = {"health", "models"}
API_POST = {"predict"}

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".tflite")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("application/json", ".json")

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = BATAS_TRANSPORT


def _berkas_diizinkan(nama: str) -> bool:
    """True hanya untuk berkas antarmuka yang dikenal, tanpa path aneh."""
    nama = nama.replace("\\", "/").lstrip("/")
    if not nama or ".." in nama.split("/") or nama.startswith("."):
        return False

    bagian = [p for p in nama.split("/") if p]
    if not bagian or any(p.startswith(".") for p in bagian):
        return False

    if len(bagian) == 1:
        return bagian[0] in STATIC_FILES

    folder = bagian[0]
    if folder not in STATIC_DIRS:
        return False
    if len(bagian) < 2:
        return False
    return Path(bagian[-1]).suffix.lower() in STATIC_DIRS[folder]


@app.after_request
def pasang_header(resp: Response) -> Response:
    # COOP/COEP diperlukan bila WASM memakai SharedArrayBuffer (multi-thread).
    resp.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    resp.headers["Cross-Origin-Embedder-Policy"] = "require-corp"
    resp.headers["Cross-Origin-Resource-Policy"] = "same-origin"

    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["X-Frame-Options"] = "DENY"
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

    jalur = request.path
    if jalur.startswith(("/vendor/", "/models/")):
        resp.headers["Cache-Control"] = "public, max-age=3600"
    else:
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/")
def beranda() -> Response:
    return send_from_directory(BASE, "index.html")


@app.route("/api/<path:jalur>", methods=["GET", "POST"])
def proksi(jalur: str) -> Response:
    jalur = jalur.strip("/")
    if "/" in jalur:
        return jsonify({"error": "endpoint tidak ditemukan"}), 404

    if request.method == "GET" and jalur not in API_GET:
        return jsonify({"error": "endpoint tidak ditemukan"}), 404
    if request.method == "POST" and jalur not in API_POST:
        return jsonify({"error": "endpoint tidak ditemukan"}), 404

    panjang = request.content_length or 0
    if panjang > BATAS_TRANSPORT:
        return jsonify({"error": f"Ukuran unggahan melebihi {MAKS_MB} MB."}), 413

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
                     "di folder website/plantcare-realtime/web, lalu coba lagi."
        }), 502


@app.get("/<path:nama>")
def berkas_statik(nama: str) -> Response:
    if not _berkas_diizinkan(nama):
        return jsonify({"error": "tidak ditemukan"}), 404
    return send_from_directory(BASE, nama, conditional=True)


@app.errorhandler(413)
def terlalu_besar(_):
    return jsonify({"error": f"Ukuran unggahan melebihi {MAKS_MB} MB."}), 413


if __name__ == "__main__":
    print(f"Realtime      : http://{HOST}:{PORT}")
    print(f"Backend detail: {BACKEND}")
    if HOST not in ("127.0.0.1", "localhost", "::1"):
        print("PERINGATAN: server terbuka ke jaringan. Gunakan reverse proxy + HTTPS.")
    app.run(host=HOST, port=PORT, debug=False, threaded=True)
