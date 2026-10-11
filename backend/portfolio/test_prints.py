import base64
import shutil
import tempfile
import time
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import Client, SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from .gcode_meta import parse_gcode_metadata, parse_thumbnail, title_from_filename
from .media import LINK_LIFETIME_SECONDS
from .models import Printer, PrintJob
from .test_spools import GREEN_GCODE, moonraker

SMALL_PNG = b"\x89PNG small preview"
LARGE_PNG = b"\x89PNG large preview" * 20


def thumbnail_block(size, image):
    """A preview picture the way Creality Print writes it at the top of the G-code."""
    encoded = base64.b64encode(image).decode()
    lines = [f"; {encoded[i:i + 78]}" for i in range(0, len(encoded), 78)]
    return "\n".join([
        "; THUMBNAIL_BLOCK_START",
        ";",
        f"; thumbnail begin {size}x{size} {len(encoded)}",
        *lines,
        "; thumbnail end",
        "; THUMBNAIL_BLOCK_END",
        "",
    ])


GCODE_WITH_PREVIEWS = thumbnail_block(96, SMALL_PNG) + thumbnail_block(300, LARGE_PNG) + GREEN_GCODE


class ParseThumbnailTests(SimpleTestCase):
    def test_takes_the_largest_preview(self):
        self.assertEqual(parse_thumbnail(GCODE_WITH_PREVIEWS), LARGE_PNG)

    def test_gcode_without_a_preview(self):
        self.assertIsNone(parse_thumbnail(GREEN_GCODE))
        self.assertIsNone(parse_thumbnail(""))

    def test_a_preview_with_the_wrong_length_does_not_stop_the_read(self):
        # The library asserts on the length a preview declares
        odd = thumbnail_block(300, LARGE_PNG).replace("300x300 ", "300x300 9")
        self.assertEqual(parse_thumbnail(odd), LARGE_PNG)
        self.assertEqual(parse_gcode_metadata(GREEN_GCODE + odd)["print_time_seconds"], 7200)


class TitleFromFilenameTests(SimpleTestCase):
    def test_creality_print_names(self):
        # Filenames from a Creality Hi's print history
        for filename, title in {
            "Ditto+Body+-+violet.stl_PLA_2h32m32s.gcode": "Ditto Body - violet",
            "obj_1_MeshBody1.stl_PLA_38m19s.gcode": "MeshBody1",
            "obj_9_CableLoop_6x3_SM_oG-UW_v1.0.STEP.stl_PLA_1h38m17s.gcode": "CableLoop 6x3 SM oG-UW v1.0",
            "grips-250x600-693b5.stl_1_PLA_2h2m49s.gcode": "Grips-250x600-693b5 1",
            "Oral-B_toothbrush_case_L.stl_PLA_1h14m41s.gcode": "Oral-B toothbrush case L",
            "Anhaenger_Knochen_Halsband AMS.3mf_PLA_12m41s.gcode": "Anhaenger Knochen Halsband AMS",
            "loop tyer 2 versione unico.stl.stl_PLA_11m3s.gcode": "Loop tyer 2 versione unico",
            "Desk Organizer_stp.step_PLA_2h15m16s.gcode": "Desk Organizer stp",
            "flexitoy_PETG_2h58m19s.gcode": "Flexitoy",
            "Ditto+Eyes+-+Black.stl_PLA_50s.gcode": "Ditto Eyes - Black",
            ".Laptop Stand.3mf/Laptop Stand_plate_1.gcode": "Laptop Stand plate 1",
        }.items():
            self.assertEqual(title_from_filename(filename), title)

    def test_other_names_are_only_tidied(self):
        self.assertEqual(title_from_filename("benchy.gcode"), "Benchy")
        self.assertEqual(title_from_filename("my_vase-v2.gcode"), "My vase-v2")
        self.assertEqual(title_from_filename(".gcode"), ".gcode")


