from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Printer, PrintJob, PrintJobSpool, Spool
from .test_sync import job, moonraker_history


class FailureStatsTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        # 1 kWh an hour at €0.50, and a €20 kilogram of each material
        self.voron = Printer.objects.create(name="Voron", power_rating_watts=1000, electricity_cost_per_kwh=0.5)
        self.ender = Printer.objects.create(name="Ender", power_rating_watts=1000, electricity_cost_per_kwh=0.5)
        self.pla = Spool.objects.create(material="PLA", price=20, initial_weight_grams=1000)
        self.petg = Spool.objects.create(material="PETG", price=20, initial_weight_grams=1000)
        self.now = timezone.now()

    def add(self, printer, spool, grams, outcome="SUCCESS", rating=None, days_ago=0):
        job = PrintJob.objects.create(
            title=f"{spool.material} {outcome} {rating}", filename="x.gcode", printer=printer, outcome=outcome,
            rating=rating, print_time_seconds=3600, material_used_g=grams,
            started_at=self.now - timedelta(days=days_ago), ended_at=self.now - timedelta(days=days_ago),
        )
        PrintJobSpool.objects.create(print_job=job, spool=spool, material_used_g=grams)
        return job

    def stats(self):
        response = self.client.get("/api/print-jobs/failures/")
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_failures_cost_per_month_counts_a_thumbs_down_on_a_completed_print(self):
        self.add(self.voron, self.pla, 100)                                   # worked: €2.50, not lost
        self.add(self.voron, self.pla, 50, outcome="ABORTED")                 # €1 + €0.50
        self.add(self.voron, self.petg, 100, rating=PrintJob.THUMBS_DOWN)     # done, but 👎: €2 + €0.50
        self.add(self.voron, self.pla, 25, outcome="FAILURE", days_ago=400)   # before the chart

        stats = self.stats()
        this_month = stats["months"][-1]
        self.assertEqual(len(stats["months"]), 12)
        self.assertEqual(this_month["month"], timezone.localtime().strftime("%Y-%m"))
        self.assertEqual(
            (this_month["jobs"], this_month["failed"], this_month["lost_cost"], this_month["lost_g"]),
            (3, 2, 4.0, 150),
        )
        self.assertEqual(
            (stats["totals"]["jobs"], stats["totals"]["failed"], stats["totals"]["lost_g"], stats["totals"]["material_used_g"]),
            (4, 3, 175, 275),
        )
        self.assertEqual([f["title"] for f in stats["recent_failures"]], ["PLA ABORTED None", "PETG SUCCESS 1", "PLA FAILURE None"])

    def test_success_rate_per_material_and_printer(self):
        self.add(self.voron, self.pla, 10)
        self.add(self.voron, self.pla, 10, rating=PrintJob.THUMBS_UP)
        self.add(self.ender, self.pla, 10, outcome="FAILURE")
        self.add(self.ender, self.petg, 10, outcome="ABORTED")
        # A print with no spool yet still counts by the slicer's material
        unmatched = PrintJob.objects.create(title="TPU", filename="t.gcode", printer=self.ender, outcome="FAILURE")
        PrintJobSpool.objects.create(print_job=unmatched, slicer_material="tpu", material_used_g=5)

        stats = self.stats()
        self.assertEqual(
            [(m["name"], m["jobs"], m["failed"]) for m in stats["by_material"]],
            [("PLA", 3, 1), ("PETG", 1, 1), ("TPU", 1, 1)],
        )
        self.assertEqual(
            [(p["name"], p["jobs"], p["failed"]) for p in stats["by_printer"]],
            [("Ender", 3, 3), ("Voron", 2, 0)],
        )

    def test_without_prints(self):
        stats = self.stats()
        self.assertEqual((stats["totals"]["jobs"], stats["by_material"], stats["recent_failures"]), (0, [], []))


class VerdictTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(name="Hi", moonraker_host="10.0.0.1")

    def needing_verdict(self):
        return [j["print_name"] for j in self.client.get("/api/print-jobs/?page=1&needs_verdict=1").data["results"]]

    def test_a_synced_print_waits_for_a_verdict_until_given(self):
        now = int(timezone.now().timestamp())
        history = {"10.0.0.1": [
            job("benchy.gcode", now - 3600, 600),
            dict(job("old.gcode", now - 30 * 86400, 600), job_id="000002"),
            dict(job("stopped.gcode", now - 3600, 600, status="cancelled"), job_id="000003"),
        ]}
        with patch("portfolio.views.requests.get", side_effect=moonraker_history(history)):
            self.client.post(f"/api/printers/{self.printer.id}/sync_history/")

        benchy = PrintJob.objects.get(filename="benchy.gcode")
        self.assertEqual((benchy.rating, benchy.notes), (None, None))
        # Only the recent print the printer called done: a stopped one already counts as failed
        self.assertEqual(self.needing_verdict(), ["Benchy"])

        response = self.client.patch(f"/api/print-jobs/{benchy.id}/", {"rating": PrintJob.THUMBS_DOWN, "notes": "Warped corner"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.needing_verdict(), [])
        self.assertEqual(self.client.get("/api/print-jobs/failures/").data["totals"]["failed"], 2)
