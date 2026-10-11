from unittest.mock import MagicMock, patch
from urllib.parse import unquote

from django.contrib.auth.models import User
from django.db.models import ProtectedError
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from .creality_cfs import parse_box
from .models import Printer, PrinterSlot, PrintJob, PrintJobSpool, Spool

AUTO, MANUAL = PrintJobSpool.Source.AUTO, PrintJobSpool.Source.MANUAL

# White PLA and an orange PETG
TWO_COLOR_GCODE = """\
; filament used [g] = 12.89, 1.56
; estimated printing time (normal mode) = 1h 23m 45s
; filament_colour = #FFFFFF;#FF8000
; filament_type = PLA;PETG
"""

# Slicer placeholder colour: no spool looks like it
GREEN_GCODE = """\
; filament used [g] = 36.20
; estimated printing time (normal mode) = 2h 0m 0s
; filament_colour = #56DF3D
; filament_type = PLA
"""

# What a Creality Hi with one CFS reported, trimmed to the fields that are read
BOX = {
    "same_material": [
        ["000003", "0FFFFFF", ["T1A"], "PETG"],
        ["", "", ["T1B", "T1D"], ""],
        ["000001", "0BA552A", ["T1C"], "PLA"],
    ],
    "map": {"T1A": "T1A", "T1B": "T1C", "T1C": "T1C", "T1D": "T1D"},
    "T1": {
        "state": "connect",
        "vender": ["unknown", "unknown", "unknown", "unknown"],
        "color_value": ["0FFFFFF", "", "0BA552A", ""],
        "material_type": ["000003", "", "000001", ""],
    },
    "T2": {
        "state": "None",
        "color_value": ["-1", "-1", "-1", "-1"],
        "material_type": ["-1", "-1", "-1", "-1"],
    },
}


def history_job(job_id, filename, size):
    return {
        "job_id": job_id,
        "filename": filename,
        "start_time": 1_700_000_000,
        "end_time": 1_700_003_600,
        "print_duration": 3600,
        "filament_used": 0,
        "status": "completed",
        "metadata": {"size": size},
    }


def moonraker(gcodes=None, box=None):
    """Stand-in for a printer's Moonraker: its history and G-code files
    ({filename: text}), and the Creality CFS it reports."""
    gcodes = gcodes or {}

    def get(url, **kwargs):
        response = MagicMock(status_code=200, text="")
        if "/server/history/list" in url:
            jobs = [history_job(f"{i:06}", name, len(text)) for i, (name, text) in enumerate(gcodes.items(), start=1)]
            response.json.return_value = {"result": {"jobs": jobs}}
        elif "/server/files/metadata" in url:
            response.json.return_value = {"result": {"size": len(gcodes[kwargs["params"]["filename"]])}}
        elif "/server/files/gcodes/" in url:
            response.text = gcodes[unquote(url.rsplit("/", 1)[1])]
        elif "objects/query" in url and box:
            response.json.return_value = {"result": {"status": {"box": box}}}
        else:
            response.status_code = 400
            response.json.return_value = {"error": {"code": 400}}
        return response

    return patch("requests.get", side_effect=get)