class PrintPictureTests(APITestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        settings = override_settings(MEDIA_ROOT=self.media)
        settings.enable()
        self.addCleanup(settings.disable)

        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi", moonraker_host="10.0.0.3")

    def sync(self, gcodes):
        with moonraker(gcodes) as get:
            response = self.client.post(f"/api/printers/{self.printer.id}/sync_history/")
        self.assertEqual(response.status_code, 200, response.data)
        return [call.args[0] for call in get.call_args_list]

    def fetch(self, link):
        """(status, content) of a media link, opened like a browser would: without the login token."""
        response = Client().get(link)
        content = b"".join(response.streaming_content) if response.status_code == 200 else b""
        response.close()
        return response.status_code, content

    def test_sync_keeps_the_preview_and_a_readable_title(self):
        self.sync({"Ditto+Body+-+violet.stl_PLA_2h32m32s.gcode": GCODE_WITH_PREVIEWS})

        job = PrintJob.objects.get()
        self.assertEqual(job.title, "Ditto Body - violet")
        self.assertEqual(job.thumbnail.read(), LARGE_PNG)

        link = self.client.get(f"/api/print-jobs/{job.id}/").data["thumbnail"]
        self.assertTrue(link.startswith(f"/media/print_thumbnails/{job.id}.png?"), link)
        self.assertEqual(self.fetch(link), (200, LARGE_PNG))
        # Shown next to the print when picking a spool for its filament
        unassigned = self.client.get("/api/print-job-spools/unassigned/").data
        self.assertEqual(unassigned[0]["jobs"][0]["thumbnail"], link)

    def test_pictures_are_only_served_through_a_signed_link(self):
        self.sync({"ditto.gcode": GCODE_WITH_PREVIEWS, "bowl.gcode": GCODE_WITH_PREVIEWS})
        ditto, bowl = (job["thumbnail"] for job in self.client.get("/api/print-jobs/").data)
        path, signature = ditto.split("?")

        self.assertEqual(self.fetch(ditto)[0], 200)
        self.assertEqual(self.fetch(path)[0], 403)
        self.assertEqual(self.fetch(f"{path}?{signature[:-1]}")[0], 403)
        # A link is for one file only
        self.assertEqual(self.fetch(f"{bowl.split('?')[0]}?{signature}")[0], 403)

    def test_a_picture_link_expires(self):
        self.sync({"ditto.gcode": GCODE_WITH_PREVIEWS})
        link = self.client.get("/api/print-jobs/").data[0]["thumbnail"]

        with patch("portfolio.media.time.time", return_value=time.time() + 2 * LINK_LIFETIME_SECONDS):
            self.assertEqual(self.fetch(link)[0], 403)
            # By then the API hands out a new one
            self.assertEqual(self.fetch(self.client.get("/api/print-jobs/").data[0]["thumbnail"])[0], 200)

    def test_preview_is_only_fetched_once(self):
        gcodes = {"ditto.gcode": GCODE_WITH_PREVIEWS}
        first = self.sync(gcodes)
        second = self.sync(gcodes)
        # The first sync reads the file twice: the top for the picture, the end for the filament
        self.assertEqual(len(first) - len(second), 1)
        self.assertEqual(PrintJob.objects.get().thumbnail.read(), LARGE_PNG)

    def test_print_without_a_preview_has_no_picture(self):
        self.sync({"ditto.gcode": GREEN_GCODE})
        self.assertIsNone(self.client.get("/api/print-jobs/").data[0]["thumbnail"])

    def test_a_renamed_print_keeps_its_title_on_resync(self):
        gcodes = {"prt0001.stl_PLA_2h16m2s.gcode": GREEN_GCODE}
        self.sync(gcodes)
        job = PrintJob.objects.get()
        self.assertEqual(job.title, "Prt0001")

        response = self.client.patch(f"/api/print-jobs/{job.id}/", {"print_name": "Belt hanger"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.sync(gcodes)

        job.refresh_from_db()
        self.assertEqual(job.title, "Belt hanger")

    def test_a_title_cannot_be_blank(self):
        self.sync({"ditto.gcode": GREEN_GCODE})
        job = PrintJob.objects.get()
        response = self.client.patch(f"/api/print-jobs/{job.id}/", {"print_name": " "}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_deleting_a_print_removes_its_picture(self):
        self.sync({"ditto.gcode": GCODE_WITH_PREVIEWS})
        job = PrintJob.objects.get()
        path = job.thumbnail.path

        self.client.delete(f"/api/print-jobs/{job.id}/")

        with self.assertRaises(FileNotFoundError):
            open(path)
