"""Syncs a printer's history when a print on it ends, while the desktop app runs.

Each printer gets one thread holding Moonraker's websocket open. Moonraker announces a job
that ends with `notify_history_changed` ({"action": "finished"}), and that is the only time
the thread does any work: no polling of the printer's state. A printer that's off is dialled
again every couple of minutes. The threads are daemons, so they end with the server, which
ends with the app (see serve.py). Only serve.py starts them: the Docker server doesn't watch.
"""

import json
import logging
import threading
import time

import websocket
from django.db import close_old_connections
from django.db.models.signals import post_delete, post_save

log = logging.getLogger(__name__)

# How long to wait before dialling a printer that's off or dropped the connection again
RETRY_AFTER_S = (5, 30, 120)
# Silent this long, the connection is pinged (and a changed address noticed); silent for
# two of these, it's dropped and dialled again
QUIET_S = 60

# Printer id -> the websocket URL its thread should hold; a thread whose id is gone stops
_urls = {}
_lock = threading.Lock()
_enabled = False


def start():
    """Watches every printer that has a Moonraker host, and those added or changed later."""
    global _enabled
    from .models import Printer

    _enabled = True
    post_save.connect(lambda instance, **kwargs: watch(instance), sender=Printer, weak=False)
    post_delete.connect(lambda instance, **kwargs: forget(instance.id), sender=Printer, weak=False)
    for printer in Printer.objects.exclude(moonraker_host=""):
        watch(printer)


def watch(printer):
    """Watches `printer` at its current address; without one, stops watching it."""
    if not _enabled:
        return
    if not printer.moonraker_host:
        forget(printer.id)
        return
    with _lock:
        running = printer.id in _urls
        _urls[printer.id] = ws_url(printer)
    if not running:
        threading.Thread(target=_run, args=(printer.id,), name=f"watch-printer-{printer.id}", daemon=True).start()


def forget(printer_id):
    with _lock:
        _urls.pop(printer_id, None)


def ws_url(printer):
    return printer.moonraker_url.replace("http", "ws", 1) + "/websocket"


def print_ended(message):
    """Whether a websocket message from Moonraker says a job just ended (done, cancelled or failed)."""
    try:
        data = json.loads(message)
    except (TypeError, ValueError):
        return False
    if not isinstance(data, dict) or data.get("method") != "notify_history_changed":
        return False
    return any(isinstance(p, dict) and p.get("action") == "finished" for p in data.get("params") or [])


def sync(printer_id):
    from .models import Printer
    from .views import PrinterViewSet

    close_old_connections()
    try:
        printer = Printer.objects.filter(id=printer_id).first()
        if printer:
            response = PrinterViewSet.sync_printer_history(printer)
            log.info("A print ended on %s; synced: %s", printer.name, response.data.get("message"))
    except Exception:
        log.exception("Syncing printer %s after a print failed", printer_id)
    finally:
        close_old_connections()


def _run(printer_id):
    failures = 0
    while url := _urls.get(printer_id):
        try:
            listen(printer_id, url)
            failures = 0
        except (OSError, websocket.WebSocketException) as error:
            log.debug("Watching printer %s: %s", printer_id, error)
            failures += 1
        if _urls.get(printer_id) == url:
            time.sleep(RETRY_AFTER_S[min(failures, len(RETRY_AFTER_S) - 1)])


def listen(printer_id, url):
    """Holds the websocket at `url` until it closes or the printer's address changes,
    syncing whenever a print ends."""
    # No Origin header: Moonraker would check it against its allowed web origins
    connection = websocket.create_connection(url, timeout=QUIET_S, suppress_origin=True)
    log.info("Watching %s for prints that end", url)
    silent = False
    try:
        while _urls.get(printer_id) == url:
            try:
                message = connection.recv()
            except websocket.WebSocketTimeoutException:
                if silent:
                    raise
                silent = True
                connection.ping()
                continue
            silent = False
            if not message:
                return
            if print_ended(message):
                sync(printer_id)
    finally:
        connection.close()
