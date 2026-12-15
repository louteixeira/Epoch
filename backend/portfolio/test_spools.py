from datetime import timedelta
from unittest.mock import MagicMock, patch
from urllib.parse import unquote

from django.contrib.auth.models import User
from django.db.models import ProtectedError
from django.test import SimpleTestCase
from django.utils import timezone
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

# The same two filaments with their lengths, as slicers write them: 12 g and 3 g over 5 m
MEASURABLE_GCODE = """\
; filament used [mm] = 4000.00, 1000.00
; filament used [g] = 12.00, 3.00
; estimated printing time (normal mode) = 1h 0m 0s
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


def history_job(job_id, filename, size, filament_used):
    return {
        "job_id": job_id,
        "filename": filename,
        "start_time": 1_700_000_000,
        "end_time": 1_700_003_600,
        "print_duration": 3600,
        "filament_used": filament_used,
        "status": "completed",
        "metadata": {"size": size},
    }


def moonraker(gcodes=None, box=None, filament_used=0):
    """Stand-in for a printer's Moonraker: its history and G-code files
    ({filename: text}), the Creality CFS it reports, and the length of filament
    in mm it measured for each print."""
    gcodes = gcodes or {}

    def get(url, **kwargs):
        response = MagicMock(status_code=200, text="")
        if "/server/history/list" in url:
            jobs = [
                history_job(f"{i:06}", name, len(text), filament_used)
                for i, (name, text) in enumerate(gcodes.items(), start=1)
            ]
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

    def sync(self, gcodes, filament_used=0):
        with moonraker(gcodes, filament_used=filament_used):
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
        self.assertEqual(self.links(job), [(self.white.id, 12.9, AUTO), (None, 1.6, AUTO)])
        orange = job.spool_items.get(spool=None)
        self.assertEqual((orange.slicer_material, orange.slicer_color), ("PETG", "#FF8000"))
        self.assertEqual(data["unassigned_count"], 1)
        self.assertIn("1 job(s) have filament without a spool", data["message"])

        # Counted on the print, but not on a spool or in the cost
        serialized = self.client.get(f"/api/print-jobs/{job.id}/").data
        self.assertTrue(serialized["needs_spool"])
        self.assertEqual(serialized["spools"][1]["spool_name"], None)
        self.assertEqual(serialized["cost"]["filament_cost"], 0.26)
        self.assertEqual(self.white.used_weight_grams, 12.9)

    def test_fully_matched_print_needs_no_spool(self):
        data = self.sync({"benchy.gcode": TWO_COLOR_GCODE.replace("#FF8000", "#FFFFFF").replace("PETG", "PLA")})
        self.assertEqual(data["unassigned_count"], 0)
        self.assertNotIn("without a spool", data["message"])
        self.assertFalse(PrintJob.objects.get().needs_spool)

    def test_resync_fills_in_a_spool_added_later(self):
        self.sync({"duck.gcode": TWO_COLOR_GCODE})
        orange = Spool.objects.create(material="PETG", color_hex="#FF8000", color_name="Orange")

        self.sync({"duck.gcode": TWO_COLOR_GCODE})

        self.assertEqual(self.links(PrintJob.objects.get()), [(self.white.id, 12.9, AUTO), (orange.id, 1.6, AUTO)])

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

    def test_weights_follow_what_the_printer_measured(self):
        # The printer pushed 5.5 m where the slicer expected 5 m
        self.sync({"duck.gcode": MEASURABLE_GCODE}, filament_used=5500)

        job = PrintJob.objects.get()
        self.assertEqual(self.links(job), [(self.white.id, 13.2, AUTO), (None, 3.3, AUTO)])
        # The print's total is what its filament adds up to
        self.assertEqual((job.material_used_g, job.filament_used_mm), (16.5, 5500))

    def test_a_cancelled_print_only_counts_what_was_printed(self):
        self.sync({"duck.gcode": MEASURABLE_GCODE}, filament_used=500)
        job = PrintJob.objects.get()
        self.assertEqual(self.links(job), [(self.white.id, 1.2, AUTO), (None, 0.3, AUTO)])
        self.assertEqual(job.material_used_g, 1.5)

    def test_without_a_measurement_the_slicer_estimate_stands(self):
        self.sync({"duck.gcode": MEASURABLE_GCODE})
        job = PrintJob.objects.get()
        self.assertEqual(self.links(job), [(self.white.id, 12, AUTO), (None, 3, AUTO)])
        self.assertEqual(job.material_used_g, 15)

    def test_a_print_without_readable_gcode_gets_the_measured_weight(self):
        self.sync({"duck.gcode": "G1 X10 Y10\n"}, filament_used=1000)
        job = PrintJob.objects.get()
        self.assertEqual((self.links(job), job.material_used_g), ([], 3.0))

    def test_filament_the_user_assigned_keeps_its_weight_and_total(self):
        self.sync({"duck.gcode": MEASURABLE_GCODE}, filament_used=5500)
        job = PrintJob.objects.get()
        white, orange = job.spool_items.order_by("id")
        self.client.post(
            f"/api/print-jobs/{job.id}/manage_spools/",
            {"action": "sync", "spools": [
                {"item_id": white.id, "spool_id": self.white.id, "material_used_g": 13.25},
                {"item_id": orange.id, "spool_id": self.violet.id, "material_used_g": 3.3},
            ]},
            format="json",
        )

        self.sync({"duck.gcode": MEASURABLE_GCODE}, filament_used=6000)

        job.refresh_from_db()
        self.assertEqual(self.links(job), [(self.white.id, 13.2, MANUAL), (self.violet.id, 3.3, MANUAL)])
        self.assertEqual(job.material_used_g, 16.5)

    def test_single_unmatched_filament_uses_mounted_spool(self):
        self.printer.mounted_spool = self.violet
        self.printer.save()
        self.sync({"ditto.gcode": GREEN_GCODE})
        self.assertEqual(self.links(PrintJob.objects.get()), [(self.violet.id, 36.2, AUTO)])

    def test_loaded_spools_are_matched_first(self):
        # Two near-white PLA spools; the one loaded in the printer is the one that printed
        loaded = Spool.objects.create(material="PLA", color_hex="#F5F5F0", color_name="Bone")
        PrinterSlot.objects.create(printer=self.printer, code="T1B", spool=loaded)

        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF"), self.white)
        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF", printer=self.printer), loaded)
        # Nothing loaded resembles violet, so the rest of the inventory is used
        self.assertEqual(Spool.objects.best_match("PLA", "#7C3AED", printer=self.printer), self.violet)

    def test_an_empty_spool_is_not_matched(self):
        # The old white spool is used up, so a new one of the same colour takes over
        job = PrintJob.objects.create(title="Big", filename="big.gcode", printer=self.printer)
        PrintJobSpool.objects.create(print_job=job, spool=self.white, material_used_g=self.white.initial_weight_grams)
        new = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White")

        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF", printer=self.printer), new)

    def test_same_colour_spools_prefer_the_loaded_then_the_one_in_use(self):
        # The newer spool is partly used, so it beats the older, untouched one
        in_use = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White")
        job = PrintJob.objects.create(title="Small", filename="small.gcode", printer=self.printer)
        PrintJobSpool.objects.create(print_job=job, spool=in_use, material_used_g=100)
        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF", printer=self.printer), in_use)

        # Unless the untouched one is the one loaded in the printer
        PrinterSlot.objects.create(printer=self.printer, code="T1A", spool=self.white)
        self.assertEqual(Spool.objects.best_match("PLA", "#FFFFFF", printer=self.printer), self.white)


# Lourenço's blue PETG print: the slicer's blue and the spool's "Blue" preset are near, not equal
BLUE_PETG_GCODE = """\
; filament used [g] = 42.00
; estimated printing time (normal mode) = 3h 0m 0s
; filament_colour = #0086D6
; filament_type = PETG
"""


class MatchingTests(SpoolTestCase):
    def setUp(self):
        super().setUp()
        self.blue = Spool.objects.create(material="PETG", color_hex="#3b82f6", color_name="Blue")

    def test_a_loaded_spool_matches_a_similar_shade(self):
        self.assertIsNone(Spool.objects.best_match("PETG", "#0086D6", printer=self.printer))
        PrinterSlot.objects.create(printer=self.printer, code="T1A").link(self.blue)

        self.sync({"blue.gcode": BLUE_PETG_GCODE})

        self.assertEqual(self.links(PrintJob.objects.get()), [(self.blue.id, 42, AUTO)])
        # But not another colour, nor another material
        self.assertIsNone(Spool.objects.best_match("PETG", "#FF8000", printer=self.printer))
        self.assertIsNone(Spool.objects.best_match("PLA", "#3B82F6", printer=self.printer))

    def test_a_filament_assigned_by_hand_is_matched_to_that_spool_again(self):
        self.sync({"blue.gcode": BLUE_PETG_GCODE})
        job = PrintJob.objects.get()
        item = job.spool_items.get()
        self.assertIsNone(item.spool)
        self.client.post(
            f"/api/print-jobs/{job.id}/manage_spools/",
            {"action": "sync", "spools": [{"item_id": item.id, "spool_id": self.blue.id, "material_used_g": 42}]},
            format="json",
        )

        self.sync({"blue.gcode": BLUE_PETG_GCODE, "blue-again.gcode": BLUE_PETG_GCODE.replace("PETG", "PETG-HF")})

        self.assertEqual(self.links(job), [(self.blue.id, 42, MANUAL)])
        self.assertEqual(self.links(PrintJob.objects.get(filename="blue-again.gcode")), [(self.blue.id, 42, AUTO)])

    def test_material_variants_match_their_base_material(self):
        for name in ("PETG", "petg", "PETG-HF", "PET-G", "Hyper PETG"):
            self.assertEqual(Spool.objects.best_match(name, "#3B82F6"), self.blue, name)
        self.assertIsNone(Spool.objects.best_match("PLA-CF", "#3B82F6"))

    def test_the_mounted_spool_only_takes_filament_of_its_material(self):
        self.printer.mounted_spool = self.white
        self.printer.save()
        self.sync({"blue.gcode": BLUE_PETG_GCODE.replace("#0086D6", "#00FF00")})
        self.assertEqual(self.links(PrintJob.objects.get()), [(None, 42, AUTO)])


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

    def test_rejects_impossible_weights(self):
        job = PrintJob.objects.create(title="Duck", filename="duck.gcode", printer=self.printer)
        item = PrintJobSpool.objects.create(print_job=job, spool=self.white, material_used_g=5)
        url = f"/api/print-jobs/{job.id}/manage_spools/"

        for data in [
            {"action": "update_weight", "item_id": item.id, "material_used_g": -3},
            {"action": "sync", "spools": [{"item_id": item.id, "spool_id": self.white.id, "material_used_g": -3}]},
        ]:
            self.assertEqual(self.client.post(url, data, format="json").status_code, 400)
        item.refresh_from_db()
        self.assertEqual(item.material_used_g, 5)

        spool = {"material": "PLA", "color_hex": "#FFFFFF", "color_name": "White", "initial_weight_grams": 0}
        self.assertEqual(self.client.post("/api/spools/", spool, format="json").status_code, 400)

    def test_removing_every_filament_keeps_the_total(self):
        job = PrintJob.objects.create(title="Duck", filename="duck.gcode", printer=self.printer, material_used_g=3.5)
        PrintJobSpool.objects.create(print_job=job, source=AUTO, material_used_g=3.5)

        response = self.client.post(
            f"/api/print-jobs/{job.id}/manage_spools/", {"action": "sync", "spools": []}, format="json"
        )

        # So the spool added next can take the whole print's weight
        self.assertEqual((response.data["job"]["spools"], response.data["job"]["material_used_g"]), ([], 3.5))

    def test_the_creation_form_assigns_its_spool(self):
        response = self.client.post("/api/print-jobs/", {
            "print_name": "Vase", "filename": "vase.gcode", "printer": self.printer.id,
            "spool": self.white.id, "material_used_g": 50, "status": "success",
        }, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(self.links(PrintJob.objects.get()), [(self.white.id, 50, MANUAL)])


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
            "code": "T1A", "material": "PETG", "color": "#FFFFFF", "spool": None, "suggested_spool": self.petg.id, "probably_ran_out": False,
        })
        # Light brown PLA: nothing like it in this inventory
        self.assertIsNone(data["slots"][2]["suggested_spool"])

    def test_links_and_unlinks_a_slot(self):
        with moonraker(box=BOX):
            data = self.client.put(self.url, {"code": "T1A", "spool": self.petg.id}, format="json").data
            self.assertEqual(data["slots"][0]["spool"], self.petg.id)
            self.assertEqual(PrinterSlot.objects.get(code="T1A").spool, self.petg)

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
                {"code": "T1C", "material": None, "color": None, "spool": self.white.id, "suggested_spool": None, "probably_ran_out": False},
            ])

            # A slot it never reported can't be linked, but the stale link can be removed
            self.assertEqual(self.client.put(self.url, {"code": "T1A", "spool": self.white.id}, format="json").status_code, 400)
            self.assertEqual(self.client.put(self.url, {"code": "T1C", "spool": None}, format="json").data["slots"], [])

    def test_slots_keep_whatever_code_the_printer_uses(self):
        # Not a Creality name: nothing about the links depends on the T1A pattern
        with patch("portfolio.views.read_slots", return_value=[{"code": "lane 10", "material": "PLA", "color": "#FFFFFF"}]):
            data = self.client.put(self.url, {"code": "lane 10", "spool": self.white.id}, format="json").data

        self.assertEqual(data["slots"], [
            # A linked slot's suggestion is the spool it would be swapped for; there's no other white PLA
            {"code": "lane 10", "material": "PLA", "color": "#FFFFFF", "spool": self.white.id, "suggested_spool": None, "probably_ran_out": False},
        ])
        self.assertEqual(Spool.objects.best_match("PLA", "#FEFEFE", printer=self.printer), self.white)


class SuggestedSpoolTests(SpoolTestCase):
    def setUp(self):
        super().setUp()
        self.job = PrintJob.objects.create(title="Benchy", filename="benchy.gcode", printer=self.printer)

    def spools(self):
        return self.client.get(f"/api/print-jobs/{self.job.id}/").data["spools"]

    def test_filament_without_a_spool_gets_the_best_match(self):
        PrintJobSpool.objects.create(print_job=self.job, slicer_material="PLA", slicer_color="#7C3AED", material_used_g=12)
        self.assertEqual(self.spools()[0]["suggested_spool"], self.violet.id)

    def test_a_spool_added_after_the_import_is_suggested(self):
        PrintJobSpool.objects.create(print_job=self.job, slicer_material="PETG", slicer_color="#FF8000", material_used_g=12)
        self.assertIsNone(self.spools()[0]["suggested_spool"])
        orange = Spool.objects.create(material="PETG", color_hex="#FF8000", color_name="Orange")
        self.assertEqual(self.spools()[0]["suggested_spool"], orange.id)

    def test_filament_with_a_spool_has_no_suggestion(self):
        PrintJobSpool.objects.create(print_job=self.job, spool=self.white, slicer_material="PLA", slicer_color="#7C3AED", material_used_g=12)
        self.assertIsNone(self.spools()[0]["suggested_spool"])


class SpoolSwapTests(SpoolTestCase):
    """Two white PETG spools take turns in T1A; the printer can't tell them apart."""

    def setUp(self):
        super().setUp()
        self.first = Spool.objects.create(material="PETG", color_hex="#FFFFFF", color_name="White")
        self.second = Spool.objects.create(material="PETG", color_hex="#FFFFFF", color_name="White")
        self.url = f"/api/printers/{self.printer.id}/"
        with moonraker(box=BOX):
            self.client.put(f"{self.url}slots/", {"code": "T1A", "spool": self.first.id}, format="json")
        self.slot = PrinterSlot.objects.get(code="T1A")

    def job(self, title, started_at, spool, source=AUTO):
        job = PrintJob.objects.create(title=title, filename=f"{title}.gcode", printer=self.printer, started_at=started_at)
        PrintJobSpool.objects.create(print_job=job, spool=spool, source=source, material_used_g=10)
        return job

    def swap(self, **data):
        with moonraker(box=BOX):
            return self.client.post(f"{self.url}swap_spool/", {"spool": self.second.id, **data}, format="json")

    def test_prints_match_the_spool_loaded_when_they_ran(self):
        before = self.slot.loads.get().loaded_at
        self.assertEqual(self.swap(code="T1A", ran_out=True).status_code, 204)
        after = self.slot.loads.get(spool=self.second).loaded_at

        # Imported later, each print still goes to the spool that was in the slot then,
        # even the one that ran out and left the inventory
        self.assertEqual(Spool.objects.best_match("PETG", "#FFFFFF", self.printer, at=before), self.first)
        self.assertEqual(Spool.objects.best_match("PETG", "#FFFFFF", self.printer, at=after), self.second)

    def test_a_swap_noticed_later_moves_the_prints_since(self):
        now = timezone.now()
        older = self.job("older", now - timedelta(days=3), self.first)
        since = self.job("since", now - timedelta(days=2), self.first)
        later = self.job("later", now - timedelta(days=1), self.first)
        chosen = self.job("chosen", now - timedelta(days=1), self.first, source=MANUAL)
        self.slot.loads.update(loaded_at=now - timedelta(days=10))
        # The print's sheet knows the slot its spool was in, and asks by spool and print
        self.assertEqual(self.client.get(f"/api/print-jobs/{since.id}/").data["spools"][0]["slot"], "T1A")

        self.assertEqual(self.swap(old_spool=self.first.id, since_job=since.id, ran_out=True).status_code, 204)

        spools = {job.title: job.spool_items.get().spool_id for job in (older, since, later, chosen)}
        # Only what Epoch matched itself moves; the user's own choice stays
        self.assertEqual(spools, {"older": self.first.id, "since": self.second.id, "later": self.second.id, "chosen": self.first.id})
        self.first.refresh_from_db()
        self.assertIsNotNone(self.first.archived_at)
        self.slot.refresh_from_db()
        self.assertEqual(self.slot.spool, self.second)
        self.assertEqual(Spool.objects.best_match("PETG", "#FFFFFF", self.printer, at=since.started_at), self.second)

    def test_a_changed_slot_ends_its_link(self):
        orange = {**BOX, "same_material": [["000003", "0FF8000", ["T1A"], "PETG"]],
                  "T1": {**BOX["T1"], "color_value": ["0FF8000", "", "0BA552A", ""]}}
        with moonraker(box=orange):
            data = self.client.get(f"{self.url}slots/").data

        self.assertIsNone(data["slots"][0]["spool"])
        self.assertIsNotNone(self.slot.loads.get().unloaded_at)

    def test_a_nearly_empty_spool_asks_whether_it_was_swapped(self):
        self.job("big", timezone.now(), self.first).spool_items.update(material_used_g=980)
        with moonraker(box=BOX):
            slot = self.client.get(f"{self.url}slots/").data["slots"][0]
        self.assertEqual((slot["probably_ran_out"], slot["suggested_spool"]), (True, self.second.id))


class TrueBlackMigrationTests(APITestCase):
    def test_old_black_preset_becomes_black(self):
        from importlib import import_module
        from django.apps import apps

        migration = import_module("portfolio.migrations.0021_true_black_spools")
        old = Spool.objects.create(material="PLA", color_hex="#1F2937", color_name="Black")
        grey = Spool.objects.create(material="PLA", color_hex="#6b7280", color_name="Grey")
        migration.true_black(apps, None)
        old.refresh_from_db()
        grey.refresh_from_db()
        self.assertEqual(old.color_hex, "#000000")
        self.assertEqual(grey.color_hex, "#6b7280")
