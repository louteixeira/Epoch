"""A fake Moonraker to run Epoch against when no printer is at hand. Standard library only.

    python scripts/fake_moonraker.py                      # idle printer on 127.0.0.1:7125
    python scripts/fake_moonraker.py --state printing --progress 0.4 --finish-after 30 --cfs

It answers the endpoints Epoch reads (see docs/printers.md):
  GET /server/info, /printer/info           connection test and discovery
  GET /server/history/list?limit&start      one completed job per fixture G-code (--jobs repeats them),
                                            plus the current one while printing, paged like Moonraker
  GET /server/files/list, /server/files/metadata?filename=
  GET /server/files/gcodes/<file>           Range reads; .thumbs/ previews too
  GET /printer/objects/query?...            print_stats, display_status, virtual_sdcard, box (--cfs)
  GET /server/webcams/list                  no cameras
  /websocket                                sends notify_history_changed when the print finishes

Files come from <fixtures>/gcodes (default: scripts/fake_moonraker_fixtures/gcodes), whose sample
G-code carries a preview picture and Creality Print filament comments, so sync, spool detection and
thumbnails all have something to read. Add a printer in Epoch with host 127.0.0.1 and this port.
"""

import argparse
import base64
import hashlib
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

FIXTURES = Path(__file__).resolve().parent / "fake_moonraker_fixtures"
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

# What a Creality Hi with one CFS reported: PETG white in T1A, PLA terracotta in T1C
CFS_BOX = {
    "same_material": [["000003", "0FFFFFF", ["T1A"], "PETG"], ["", "", ["T1B", "T1D"], ""],
                      ["000001", "0BA552A", ["T1C"], "PLA"]],
    "T1": {"state": "connect", "color_value": ["0FFFFFF", "", "0BA552A", ""],
           "material_type": ["000003", "", "000001", ""]},
    "T2": {"state": "None", "color_value": ["-1"] * 4, "material_type": ["-1"] * 4},
}


class Printer:
    """The printer's state; the handler reads it, --finish-after changes it."""

    def __init__(self, args):
        self.args = args
        self.gcodes = args.fixtures / "gcodes"
        self.files = sorted(p.name for p in self.gcodes.glob("*.gcode"))
        if not self.files:
            raise SystemExit(f"No .gcode files in {self.gcodes}")
        self.state = args.state
        self.current = args.file or self.files[0]
        self.started = time.time() - args.elapsed
        self.history = [self.job(f"{i + 1:06X}", self.files[i % len(self.files)], 1_700_000_000 + i * 7200)
                        for i in range(args.jobs or len(self.files))]
        self.sockets = []
        self.lock = threading.Lock()

    def job(self, job_id, filename, start, status="completed", duration=1800):
        path = self.gcodes / filename
        text = path.read_text(errors="replace") if path.exists() else ""
        # The length the printer measured: the slicer's, added up over the filaments
        mm = re.search(r"^; filament used \[mm\] = (.+)$", text, re.M)
        mm = sum(float(n) for n in re.findall(r"[\d.]+", mm[1])) if mm else 0.0
        return {
            "job_id": job_id, "filename": filename, "status": status,
            "start_time": start, "end_time": None if status == "in_progress" else start + duration,
            "print_duration": duration, "total_duration": duration,
            "filament_used": 0.0 if status == "in_progress" else mm,
            "metadata": self.metadata(filename),
        }

    def metadata(self, filename):
        path = self.gcodes / filename
        if not path.is_file():
            return {}
        head = path.read_bytes()[:512 * 1024]
        start = head.find(b"\nG")
        thumbs = sorted((self.gcodes / ".thumbs").glob(f"{path.stem}-*.png"))
        return {
            "filename": filename, "size": path.stat().st_size, "modified": path.stat().st_mtime,
            "slicer": "CrealityPrint", "gcode_start_byte": start + 1 if start >= 0 else 0,
            "thumbnails": [{"width": int(w), "height": int(h), "size": t.stat().st_size,
                            "relative_path": f".thumbs/{t.name}"}
                           for t in thumbs for w, h in [t.stem.rsplit("-", 1)[1].split("x")]],
        }

    def jobs(self):
        """Newest first, like Moonraker; the current print is listed in progress."""
        jobs = list(self.history)
        if self.state in ("printing", "paused"):
            jobs.append(self.job(f"{len(self.history) + 1:06X}", self.current, int(self.started), "in_progress"))
        return jobs[::-1]

    def progress(self):
        if self.state == "standby":
            return 0.0
        if self.state == "complete":
            return 1.0
        return self.args.progress

    def status(self, objects):
        elapsed = time.time() - self.started if self.state in ("printing", "paused") else 0
        known = {
            "print_stats": {"state": self.state, "filename": "" if self.state == "standby" else self.current,
                            "print_duration": elapsed, "total_duration": elapsed,
                            "info": {"current_layer": round(120 * self.progress()), "total_layer": 120}},
            "display_status": {"progress": self.progress(), "message": None},
            "virtual_sdcard": {"progress": self.progress(), "is_active": self.state == "printing"},
        }
        if self.args.cfs:
            known["box"] = CFS_BOX
        return {name: known[name] for name in objects if name in known}

    def finish(self):
        """The print ends: it joins the history and websocket clients hear about it."""
        with self.lock:
            if self.state not in ("printing", "paused"):
                return
            job = self.job(f"{len(self.history) + 1:06X}", self.current, int(self.started),
                           duration=round(time.time() - self.started))
            self.history.append(job)
            self.state = "complete"
            message = json.dumps({"jsonrpc": "2.0", "method": "notify_history_changed",
                                  "params": [{"action": "finished", "job": job}]})
            for sock in list(self.sockets):
                try:
                    sock.sendall(ws_frame(message))
                except OSError:
                    self.sockets.remove(sock)
        print(f"Print finished: {job['filename']} ({len(self.sockets)} websocket client(s) told)", flush=True)


