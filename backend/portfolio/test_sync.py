from unittest.mock import MagicMock, patch

from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from .models import Printer, PrintJob, Spool


def moonraker_history(jobs_by_host):
    """Stand-in for requests.get that serves /server/history/list per host."""

    def get(url, **kwargs):
        host = url.split("//", 1)[1].split(":", 1)[0]
        response = MagicMock(status_code=200, text="")
        response.json.return_value = {"result": {"jobs": jobs_by_host[host]}}
        return response

    return get


def job(filename, start_time, duration, status="completed"):
    # Every Moonraker starts counting at 000001
    return {
        "job_id": "000001",
        "filename": filename,
        "start_time": start_time,
        "end_time": start_time + duration,
        "print_duration": duration,
        "filament_used": 0,
        "status": status,
    }


class MultiPrinterSyncTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.voron = Printer.objects.create(name="Voron", brand="Voron", model="2.4", moonraker_host="10.0.0.1")
        self.ender = Printer.objects.create(name="Ender", brand="Creality", model="3", moonraker_host="10.0.0.2")
        self.history = {
            "10.0.0.1": [job("benchy.gcode", 1_700_000_000, 3600)],
            "10.0.0.2": [job("vase.gcode", 1_700_100_000, 600, status="cancelled")],
        }

    def sync(self, printer):
        with patch("portfolio.views.requests.get", side_effect=moonraker_history(self.history)):
            response = self.client.post(f"/api/printers/{printer.id}/sync_history/")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def test_same_job_id_on_two_printers_imports_both(self):
        self.assertEqual(self.sync(self.voron)["imported_count"], 1)
        self.assertEqual(self.sync(self.ender)["imported_count"], 1)

        voron_job = PrintJob.objects.get(printer=self.voron)
        ender_job = PrintJob.objects.get(printer=self.ender)
        self.assertEqual((voron_job.filename, voron_job.outcome, voron_job.print_time_seconds),
                         ("benchy.gcode", "SUCCESS", 3600))
        self.assertEqual((ender_job.filename, ender_job.outcome, ender_job.print_time_seconds),
                         ("vase.gcode", "ABORTED", 600))

    def test_resync_does_not_duplicate(self):
        self.sync(self.voron)
        self.assertEqual(self.sync(self.voron)["imported_count"], 0)
        self.assertEqual(PrintJob.objects.filter(printer=self.voron).count(), 1)

    def test_a_sync_records_when_it_ran(self):
        self.assertIsNone(self.client.get(f"/api/printers/{self.voron.id}/").data["last_synced_at"])
        self.sync(self.voron)
        self.assertIsNotNone(self.client.get(f"/api/printers/{self.voron.id}/").data["last_synced_at"])
        self.assertIsNone(self.client.get(f"/api/printers/{self.ender.id}/").data["last_synced_at"])

    def test_imports_history_beyond_one_page(self):
        history = [dict(job(f"part{i}.gcode", 1_700_000_000 + i, 60), job_id=f"{i:06}") for i in range(1, 251)]
        requested = []

        def get(url, params=None, **kwargs):
            requested.append(params)
            response = MagicMock(status_code=200, text="")
            if "/server/history/list" in url:
                start, limit = params["start"], params["limit"]
                response.json.return_value = {"result": {"jobs": history[start:start + limit]}}
            return response

        with patch("portfolio.views.requests.get", side_effect=get):
            response = self.client.post(f"/api/printers/{self.voron.id}/sync_history/")
        self.assertEqual(response.data["imported_count"], 250)
        self.assertEqual(PrintJob.objects.filter(printer=self.voron).count(), 250)

    def test_resync_does_not_reread_settled_jobs(self):
        self.history["10.0.0.1"][0]["metadata"] = {"size": 1000}
        self.sync(self.voron)
        # Its filament is measured and on a spool: nothing on the printer can change it any more
        job = PrintJob.objects.get(printer=self.voron)
        job.spool_items.create(spool=Spool.objects.create(material="PLA", color_hex="#FFFFFF"), material_used_g=12)

        requested = []
        get = moonraker_history(self.history)
        with patch("portfolio.views.requests.get", side_effect=lambda url, **kw: requested.append(url) or get(url, **kw)):
            self.client.post(f"/api/printers/{self.voron.id}/sync_history/")
        self.assertFalse([url for url in requested if "/server/files/gcodes/" in url])

    def test_a_port_typed_into_the_host_is_used(self):
        printer = Printer(moonraker_host="10.0.0.1:7125")
        self.assertEqual(printer.moonraker_url, "http://10.0.0.1:7125")
        printer.moonraker_host = "10.0.0.1"
        self.assertEqual(printer.moonraker_url, "http://10.0.0.1:7125")
        # Not a port: left for requests to turn down, which the views report as a 400
        printer.moonraker_host = "printer.local:abc"
        self.assertEqual(printer.moonraker_url, "http://printer.local:abc:7125")

    def test_a_job_whose_file_was_unreadable_is_read_again(self):
        self.history["10.0.0.1"][0]["metadata"] = {"size": 1000}
        self.history["10.0.0.1"][0]["filament_used"] = 500
        self.voron.mounted_spool = Spool.objects.create(material="PLA", color_hex="#FFFFFF")
        self.voron.save()
        self.sync(self.voron)  # the G-code read fails: the mounted spool stands in
        self.assertFalse(PrintJob.objects.get(printer=self.voron).needs_spool)

        requested = []
        get = moonraker_history(self.history)
        with patch("portfolio.views.requests.get", side_effect=lambda url, **kw: requested.append(url) or get(url, **kw)):
            self.client.post(f"/api/printers/{self.voron.id}/sync_history/")
        self.assertTrue([url for url in requested if "/server/files/gcodes/" in url])

    def test_a_printer_that_ignores_start_is_read_once(self):
        history = [dict(job(f"part{i}.gcode", 1_700_000_000 + i, 60), job_id=f"{i:06}") for i in range(1, 101)]

        def get(url, **kwargs):
            response = MagicMock(status_code=200, text="")
            response.json.return_value = {"result": {"jobs": history}}
            return response

        with patch("portfolio.views.requests.get", side_effect=get):
            response = self.client.post(f"/api/printers/{self.voron.id}/sync_history/")
        self.assertEqual(response.data["imported_count"], 100)

    def test_a_failed_sync_records_nothing(self):
        failing = MagicMock(status_code=500, text="down")
        with patch("portfolio.views.requests.get", return_value=failing):
            self.client.post(f"/api/printers/{self.voron.id}/sync_history/")
        self.voron.refresh_from_db()
        self.assertIsNone(self.voron.last_synced_at)


