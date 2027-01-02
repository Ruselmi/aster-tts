#!/usr/bin/env python3
"""Server PWA Aster TTS: sajikan app/ + cadangan online POST /api/edge-tts.

Jalankan:  python3 app/server.py            (default 127.0.0.1:8899)
Endpoint /api/edge-tts memakai mesin edge dari mcp/engine.py (butuh paket
edge-tts di env Python yang sama). Tanpa paket itu endpoint menjawab 501
dengan pesan jelas, dan PWA tetap memakai model lokal.
"""
import http.server
import json
import sys
import tempfile
from pathlib import Path

APP = Path(__file__).resolve().parent
sys.path.insert(0, str(APP.parent / "mcp"))

DEFAULT_PORT = 8899


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(APP), **kwargs)

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path.split("?")[0] != "/api/edge-tts":
            return self._json(404, {"error": "tidak ada"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            data = json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, json.JSONDecodeError):
            return self._json(400, {"error": "JSON tidak valid"})
        text = str(data.get("text") or "").strip()
        if not text:
            return self._json(400, {"error": "text kosong"})
        try:
            from engine import AsterTTS
        except Exception as e:  # engine.py/numpy/onnxruntime belum siap
            return self._json(501, {"error": f"engine AsterTTS tidak bisa dimuat: {e}"})
        if not AsterTTS().status()["edge_tts_available"]:
            return self._json(501, {"error": "paket edge-tts belum terpasang di Python ini"})
        speed = float(data.get("speed") or 1.0)
        voice = str(data.get("voice") or "").strip()
        if voice[:1].upper() in ("F", "M"):
            voice = voice[:1].upper() + "1"  # F1/M1: dipakai engine untuk memilih gender
        else:
            voice = ""  # nina/omar/default bukan nama suara edge
        try:
            with tempfile.TemporaryDirectory() as td:
                result = AsterTTS().synthesize(
                    text, engine="edge", voice=voice or None,
                    lang=str(data.get("lang") or data.get("language") or "id"),
                    speed=min(2.0, max(0.5, speed)),
                    out_path=str(Path(td) / "edge.wav"))
                audio = Path(result["path"]).read_bytes()
                ctype = "audio/mpeg" if result["path"].lower().endswith(".mp3") else "audio/wav"
        except Exception as e:
            return self._json(502, {"error": str(e)})
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(audio)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(audio)

    def log_message(self, fmt, *args):
        sys.stderr.write("[aster-tts] %s - %s\n" % (self.address_string(), fmt % args))


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    with http.server.ThreadingHTTPServer((host, port), Handler) as srv:
        print(f"Aster TTS PWA http://{host}:{port}/  (cadangan: POST /api/edge-tts)")
        srv.serve_forever()


if __name__ == "__main__":
    main()
