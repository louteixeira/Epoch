"""Run Epoch with waitress, on this machine only. Works on any OS without Docker,
and is what the installed app runs (frozen by PyInstaller, see epoch-server.spec).

    uv run python serve.py --port 8000 --data-dir ./data
"""

import _thread
import argparse
import logging
import os
import signal
import socket
import sys
import threading
from logging.handlers import RotatingFileHandler
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Run the Epoch server on 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--data-dir", type=Path, help="where the database, uploads and logs go")
    parser.add_argument(
        "--stop-port",
        type=int,
        help="stop once the connection to this local port closes: the app holds it open, so the server ends with the app even if it crashes",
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
    from portfolio import printer_watch

    # Prints that end are synced while this runs; nothing is polled (see printer_watch)
    printer_watch.start()

    if args.stop_port:
        # Started in the background, Ctrl+C can be ignored, which would also ignore the one below
        signal.signal(signal.SIGINT, signal.default_int_handler)
        app = socket.create_connection(("127.0.0.1", args.stop_port))
        threading.Thread(target=stop_when_closed, args=(app,), daemon=True).start()

    logging.getLogger(__name__).info("Serving on http://127.0.0.1:%s/", args.port)
    # Never 0.0.0.0: only this machine should reach it
    serve(application, host="127.0.0.1", port=args.port, threads=8)
    logging.getLogger(__name__).info("Stopped")


def stop_when_closed(app: socket.socket):
    """Waits for the app to close its end, which the OS also does when the app crashes, then stops
    waitress as Ctrl+C would: it finishes the requests under way (for up to 5 s) and serve()
    returns. A socket, not stdin: on Windows a thread reading a pipe stalls the requests."""
    try:
        while app.recv(1024):
            pass
    except OSError:
        # The app never accepts the connection, so closing its port resets it
        pass
    _thread.interrupt_main()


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
