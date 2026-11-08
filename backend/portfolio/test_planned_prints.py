import shutil
import tempfile
from datetime import timedelta
from unittest.mock import MagicMock, patch

import requests
from django.contrib.auth.models import User
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Estimate, PlannedPrint, Printer, PrintJob, Spool

LINK = "https://makerworld.com/en/models/1021213-audi-r8-double-sided-keychain#profileId-207861327"

# What MakerWorld's design endpoint answered for that model, cut down to the fields read
DESIGN = {
    "id": 1021213,
    "title": "Audi R8 Double Sided Keychain",
    "coverUrl": "https://makerworld.bblmw.com/makerworld/model/US46def76318a67a/design/2025-01-21_d2f26ffbe543.jpg",
    "defaultInstanceId": 1002617,
    "designCreator": {"name": "FilumStudios"},
    "instances": [{
        "id": 1002617,
        "profileId": 207861327,
        "isDefault": False,
        "extention": {"modelInfo": {"plates": [{
            "index": 1,
            "prediction": 2586,
            "weight": 12,
            "filaments": [
                {"id": "1", "type": "PLA", "color": "#FFFFFF", "usedM": "2.17", "usedG": "7"},
                {"id": "2", "type": "PLA", "color": "#A6A9AA", "usedM": "0.40", "usedG": "2"},
                {"id": "3", "type": "PLA", "color": "#000000", "usedM": "0.50", "usedG": "2"},
                {"id": "4", "type": "PLA", "color": "#C12E1F", "usedM": "0.25", "usedG": "1"},
            ],
        }]}},
    }],
}

JPEG = b"\xff\xd8\xff\xe0fake jpeg"


def answer(status=200, json=None, content=b""):
    response = MagicMock(status_code=status, content=content)
    response.json.return_value = json
    response.iter_content.return_value = [content]
    return response


def makerworld(url, **kwargs):
    if "/design-service/design/" in url:
        return answer(json=DESIGN)
    return answer(content=JPEG)