def ws_frame(text):
    data = text.encode()
    if len(data) < 126:
        return bytes([0x81, len(data)]) + data
    if len(data) < 65536:
        return bytes([0x81, 126]) + len(data).to_bytes(2, "big") + data
    return bytes([0x81, 127]) + len(data).to_bytes(8, "big") + data


class Handler(BaseHTTPRequestHandler):
    printer: Printer

    def log_message(self, fmt, *args):
        if not self.printer.args.quiet:
            super().log_message(fmt, *args)

    def send(self, body, code=200, ctype="application/json", headers=()):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def result(self, result):
        self.send({"result": result})

    def error(self, code, message):
        self.send({"error": {"code": code, "message": message}}, code)

    def do_GET(self):
        url = urlsplit(self.path)
        path, query = url.path, {k: v[0] for k, v in parse_qs(url.query, keep_blank_values=True).items()}
        printer = self.printer
        if path == "/websocket":
            return self.websocket()
        if path == "/server/info":
            return self.result({"klippy_connected": True, "klippy_state": "ready", "components": [],
                                "api_version": [1, 5, 0], "api_version_string": "1.5.0"})
        if path == "/printer/info":
            return self.result({"state": "ready", "state_message": "Printer is ready",
                                "hostname": printer.args.hostname, "software_version": "fake"})
        if path == "/server/history/list":
            jobs = printer.jobs()
            start, limit = int(query.get("start", 0)), int(query.get("limit", 50))
            return self.result({"count": len(jobs), "jobs": jobs[start:start + limit]})
        if path == "/server/files/list":
            return self.result([{"path": f, "modified": m["modified"], "size": m["size"], "permissions": "rw"}
                                for f in printer.files for m in [printer.metadata(f)]])
        if path == "/server/files/metadata":
            metadata = printer.metadata(query.get("filename", ""))
            return self.result(metadata) if metadata else self.error(404, "Metadata not available")
        if path.startswith("/server/files/gcodes/"):
            return self.file(unquote(path.removeprefix("/server/files/gcodes/")))
        if path == "/printer/objects/query":
            return self.result({"eventtime": time.monotonic(), "status": printer.status(query)})
        if path == "/server/webcams/list":
            return self.result({"webcams": []})
        self.error(404, "Not Found")

    def file(self, name):
        root = self.printer.gcodes.resolve()
        path = (root / name).resolve()
        if not path.is_file() or root not in path.parents:
            return self.error(404, f"File does not exist: {name}")
        data = path.read_bytes()
        ctype = "image/png" if path.suffix == ".png" else "text/plain"
        if m := re.match(r"bytes=(\d+)-(\d*)", self.headers.get("Range", "")):
            first, last = int(m[1]), min(int(m[2] or len(data) - 1), len(data) - 1)
            return self.send(data[first:last + 1], 206, ctype, [("Content-Range", f"bytes {first}-{last}/{len(data)}")])
        self.send(data, ctype=ctype)

    def websocket(self):
        key = self.headers.get("Sec-WebSocket-Key")
        if not key:
            return self.error(400, "Expected a websocket")
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.send_response(101)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", accept)
        self.end_headers()
        self.wfile.flush()
        sock = self.connection
        with self.printer.lock:
            self.printer.sockets.append(sock)
        # Answer pings, stop on close; anything else the client sends is ignored
        try:
            while header := sock.recv(2):
                opcode, length = header[0] & 0x0F, header[1] & 0x7F
                if length == 126:
                    length = int.from_bytes(sock.recv(2), "big")
                elif length == 127:
                    length = int.from_bytes(sock.recv(8), "big")
                mask = sock.recv(4) if header[1] & 0x80 else b"\0" * 4
                payload = bytes(b ^ mask[i % 4] for i, b in enumerate(sock.recv(length) if length else b""))
                if opcode == 0x8:
                    break
                if opcode == 0x9:
                    sock.sendall(bytes([0x8A, len(payload)]) + payload)
        except OSError:
            pass
        finally:
            with self.printer.lock:
                if sock in self.printer.sockets:
                    self.printer.sockets.remove(sock)
            self.close_connection = True


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=7125)
    parser.add_argument("--fixtures", type=Path, default=FIXTURES, help="folder holding gcodes/ (default: %(default)s)")
    parser.add_argument("--state", choices=["standby", "printing", "paused", "complete"], default="standby")
    parser.add_argument("--file", help="file being printed (default: the first fixture G-code)")
    parser.add_argument("--progress", type=float, default=0.4, help="0 to 1, while printing (default: %(default)s)")
    parser.add_argument("--elapsed", type=int, default=1800, help="seconds printed so far (default: %(default)s)")
    parser.add_argument("--jobs", type=int, help="history size, cycling through the fixture files (default: one each)")
    parser.add_argument("--cfs", action="store_true", help="report a Creality CFS with PETG in T1A and PLA in T1C")
    parser.add_argument("--finish-after", type=float, help="seconds until the current print finishes")
    parser.add_argument("--hostname", default="fake-moonraker", help="name /printer/info reports")
    parser.add_argument("--quiet", action="store_true", help="don't log requests")
    args = parser.parse_args()

    printer = Printer(args)
    Handler.printer = printer
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    server.daemon_threads = True
    if args.finish_after is not None:
        timer = threading.Timer(args.finish_after, printer.finish)
        timer.daemon = True
        timer.start()
    print(f"Fake Moonraker on http://{args.host}:{args.port}: {printer.state}, "
          f"{len(printer.history)} job(s) from {printer.gcodes}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
