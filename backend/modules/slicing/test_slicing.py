import io
import shutil
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from modules.models import ModuleSetting
from portfolio.models import Estimate, PlannedPrint, Printer, Spool

from . import orca, profiles
from .models import SlicingProfile, SlicingSetup

# The settings block of a two-slot Creality Print G-code, cut down to what the tests read
SETTINGS = """; HEADER_BLOCK_START
; CONFIG_BLOCK_START
; printer_settings_id = Creality Hi 0.4 nozzle
; print_settings_id = 0.20mm Standard @Creality Hi 0.4 nozzle
; filament_settings_id = "Hyper PLA @Creality Hi 0.4 nozzle";"Hyper PETG @Creality Hi 0.4 nozzle"
; filament_colour = #FFFFFF;#000000
; filament_type = PLA;PETG
; filament_density = 1.21,1.27
; filament_notes = ;
; nozzle_diameter = 0.4
; layer_height = 0.2
; flush_volumes_matrix = 0,263,743,0
; flush_volumes_vector = 140,140,150,150
; flush_multiplier = 1
; post_process = 
; CONFIG_BLOCK_END
"""

# What Orca writes for a two-colour plate: 2 changes white -> black, 1 back
SLICED_GCODE = """; HEADER_BLOCK_START
; estimated printing time (normal mode) = 1h 0m 0s
; HEADER_BLOCK_END
T0
G1 X1 E1
T1
G1 X2 E1
T0
G1 X3 E1
T1
; filament used [mm] = 1000.00, 500.00
; filament used [g] = 2.98, 1.49
; filament_type = PLA;PETG
; filament_colour = #FFFFFF;#000000
"""


class ProfileTests(SimpleTestCase):
    def setUp(self):
        self.settings = profiles.read_settings(SETTINGS)

    def test_settings_go_to_the_profile_orca_reads_them_from(self):
        machine, process, filament = profiles.split(self.settings)
        self.assertEqual(machine["nozzle_diameter"], "0.4")
        self.assertEqual(process["layer_height"], "0.2")
        self.assertEqual(filament["filament_type"], "PLA;PETG")
        # Empty values make Orca abort, and post-processing scripts are never run
        self.assertNotIn("post_process", process)

    def test_a_slot_takes_its_own_values_and_the_spools(self):
        _, _, filament = profiles.split(self.settings)
        slot = profiles.filament_for(filament, 2, 1, {"filament_colour": "#1E90FF"})
        self.assertEqual((slot["filament_type"], slot["filament_density"], slot["filament_colour"]),
                         ("PETG", "1.27", "#1E90FF"))
        # ";" (nothing for either slot) became an empty value Orca aborts on
        self.assertNotIn("filament_notes", slot)

    def test_purge_table_rebuilt_for_the_slices_filaments(self):
        _, process, _ = profiles.split(self.settings)
        self.assertEqual(profiles.process_for(process, [1])["flush_volumes_matrix"], "0")
        reordered = profiles.process_for(process, [1, 0])
        self.assertEqual(reordered["flush_volumes_matrix"], "0,743,263,0")
        self.assertEqual(reordered["flush_volumes_vector"], "150,150,140,140")

    def test_two_filaments_from_one_print_slot_still_purge(self):
        # The newest print was one colour: both of the model's colours take its slot
        _, process, _ = profiles.split(self.settings)
        self.assertEqual(profiles.process_for(process, [0, 0])["flush_volumes_matrix"],
                         f"0,{profiles.DEFAULT_FLUSH_MM3},{profiles.DEFAULT_FLUSH_MM3},0")

    def test_g_code_without_settings_refused(self):
        with self.assertRaises(profiles.ProfileError):
            profiles.read_settings("; estimated printing time (normal mode) = 1h\nG1 X1\n")