class PlannedPrintTests(APITestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        settings = override_settings(MEDIA_ROOT=media)
        settings.enable()
        self.addCleanup(settings.disable)
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi")
        self.white = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White", initial_weight_grams=5, price=20)

    def add(self, text):
        return self.client.post("/api/planned-prints/", {"url": text}, format="json")

    @patch("portfolio.makerworld.requests.get", side_effect=makerworld)
    def test_makerworld_link_is_read_into_an_estimate(self, get):
        response = self.add(LINK)

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["name"], "Audi R8 Double Sided Keychain")
        self.assertEqual(data["designer"], "FilumStudios")
        self.assertIsNone(data["warning"])
        self.assertTrue(data["image"])
        estimate = data["estimate"]
        self.assertEqual(estimate["source"], "MAKERWORLD")
        self.assertEqual(estimate["printer"], self.printer.id)
        self.assertEqual(estimate["total"]["grams"], 12)
        self.assertEqual(estimate["total"]["print_time_seconds"], 2586)
        # The white is matched to the spool on hand, which has too little left
        self.assertEqual(estimate["slots"][0]["spool"], self.white.id)
        self.assertEqual([s["spool"] for s in estimate["total"]["shortages"]], [self.white.id])
        self.assertIn("design-service/design/1021213", get.call_args_list[0].args[0])
        # Its estimate isn't one of the Estimator's recent uploads
        self.assertEqual(self.client.get("/api/estimates/").json(), [])

    @patch("portfolio.makerworld.requests.get", side_effect=requests.ConnectionError("offline"))
    def test_link_is_kept_when_makerworld_cant_be_read(self, get):
        data = self.add(LINK).json()

        self.assertEqual(data["url"], LINK)
        self.assertEqual(data["name"], "Audi r8 double sided keychain")
        self.assertIsNone(data["estimate"])
        self.assertIn("couldn't read its details", data["warning"])

        renamed = self.client.patch(f"/api/planned-prints/{data['id']}/", {"name": "Audi keychain"}, format="json")
        self.assertEqual(renamed.json()["name"], "Audi keychain")

    @patch("portfolio.makerworld.requests.get")
    def test_a_name_or_other_link_is_saved_without_fetching(self, get):
        self.assertEqual(self.add("Cable clips").json()["name"], "Cable clips")
        # Not a usable link: kept as a name, so the page never has to read it as one
        broken = self.add("https://my cool model").json()
        self.assertEqual((broken["name"], broken["url"]), ("https://my cool model", ""))
        other = self.add("https://www.printables.com/model/12345-cable-clip").json()
        self.assertEqual(other["url"], "https://www.printables.com/model/12345-cable-clip")
        get.assert_not_called()

    def test_order_and_moving_to_the_top(self):
        first, second, third = (self.add(name).json()["id"] for name in ("One", "Two", "Three"))
        self.client.post(f"/api/planned-prints/{third}/move_to_top/")

        listed = [p["id"] for p in self.client.get("/api/planned-prints/").json()]
        self.assertEqual(listed, [third, first, second])

    def test_printed_leaves_the_list_and_can_come_back(self):
        planned = self.add("Cable clips").json()["id"]
        self.client.post(f"/api/planned-prints/{planned}/mark_printed/")

        self.assertEqual(self.client.get("/api/planned-prints/").json(), [])
        printed = self.client.get("/api/planned-prints/?printed=1").json()
        self.assertEqual([p["id"] for p in printed], [planned])

        self.client.post(f"/api/planned-prints/{planned}/requeue/")
        self.assertEqual([p["id"] for p in self.client.get("/api/planned-prints/").json()], [planned])

    def test_a_matching_job_printed_since_is_suggested(self):
        planned = PlannedPrint.objects.create(name="Audi R8 Double Sided Keychain")
        PrintJob.objects.create(title="Audi R8 keychain", filename="a.gcode", started_at=timezone.now() - timedelta(days=3))
        PrintJob.objects.create(title="Benchy", filename="b.gcode")
        PrintJob.objects.create(title="Audi R8 failed", filename="f.gcode", outcome="FAILURE")
        job = PrintJob.objects.create(title="Audi R8 keychain plate 1", filename="c.gcode")

        suggestion = self.client.get("/api/planned-prints/").json()[0]["printed_suggestion"]
        self.assertEqual(suggestion["job"], job.id)

        # Turned down: not suggested again
        self.client.post(f"/api/planned-prints/{planned.id}/dismiss_printed_suggestion/", {"job": job.id}, format="json")
        self.assertIsNone(self.client.get("/api/planned-prints/").json()[0]["printed_suggestion"])

        # Accepted: off the list, as that job
        later = PrintJob.objects.create(title="Audi R8 keychain", filename="d.gcode")
        self.client.post(f"/api/planned-prints/{planned.id}/mark_printed/", {"job": later.id}, format="json")
        planned.refresh_from_db()
        self.assertEqual(planned.printed_job, later)
        self.assertIsNotNone(planned.printed_at)

    def test_a_checked_file_is_added_to_the_list(self):
        estimate = Estimate.objects.create(original_name="Cable_clip_PLA_1h2m.gcode", plates=[], slots=[])

        data = self.client.post("/api/planned-prints/", {"estimate": estimate.id}, format="json").json()
        self.assertEqual((data["name"], data["estimate"]["id"]), ("Cable clip", estimate.id))
        # Once only
        again = self.client.post("/api/planned-prints/", {"estimate": estimate.id}, format="json")
        self.assertEqual(again.status_code, 400)

    @patch("portfolio.makerworld.requests.get", side_effect=makerworld)
    def test_deleting_removes_its_estimate(self, get):
        planned = self.add(LINK).json()["id"]
        self.client.delete(f"/api/planned-prints/{planned}/")
        self.assertFalse(Estimate.objects.exists())