class SpoolTestCase(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi", moonraker_host="10.0.0.3")
        self.white = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White", price=20)
        self.violet = Spool.objects.create(material="PLA", color_hex="#7C3AED", color_name="Violet", price=20)

    def sync(self, gcodes):
        with moonraker(gcodes):
            response = self.client.post(f"/api/printers/{self.printer.id}/sync_history/")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def links(self, job):
        return [
            (item.spool_id, item.material_used_g, item.source)
            for item in job.spool_items.order_by("id")
        ]


class ArchiveSpoolTests(SpoolTestCase):
    def setUp(self):
        super().setUp()
        self.job = PrintJob.objects.create(title="Benchy", filename="benchy.gcode", printer=self.printer)
        PrintJobSpool.objects.create(print_job=self.job, spool=self.white, material_used_g=40)

    def listed(self, query=""):
        return [spool["id"] for spool in self.client.get(f"/api/spools/{query}").data]

    def test_deleting_a_used_spool_archives_it(self):
        response = self.client.delete(f"/api/spools/{self.white.id}/")
        self.assertEqual(response.status_code, 204)

        self.white.refresh_from_db()
        self.assertIsNotNone(self.white.archived_at)
        self.assertEqual(self.links(self.job), [(self.white.id, 40, MANUAL)])
        # Still shown on the print that used it, with its cost
        job = self.client.get(f"/api/print-jobs/{self.job.id}/").data
        self.assertEqual(job["spools"][0]["spool_name"], "White")
        self.assertEqual(job["cost"]["filament_cost"], 0.8)

    def test_deleting_an_unused_spool_removes_it(self):
        self.client.delete(f"/api/spools/{self.violet.id}/")
        self.assertFalse(Spool.objects.filter(id=self.violet.id).exists())

    def test_a_used_spool_cannot_be_deleted_behind_the_api(self):
        with self.assertRaises(ProtectedError):
            self.white.delete()

    def test_archived_spools_leave_the_inventory_and_can_be_restored(self):
        self.client.delete(f"/api/spools/{self.white.id}/")
        self.assertEqual(self.listed(), [self.violet.id])
        self.assertEqual(self.listed("?archived=1"), [self.white.id])

        response = self.client.post(f"/api/spools/{self.white.id}/restore/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["is_active"])
        self.assertEqual(self.listed("?archived=1"), [])

    def test_archived_spools_are_not_matched_or_left_on_a_printer(self):
        self.printer.mounted_spool = self.white
        self.printer.save()
        slot = PrinterSlot.objects.create(printer=self.printer, code="T1A", spool=self.white)

        self.client.delete(f"/api/spools/{self.white.id}/")

        self.assertIsNone(Spool.objects.best_match("PLA", "#FFFFFF"))
        self.printer.refresh_from_db()
        slot.refresh_from_db()
        self.assertIsNone(self.printer.mounted_spool)
        self.assertIsNone(slot.spool)


class SyncSpoolTests(SpoolTestCase):
    def test_unmatched_filament_is_kept_without_a_spool(self):
        data = self.sync({"duck.gcode": TWO_COLOR_GCODE})

        job = PrintJob.objects.get()
        self.assertEqual(self.links(job), [(self.white.id, 13, AUTO), (None, 2, AUTO)])
        orange = job.spool_items.get(spool=None)
        self.assertEqual((orange.slicer_material, orange.slicer_color), ("PETG", "#FF8000"))
        self.assertEqual(data["unassigned_count"], 1)
        self.assertIn("1 print(s) have filament without a spool", data["message"])

        # Counted on the print, but not on a spool or in the cost
        serialized = self.client.get(f"/api/print-jobs/{job.id}/").data
        self.assertTrue(serialized["needs_spool"])
        self.assertEqual(serialized["spools"][1]["spool_name"], None)
        self.assertEqual(serialized["cost"]["filament_cost"], 0.26)
        self.assertEqual(self.white.used_weight_grams, 13)

    def test_fully_matched_print_needs_no_spool(self):
        data = self.sync({"benchy.gcode": TWO_COLOR_GCODE.replace("#FF8000", "#FFFFFF").replace("PETG", "PLA")})
        self.assertEqual(data["unassigned_count"], 0)
        self.assertNotIn("without a spool", data["message"])
        self.assertFalse(PrintJob.objects.get().needs_spool)

    def test_resync_fills_in_a_spool_added_later(self):
        self.sync({"duck.gcode": TWO_COLOR_GCODE})
        orange = Spool.objects.create(material="PETG", color_hex="#FF8000", color_name="Orange")

        self.sync({"duck.gcode": TWO_COLOR_GCODE})

        self.assertEqual(self.links(PrintJob.objects.get()), [(self.white.id, 13, AUTO), (orange.id, 2, AUTO)])

    def test_resync_keeps_manual_choices(self):
        self.sync({"ditto.gcode": GREEN_GCODE})
        job = PrintJob.objects.get()
        item = job.spool_items.get()
        response = self.client.post(
            f"/api/print-jobs/{job.id}/manage_spools/",
            {"action": "sync", "spools": [{"item_id": item.id, "spool_id": self.violet.id, "material_used_g": 36}]},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)

        # A green spool now exists, but the user already said it was the violet one
        Spool.objects.create(material="PLA", color_hex="#56DF3D", color_name="Green")
        self.sync({"ditto.gcode": GREEN_GCODE})

        self.assertEqual(self.links(job), [(self.violet.id, 36, MANUAL)])
        self.assertEqual(job.spool_items.get().slicer_color, "#56DF3D")

    def test_single_unmatched_filament_uses_mounted_spool(self):
        self.printer.mounted_spool = self.violet
        self.printer.save()
        self.sync({"ditto.gcode": GREEN_GCODE})
        self.assertEqual(self.links(PrintJob.objects.get()), [(self.violet.id, 36, AUTO)])

    def test_loaded_spools_are_matched_first(self):
        # Two near-white PLA spools; the one loaded in the printer is the one that printed
        loaded = Spool.objects.create(material="PLA", color_hex="#F5F5F0", color_name="Bone")
        PrinterSlot.objects.create(printer=self.printer, code="T1B", spool=loaded)

        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF"), self.white)
        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF", printer=self.printer), loaded)
        # Nothing loaded resembles violet, so the rest of the inventory is used
        self.assertEqual(Spool.objects.best_match("PLA", "#7C3AED", printer=self.printer), self.violet)


class DetectSpoolTests(SpoolTestCase):
    def setUp(self):
        super().setUp()
        self.job = PrintJob.objects.create(title="Ditto", filename="ditto.gcode", printer=self.printer)

    def detect(self, gcode):
        with moonraker({"ditto.gcode": gcode}):
            return self.client.post(f"/api/print-jobs/{self.job.id}/detect_spool/")

    def test_a_match_replaces_manual_choices(self):
        PrintJobSpool.objects.create(print_job=self.job, spool=self.violet, material_used_g=5)
        response = self.detect(TWO_COLOR_GCODE)

        self.assertEqual(response.data["status"], "success")
        self.assertIn("White PLA (13g)", response.data["message"])
        self.assertIn("PETG #FF8000 (2g)", response.data["message"])
        self.assertEqual(self.links(self.job), [(self.white.id, 13, AUTO), (None, 2, AUTO)])

    def test_no_match_is_recorded_without_replacing_manual_choices(self):
        response = self.detect(GREEN_GCODE)
        self.assertEqual(response.data["status"], "error")
        self.assertEqual(self.links(self.job), [(None, 36, AUTO)])
        self.assertEqual(response.data["job"]["spools"][0]["slicer_color"], "#56DF3D")

        self.job.spool_items.update(spool=self.violet, source=MANUAL)
        self.detect(GREEN_GCODE)
        self.assertEqual(self.links(self.job), [(self.violet.id, 36, MANUAL)])

    def test_unreadable_gcode_is_an_error(self):
        response = self.detect("G1 X10 Y10\n")
        self.assertEqual(response.status_code, 400)


class ManageSpoolsTests(SpoolTestCase):
    def test_saving_the_dialog_updates_adds_and_removes_links(self):
        job = PrintJob.objects.create(title="Duck", filename="duck.gcode", printer=self.printer)
        unassigned = PrintJobSpool.objects.create(print_job=job, source=AUTO, slicer_color="#56DF3D", material_used_g=30)
        removed = PrintJobSpool.objects.create(print_job=job, spool=self.white, source=AUTO, material_used_g=5)

        response = self.client.post(
            f"/api/print-jobs/{job.id}/manage_spools/",
            {"action": "sync", "spools": [
                {"item_id": unassigned.id, "spool_id": self.violet.id, "material_used_g": 31},
                {"item_id": -1, "spool_id": self.violet.id, "material_used_g": 4},
            ]},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.links(job), [(self.violet.id, 31, MANUAL), (self.violet.id, 4, MANUAL)])
        self.assertFalse(PrintJobSpool.objects.filter(id=removed.id).exists())
        self.assertEqual(response.data["job"]["material_used_g"], 35)

    def test_the_creation_form_assigns_its_spool(self):
        response = self.client.post("/api/print-jobs/", {
            "print_name": "Vase", "filename": "vase.gcode", "printer": self.printer.id,
            "spool": self.white.id, "material_used_g": 50, "status": "success",
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.links(PrintJob.objects.get()), [(self.white.id, 50, MANUAL)])


class BulkAssignTests(SpoolTestCase):
    def setUp(self):
        super().setUp()
        self.sync({"ditto_body.gcode": GREEN_GCODE, "ditto_eyes.gcode": GREEN_GCODE, "duck.gcode": TWO_COLOR_GCODE})
        self.body, self.eyes, self.duck = PrintJob.objects.order_by("moonraker_job_id")

    def assign(self, **data):
        response = self.client.post("/api/print-job-spools/bulk_assign/", data, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data["updated"]

    def test_unassigned_filament_is_grouped_by_what_the_gcode_said(self):
        groups = self.client.get("/api/print-job-spools/unassigned/").data
        self.assertEqual(
            [(g["material"], g["color"], g["grams"], [job["id"] for job in g["jobs"]]) for g in groups],
            [("PLA", "#56DF3D", 72, [self.body.id, self.eyes.id]), ("PETG", "#FF8000", 2, [self.duck.id])],
        )

    def test_assigns_a_spool_to_every_print_of_a_group(self):
        self.assertEqual(self.assign(material="PLA", color="#56DF3D", spool=self.violet.id), 2)

        self.assertEqual(self.links(self.body), [(self.violet.id, 36, MANUAL)])
        self.assertEqual(self.links(self.eyes), [(self.violet.id, 36, MANUAL)])
        # Other filaments, and spools that were already assigned, are left alone
        self.assertEqual(self.links(self.duck), [(self.white.id, 13, AUTO), (None, 2, AUTO)])
        self.assertEqual(len(self.client.get("/api/print-job-spools/unassigned/").data), 1)

    def test_assigns_only_the_chosen_prints(self):
        self.assertEqual(self.assign(material="PLA", color="#56DF3D", spool=self.violet.id, job_ids=[self.eyes.id]), 1)
        self.assertEqual(self.links(self.body), [(None, 36, AUTO)])
        self.assertEqual(self.links(self.eyes), [(self.violet.id, 36, MANUAL)])

    def test_rejects_an_archived_spool(self):
        self.violet.archive()
        response = self.client.post(
            "/api/print-job-spools/bulk_assign/",
            {"material": "PLA", "color": "#56DF3D", "spool": self.violet.id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)


class ParseBoxTests(SimpleTestCase):
    def test_reads_material_and_colour_of_connected_units(self):
        self.assertEqual(parse_box(BOX), [
            {"code": "T1A", "material": "PETG", "color": "#FFFFFF"},
            {"code": "T1B", "material": None, "color": None},
            {"code": "T1C", "material": "PLA", "color": "#BA552A"},
            {"code": "T1D", "material": None, "color": None},
        ])


class PrinterSlotTests(SpoolTestCase):
    def setUp(self):
        super().setUp()
        self.petg = Spool.objects.create(material="PETG", color_hex="#ffffff", color_name="White")
        self.url = f"/api/printers/{self.printer.id}/slots/"

    def test_lists_the_slots_with_suggested_spools(self):
        with moonraker(box=BOX):
            data = self.client.get(self.url).data

        self.assertTrue(data["connected"])
        self.assertEqual(data["slots"][0], {
            "code": "T1A", "material": "PETG", "color": "#FFFFFF", "spool": None, "suggested_spool": self.petg.id,
        })
        # Light brown PLA: nothing like it in this inventory
        self.assertIsNone(data["slots"][2]["suggested_spool"])

    def test_links_and_unlinks_a_slot(self):
        with moonraker(box=BOX):
            data = self.client.put(self.url, {"code": "T1A", "spool": self.petg.id}, format="json").data
            self.assertEqual(data["slots"][0]["spool"], self.petg.id)
            self.assertEqual(PrinterSlot.objects.get().spool, self.petg)

            data = self.client.put(self.url, {"code": "T1A", "spool": None}, format="json").data
            self.assertIsNone(data["slots"][0]["spool"])

    def test_rejects_unknown_slots_and_spools(self):
        with moonraker(box=BOX):
            for payload in ({"code": "T9Z", "spool": self.petg.id}, {"code": "T1A", "spool": 9999}):
                self.assertEqual(self.client.put(self.url, payload, format="json").status_code, 400)

    def test_printer_without_readable_slots_only_shows_its_links(self):
        PrinterSlot.objects.create(printer=self.printer, code="T1C", spool=self.white)
        with moonraker():
            data = self.client.get(self.url).data

            self.assertFalse(data["connected"])
            self.assertEqual(data["slots"], [
                {"code": "T1C", "material": None, "color": None, "spool": self.white.id, "suggested_spool": None},
            ])

            # A slot it never reported can't be linked, but the stale link can be removed
            self.assertEqual(self.client.put(self.url, {"code": "T1A", "spool": self.white.id}, format="json").status_code, 400)
            self.assertEqual(self.client.put(self.url, {"code": "T1C", "spool": None}, format="json").data["slots"], [])

    def test_slots_keep_whatever_code_the_printer_uses(self):
        # Not a Creality name: nothing about the links depends on the T1A pattern
        with patch("portfolio.views.read_slots", return_value=[{"code": "lane 10", "material": "PLA", "color": "#FFFFFF"}]):
            data = self.client.put(self.url, {"code": "lane 10", "spool": self.white.id}, format="json").data

        self.assertEqual(data["slots"], [
            {"code": "lane 10", "material": "PLA", "color": "#FFFFFF", "spool": self.white.id, "suggested_spool": self.white.id},
        ])
        self.assertEqual(Spool.objects.best_match("PLA", "#FEFEFE", printer=self.printer), self.white)