class UnfinishedJobSyncTests(APITestCase):
    """Moonraker leaves a job "in_progress" while it prints, and for good when the printer
    loses power mid-print."""

    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(name="K1", brand="Creality", model="K1", moonraker_host="10.0.0.1")
        self.state = "standby"
        self.history = [
            dict(job("shelf.gcode", 1_700_000_000, 0, status="in_progress"), job_id="000058", end_time=None),
            dict(job("benchy.gcode", 1_700_100_000, 3600), job_id="000059"),
        ]

    def get(self, url, **kwargs):
        response = MagicMock(status_code=200, text="")
        if "/server/history/list" in url:
            response.json.return_value = {"result": {"jobs": self.history}}
        else:
            response.json.return_value = {"result": {"status": {"print_stats": {"state": self.state, "filename": "shelf.gcode"}}}}
        return response

    def sync(self):
        with patch("portfolio.views.requests.get", side_effect=self.get):
            response = self.client.post(f"/api/printers/{self.printer.id}/sync_history/")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def outcomes(self):
        return dict(PrintJob.objects.values_list("moonraker_job_id", "outcome"))

    def test_a_job_cut_off_before_using_filament_is_not_a_failure(self):
        # An earlier sync imported it as a failure
        PrintJob.objects.create(title="Shelf", filename="shelf.gcode", printer=self.printer,
                                moonraker_job_id="000058", outcome="FAILURE")
        self.sync()
        self.assertEqual(self.outcomes(), {"000059": "SUCCESS"})

    def test_a_job_cut_off_after_using_filament_failed(self):
        self.history[0]["filament_used"] = 1200
        self.sync()
        self.assertEqual(self.outcomes(), {"000058": "FAILURE", "000059": "SUCCESS"})

    def test_the_print_under_way_is_imported_once_it_ends(self):
        self.state = "printing"
        self.history[0]["filament_used"] = 1200
        self.sync()
        self.assertEqual(self.outcomes(), {"000059": "SUCCESS"})

        self.state = "complete"
        self.history[0].update(status="completed", end_time=1_700_003_600)
        self.sync()
        self.assertEqual(self.outcomes(), {"000058": "SUCCESS", "000059": "SUCCESS"})
