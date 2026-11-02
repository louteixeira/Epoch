"""Run Epoch with waitress, on this machine only. Works on any OS without Docker,
and is what the installed app runs (frozen by PyInstaller, see epoch-server.spec).

    uv run python serve.py --port 8000 --data-dir ./data
"""

import argparse
import logging
import os
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description="Run the Epoch server on 127.0.0.1.")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--data-dir", type=Path, help="where the database, uploads and logs go")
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

    logging.getLogger(__name__).info("Serving on http://127.0.0.1:%s/", args.port)
    # Never 0.0.0.0: only this machine should reach it
    serve(application, host="127.0.0.1", port=args.port, threads=8)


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