class PlateTests(SimpleTestCase):
    def test_purge_added_to_the_filament_loaded(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "plate_1.gcode"
            path.write_text(SLICED_GCODE)
            plate = orca._read_plate(path, [[0, 263], [743, 0]])
        grams = {f["slot"]: f["grams"] for f in plate["filaments"]}
        density_white = 2.98 / orca._volume_cm3(1000)
        density_black = 1.49 / orca._volume_cm3(500)
        # Two loads of black (263 mm³ each), one of white (743 mm³)
        self.assertAlmostEqual(grams[2], round(1.49 + 2 * 0.263 * density_black, 2), places=2)
        self.assertAlmostEqual(grams[1], round(2.98 + 0.743 * density_white, 2), places=2)
        # Orca's time already counts the changes
        self.assertEqual(plate["print_time_seconds"], 3600)


def fake_orca(program, settings, model_path, filaments):
    """What slice_model returns: 11.59 g on every filament given a colour, and what it was asked."""
    fake_orca.asked = (program, Path(model_path).suffix, filaments)
    return [{"index": 1, "print_time_seconds": 2845, "filaments": [
        {"slot": n, "type": "PLA", "color": values["filament_colour"], "grams": 11.59}
        for n, (_, values) in enumerate(filaments, start=1) if values.get("filament_colour")
    ]}]


class SliceApiTests(APITestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media)
        override = override_settings(MEDIA_ROOT=self.media)
        override.enable()
        self.addCleanup(override.disable)
        self.client.force_authenticate(User.objects.create_user("lou", password="x", is_staff=True))
        ModuleSetting.objects.create(module="slicing", enabled=True)
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi", moonraker_host="10.0.0.3")
        self.blue = Spool.objects.create(material="PLA", color_hex="#1E90FF", color_name="Blue", initial_weight_grams=1000, price=22)
        self.estimate = Estimate.objects.create(
            original_name="benchy.stl", printer=self.printer, source=Estimate.Source.GEOMETRY,
            file=SimpleUploadedFile("benchy.stl", b"solid benchy"),
            slots=[{"slot": 1, "type": None, "color": None}],
            plates=[{"index": 1, "print_time_seconds": 1896, "filaments": [{"slot": 1, "grams": 12.21}]}],
            assignments={"1": self.blue.id},
        )
        self.planned = PlannedPrint.objects.create(name="Benchy", estimate=self.estimate)

    def slice(self):
        with patch("modules.slicing.service.orca.find_orca", return_value="/opt/orca"), \
                patch("modules.slicing.service.orca.slice_model", side_effect=fake_orca):
            return self.client.post(f"/api/estimates/{self.estimate.id}/slice/")

    def test_slices_with_the_printers_profile_and_spools(self):
        SlicingProfile.objects.create(printer=self.printer, settings=profiles.read_settings(SETTINGS), source_filename="x.gcode")
        response = self.slice()
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual((body["source"], body["total"]["print_time_seconds"], body["total"]["grams"]), ("SLICED", 2845, 11.6))
        # The spool's colour and type went to Orca, from the print's PLA slot
        self.assertEqual(fake_orca.asked[2][0][0], 0)
        self.assertEqual(fake_orca.asked[2][0][1]["filament_colour"], "#1E90FF")
        # The card keeps its place with the new estimate, which keeps the spool and its own model copy
        self.planned.refresh_from_db()
        sliced = self.planned.estimate
        self.assertEqual((sliced.id, sliced.assignments), (body["id"], {"1": self.blue.id}))
        self.assertTrue(Path(sliced.file.path).is_file())
        self.assertFalse(Estimate.objects.filter(id=self.estimate.id).exists())

    def test_model_slots_1_and_3_keep_their_numbers(self):
        # A MakerWorld project with objects on extruders 1 and 3: Orca needs a filament 3
        SlicingProfile.objects.create(printer=self.printer, settings=profiles.read_settings(SETTINGS), source_filename="x.gcode")
        black = Spool.objects.create(material="PETG", color_hex="#000000", color_name="Black", initial_weight_grams=1000, price=20)
        self.estimate.slots = [{"slot": 1, "type": "PLA", "color": "#FFFFFF"}, {"slot": 3, "type": "PETG", "color": "#000000"}]
        self.estimate.assignments = {"1": self.blue.id, "3": black.id}
        self.estimate.save()
        body = self.slice().json()
        asked = fake_orca.asked[2]
        self.assertEqual(len(asked), 3)
        # Slot 3's PETG spool takes the print's PETG slot; unused slot 2 gets no spool
        self.assertEqual((asked[0][1]["filament_colour"], asked[2][0], asked[2][1]["filament_type"]), ("#1E90FF", 1, "PETG"))
        self.assertEqual(asked[1][1], {})
        self.assertEqual([s["slot"] for s in body["slots"]], [1, 3])
        self.assertEqual(body["assignments"], {"1": self.blue.id, "3": black.id})

    def test_asks_for_a_printer_first(self):
        self.estimate.printer = None
        self.estimate.save()
        self.assertIn("Choose a printer", self.slice().json()["detail"])

    def test_asks_for_the_profile_first(self):
        response = self.slice()
        self.assertEqual(response.status_code, 400)
        self.assertIn("Settings → Modules", response.json()["detail"])

    def test_gone_while_the_module_is_off(self):
        ModuleSetting.objects.filter(module="slicing").update(enabled=False)
        self.assertEqual(self.slice().status_code, 404)

    def test_profile_read_from_the_printers_newest_print(self):
        history = {"result": {"jobs": [
            {"filename": "gone.gcode", "exists": False, "metadata": {"size": 10}},
            {"filename": "lower chain.gcode", "exists": True, "metadata": {"size": len(SETTINGS)}},
        ]}}

        class Reply:
            def json(self):
                return history

        with patch("modules.slicing.service.requests.get", return_value=Reply()), \
                patch("portfolio.views.fetch_gcode", return_value=SETTINGS) as fetch:
            response = self.client.post(f"/api/printers/{self.printer.id}/slicing-profile/")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()["source_filename"], response.json()["process"]),
                         ("lower chain.gcode", "0.20mm Standard @Creality Hi 0.4 nozzle"))
        self.assertEqual(fetch.call_args.args[1], "lower chain.gcode")

    def test_setup_says_whether_orca_was_found(self):
        SlicingSetup.objects.create(pk=1, orca_path="/nowhere/orca-slicer")
        body = self.client.get("/api/slicing/").json()
        self.assertEqual((body["orca_path"], body["orca_found"]), ("/nowhere/orca-slicer", None))


class ModelOnlyTests(SimpleTestCase):
    def test_project_settings_left_out_of_a_3mf(self):
        import zipfile
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            for name in ("3D/3dmodel.model", "Metadata/model_settings.config", "Metadata/project_settings.config",
                         "Metadata/slice_info.config", "Metadata/plate_1.gcode"):
                archive.writestr(name, "x")
        with tempfile.TemporaryDirectory() as work:
            source = Path(work) / "in" / "model.3mf"
            source.parent.mkdir()
            source.write_bytes(buffer.getvalue())
            from .service import model_only
            with zipfile.ZipFile(model_only(source, Path(work))) as archive:
                self.assertEqual(sorted(archive.namelist()), ["3D/3dmodel.model", "Metadata/model_settings.config"])
