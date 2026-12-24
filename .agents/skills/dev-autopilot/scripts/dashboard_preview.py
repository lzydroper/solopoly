#!/usr/bin/env python3
"""Standalone Mission Control Dashboard preview server for Dev Autopilot V2.0.

Run anytime to view live or last-run state across runs:
  python .agents/skills/dev-autopilot/scripts/dashboard_preview.py [port] [project_slug]
"""

import json
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_RUNTIME = Path(tempfile.gettempdir()) / "antigravity-autopilot"
HTML_PATH = Path(__file__).resolve().parent.parent / "assets" / "dashboard.html"


def find_runtime_dir(slug=None):
    if slug:
        d = BASE_RUNTIME / slug
        d.mkdir(parents=True, exist_ok=True)
        return d
    latest_ptr = BASE_RUNTIME / "latest.json"
    if latest_ptr.exists():
        try:
            info = json.loads(latest_ptr.read_text(encoding="utf-8"))
            p = Path(info["runtime_dir"])
            if p.exists():
                return p
        except Exception:
            pass
    if BASE_RUNTIME.exists():
        candidates = sorted(
            [p for p in BASE_RUNTIME.iterdir() if p.is_dir() and (p / "state.json").exists()],
            key=lambda p: (p / "state.json").stat().st_mtime,
            reverse=True,
        )
        if candidates:
            return candidates[0]
    BASE_RUNTIME.mkdir(parents=True, exist_ok=True)
    return BASE_RUNTIME


def make_handler(slug=None):
    html_bytes = HTML_PATH.read_bytes() if HTML_PATH.exists() else b"<h1>Dashboard HTML missing</h1>"

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, body, ctype="application/json; charset=utf-8"):
            raw = body if isinstance(body, bytes) else body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path in ("/", "/index.html"):
                return self._send(200, html_bytes, "text/html; charset=utf-8")
            if self.path.startswith("/api/state"):
                rdir = find_runtime_dir(slug)
                sp = rdir / "state.json"
                if sp.exists():
                    try:
                        data = json.loads(sp.read_text(encoding="utf-8"))
                        data["pause_requested"] = (rdir / "pause.flag").exists()
                        return self._send(200, json.dumps(data, ensure_ascii=False))
                    except Exception as exc:
                        return self._send(500, json.dumps({"error": str(exc)}))
                return self._send(200, json.dumps({"status": "idle", "project": "Waiting for run", "logs": []}))
            return self._send(404, json.dumps({"error": "not found"}))

        def do_POST(self):
            rdir = find_runtime_dir(slug)
            flag = rdir / "pause.flag"
            if self.path == "/api/pause":
                flag.write_text("paused\n", encoding="utf-8")
                return self._send(200, json.dumps({"pause_requested": True}))
            if self.path == "/api/resume":
                if flag.exists():
                    flag.unlink()
                return self._send(200, json.dumps({"pause_requested": False}))
            return self._send(404, json.dumps({"error": "not found"}))

        def log_message(self, *args):
            pass

    return Handler


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4399
    slug = sys.argv[2] if len(sys.argv) > 2 else None
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(slug))
    print(f"Autopilot Mission Control running at http://127.0.0.1:{port} (runtime: {BASE_RUNTIME})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.shutdown()
        srv.server_close()


if __name__ == "__main__":
    main()
