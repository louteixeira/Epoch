"""Run Epoch with waitress, on this machine only. Works on any OS without Docker,
and is what the installed app runs (frozen by PyInstaller, see epoch-server.spec).

    uv run python serve.py --port 8000 --data-dir ./data
"""

import _thread
import argparse
import logging
import os
import signal
import sys
import threading
from logging.handlers import RotatingFileHandler
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Run the Epoch server on 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--data-dir", type=Path, help="where the database, uploads and logs go")
    parser.add_argument(
        "--stop-with-app",
        action="store_true",
        help="stop when the app that started it quits or crashes (see stop_with_app)",
    )
    args = parser.parse_args()

    if args.data_dir:
        os.environ["DATA_DIR"] = str(args.data_dir.resolve())
    if getattr(sys, "frozen", False):
        # The repo layout isn't there; the spec puts the collected static files and the UI's
        # index.html next to the code
        bundle = Path(sys._MEIPASS)
        os.environ.setdefault("STATIC_ROOT", str(bundle / "staticfiles"))
        os.environ.setdefault("FRONTEND_DIST", str(bundle / "frontend"))
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "epoch_project.settings")

    import django
    from django.conf import settings
    from django.core.management import call_command

    django.setup()
    log_to(Path(settings.DATA_DIR) / "logs" / "server.log")

    call_command("migrate", interactive=False, verbosity=0)

    from waitress import serve

    from epoch_project.wsgi import application

    if args.stop_with_app:
        # Started in the background, Ctrl+C can be ignored, which would also ignore the one below
        signal.signal(signal.SIGINT, signal.default_int_handler)
        threading.Thread(target=stop_with_app, daemon=True).start()

    logging.getLogger(__name__).info("Serving on http://127.0.0.1:%s/", args.port)
    # Never 0.0.0.0: only this machine should reach it
    serve(application, host="127.0.0.1", port=args.port, threads=8)
    logging.getLogger(__name__).info("Stopped")


def stop_with_app():
    """Waits for the app to let go, then stops waitress as Ctrl+C would: it finishes the requests
    under way (for up to 5 s) and serve() returns.

    On Linux and macOS the app holds stdin open, and the OS closes it if the app crashes. On
    Windows a thread blocked reading a pipe stalls the request threads, so the app sets a named
    event instead (shell/src-tauri/src/server.rs), and its process ending counts too."""
    if sys.platform == "win32":
        wait_for_windows_app()
    else:
        while sys.stdin.buffer.read(1024):
            pass
    _thread.interrupt_main()


def wait_for_windows_app():
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype = kernel32.OpenEventW.restype = wintypes.HANDLE
    kernel32.WaitForMultipleObjects.argtypes = (
        wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE), wintypes.BOOL, wintypes.DWORD,
    )
    synchronize, infinite = 0x00100000, 0xFFFFFFFF
    app = os.getppid()
    handles = [
        handle
        for handle in (
            kernel32.OpenProcess(synchronize, False, app),
            kernel32.OpenEventW(synchronize, False, f"Local\\EpochServerStop-{app}"),
        )
        if handle
    ]
    if not handles:
        logging.getLogger(__name__).warning("Can't watch the app (process %s); the server keeps running", app)
        threading.Event().wait()
    kernel32.WaitForMultipleObjects(len(handles), (wintypes.HANDLE * len(handles))(*handles), False, infinite)


def log_to(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    handlers = [RotatingFileHandler(path, maxBytes=1_000_000, backupCount=3, encoding="utf-8")]
    # Started without a console (as the installed app does), there's nowhere else to write
    if sys.stderr:
        handlers.append(logging.StreamHandler())
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=handlers,
    )


if __name__ == "__main__":
    main()
