import json
from unittest.mock import MagicMock, patch

from django.test import TestCase

from . import printer_watch
from .models import Printer, PrintJob
from .test_sync import job, moonraker_history


def notification(method, *params):
    return json.dumps({"jsonrpc": "2.0", "method": method, "params": list(params)})


# What Moonraker sends when a job starts and when it ends (moonraker/components/history.py)
STARTED = notification("notify_history_changed", {"action": "added", "job": {"job_id": "000002", "status": "in_progress"}})
FINISHED = notification("notify_history_changed", {"action": "finished", "job": {"job_id": "000002", "status": "completed"}})
STATUS = notification("notify_status_update", {"print_stats": {"state": "printing"}}, 1700000000.0)


class PrintEndedTests(TestCase):
    def test_only_a_finished_job_counts(self):
        self.assertTrue(printer_watch.print_ended(FINISHED))
        self.assertFalse(printer_watch.print_ended(STARTED))
        self.assertFalse(printer_watch.print_ended(STATUS))
        self.assertFalse(printer_watch.print_ended('{"jsonrpc": "2.0", "result": "ok", "id": 1}'))
        self.assertFalse(printer_watch.print_ended("not json"))

    def test_websocket_url_follows_the_printer_address(self):
        self.assertEqual(printer_watch.ws_url(Printer(moonraker_host="10.0.0.1")), "ws://10.0.0.1:7125/websocket")
        self.assertEqual(printer_watch.ws_url(Printer(moonraker_host="https://printer.local")), "wss://printer.local:7125/websocket")


class ListenTests(TestCase):
    def setUp(self):
        self.printer = Printer.objects.create(name="K1", brand="Creality", model="K1", moonraker_host="10.0.0.1")
        self.url = printer_watch.ws_url(self.printer)
        printer_watch._urls[self.printer.id] = self.url
        self.addCleanup(printer_watch._urls.clear)

    def listen(self, *messages):
        connection = MagicMock()
        # The printer closing the connection reads as an empty message
        connection.recv.side_effect = [*messages, ""]
        history = {"10.0.0.1": [job("benchy.gcode", 1_700_000_000, 3600)]}
        with patch("portfolio.printer_watch.websocket.create_connection", return_value=connection), \
             patch("portfolio.views.requests.get", side_effect=moonraker_history(history)) as get, \
             patch("portfolio.printer_watch.close_old_connections"):
            printer_watch.listen(self.printer.id, self.url)
        connection.close.assert_called_once()
        return get

    def test_a_print_that_ends_is_synced(self):
        self.listen(STARTED, STATUS, FINISHED)
        self.assertEqual(PrintJob.objects.get(printer=self.printer).filename, "benchy.gcode")
        self.printer.refresh_from_db()
        self.assertIsNotNone(self.printer.last_synced_at)

    def test_nothing_is_read_from_the_printer_until_a_print_ends(self):
        get = self.listen(STARTED, STATUS, STATUS)
        get.assert_not_called()
        self.assertFalse(PrintJob.objects.exists())
