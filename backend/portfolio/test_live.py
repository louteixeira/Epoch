from unittest.mock import patch

import requests
from django.contrib.auth.models import User
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from .models import Printer
from .printer_live import parse_live


class ParseLiveTests(SimpleTestCase):
    def test_reads_progress_layers_and_time_left(self):
        live = parse_live({
            "print_stats": {"state": "printing", "filename": "benchy.gcode", "print_duration": 1800,
                            "info": {"current_layer": 40, "total_layer": 160}},
            "display_status": {"progress": 0.25},
        })
        self.assertEqual(live["state"], "printing")
        self.assertEqual((live["layer"], live["total_layers"]), (40, 160))
        self.assertEqual(live["remaining_seconds"], 5400)

    def test_no_time_left_before_any_progress(self):
        live = parse_live({"print_stats": {"state": "printing", "print_duration": 30}, "display_status": {"progress": 0}})
        self.assertIsNone(live["remaining_seconds"])


class LiveApiTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("lou", password="x"))
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi", moonraker_host="10.0.0.3")

    def test_live_when_printer_is_off(self):
        with patch("portfolio.printer_live.requests.get", side_effect=requests.ConnectionError):
            response = self.client.get(f"/api/printers/{self.printer.id}/live/")
        self.assertEqual(response.json(), {"connected": False})
