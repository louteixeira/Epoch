import shutil
import tempfile
from datetime import datetime, timedelta, timezone

from django.contrib.auth.models import User
from django.core.files.base import ContentFile
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Print, Printer, PrintJob, PrintJobSpool, Spool

START = datetime(2026, 10, 8, 9, tzinfo=timezone.utc)


class PrintGroupTests(APITestCase):
    """Print jobs grouped into the one print they made, as the plates of a
    Flexitoy or the parts of a Grumpy Glow."""

    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(
            name="Hi", brand="Creality", model="Hi", power_rating_watts=1000, electricity_cost_per_kwh=0.25
        )
        self.spool = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White", price=20)
        self.body = self.job("Flexitoy", hours=0, grams=147, seconds=7200)
        self.legs = self.job("Flexitoy", hours=26, grams=53, seconds=3600)
        self.failed = self.job("Flexitoy", hours=-2, grams=5, seconds=600, outcome="FAILURE")

    def job(self, title, hours, grams, seconds, outcome="SUCCESS"):
        job = PrintJob.objects.create(
            title=title, filename=f"{title}.gcode", printer=self.printer, outcome=outcome,
            started_at=START + timedelta(hours=hours), print_time_seconds=seconds, material_used_g=grams,
        )
        PrintJobSpool.objects.create(print_job=job, spool=self.spool, material_used_g=grams)
        return job

    def group(self, *jobs, **data):
        response = self.client.post("/api/prints/", {"job_ids": [job.id for job in jobs], **data}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def test_grouping_names_the_print_after_its_first_job(self):
        self.failed.title = "Flexitoy test"
        self.failed.save()
        made = self.group(self.legs, self.body, self.failed)
        self.assertEqual(made["name"], "Flexitoy test")
        self.assertEqual(set(Print.objects.get().jobs.all()), {self.body, self.legs, self.failed})

    def test_a_given_name_is_kept(self):
        self.assertEqual(self.group(self.body, name="Grumpy Glow")["name"], "Grumpy Glow")

    def test_totals_count_every_job_failures_included(self):
        made = self.group(self.body, self.legs, self.failed)
        self.assertEqual((made["job_count"], made["successful_jobs"]), (3, 2))
        self.assertEqual(made["print_time_seconds"], 7200 + 3600 + 600)
        self.assertEqual(made["material_used_g"], 205)
        # Filament at €20 a kilo, and the printer's kilowatt at €0.25 an hour
        self.assertEqual(made["cost"]["filament_cost"], round(2.94 + 1.06 + 0.1, 2))
        self.assertEqual(made["cost"]["electricity_cost"], round(0.5 + 0.25 + 0.04, 2))
        self.assertEqual(made["first_started_at"], self.failed.started_at.isoformat().replace("+00:00", "Z"))
        self.assertEqual(made["last_started_at"], self.legs.started_at.isoformat().replace("+00:00", "Z"))

    def test_a_print_needs_jobs(self):
        response = self.client.post("/api/prints/", {"name": "Empty"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Print.objects.exists())

    def test_jobs_say_which_print_they_are_part_of(self):
        made = self.group(self.body)
        job = self.client.get(f"/api/print-jobs/{self.body.id}/").data
        self.assertEqual((job["print"], job["print_title"]), (made["id"], "Flexitoy"))
        self.assertIsNone(self.client.get(f"/api/print-jobs/{self.legs.id}/").data["print"])

    def test_a_print_lists_its_jobs_newest_first(self):
        made = self.group(self.body, self.failed)
        listed = self.client.get(f"/api/print-jobs/?print={made['id']}").data
        self.assertEqual([job["id"] for job in listed], [self.body.id, self.failed.id])

    def test_adding_a_job_moves_it_and_drops_the_print_it_leaves_empty(self):
        first = self.group(self.body)
        alone = self.group(self.legs)
        response = self.client.post(f"/api/prints/{first['id']}/add_jobs/", {"job_ids": [self.legs.id]}, format="json")
        self.assertEqual(response.data["job_count"], 2)
        self.assertFalse(Print.objects.filter(id=alone["id"]).exists())

    def test_grouping_jobs_from_another_print_keeps_the_jobs_it_still_has(self):
        both = self.group(self.body, self.legs)
        self.group(self.legs)
        self.assertEqual(list(Print.objects.get(id=both["id"]).jobs.all()), [self.body])

    def test_removing_a_job_keeps_the_job(self):
        made = self.group(self.body, self.legs)
        response = self.client.post(f"/api/prints/{made['id']}/remove_jobs/", {"job_ids": [self.legs.id]}, format="json")
        self.assertEqual(response.data["job_count"], 1)
        self.legs.refresh_from_db()
        self.assertIsNone(self.legs.print)

    def test_removing_the_last_job_ungroups_the_print(self):
        made = self.group(self.body)
        response = self.client.post(f"/api/prints/{made['id']}/remove_jobs/", {"job_ids": [self.body.id]}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data)
        self.assertFalse(Print.objects.exists())

    def test_only_its_own_jobs_can_be_removed(self):
        made = self.group(self.body)
        response = self.client.post(f"/api/prints/{made['id']}/remove_jobs/", {"job_ids": [self.legs.id]}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_unknown_jobs_are_refused(self):
        made = self.group(self.body)
        response = self.client.post(f"/api/prints/{made['id']}/add_jobs/", {"job_ids": [999]}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_ungrouping_keeps_the_jobs(self):
        made = self.group(self.body, self.legs)
        self.assertEqual(self.client.delete(f"/api/prints/{made['id']}/").status_code, 204)
        self.assertEqual(PrintJob.objects.filter(print=None).count(), 3)

    def test_deleting_its_last_job_drops_the_print(self):
        self.group(self.body)
        self.client.delete(f"/api/print-jobs/{self.body.id}/")
        self.assertFalse(Print.objects.exists())

    def test_renaming(self):
        made = self.group(self.body)
        response = self.client.patch(f"/api/prints/{made['id']}/", {"name": "Flexi rex"}, format="json")
        self.assertEqual(response.data["name"], "Flexi rex")

    def test_prints_are_listed_most_recently_printed_first(self):
        older = self.group(self.failed)
        newer = self.group(self.legs)
        self.assertEqual([p["id"] for p in self.client.get("/api/prints/").data], [newer["id"], older["id"]])


class PrintPictureTests(APITestCase):
    """A print without a picture of its own shows a preview from one of its jobs."""

    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        settings = override_settings(MEDIA_ROOT=media)
        settings.enable()
        self.addCleanup(settings.disable)
        self.ditto = Print.objects.create(name="Ditto")

    def job(self, title, grams, hours, outcome="SUCCESS"):
        job = PrintJob.objects.create(
            title=title, filename=f"{title}.gcode", print=self.ditto, outcome=outcome,
            material_used_g=grams, started_at=START + timedelta(hours=hours),
        )
        job.thumbnail.save(f"{title}.png", ContentFile(b"PNG preview of " + title.encode()))
        return job

    def thumbnail(self):
        return self.client.get(f"/api/prints/{self.ditto.id}/").data["thumbnail"]

    def test_the_job_with_the_most_filament_shows(self):
        self.job("Eyes", 4, hours=0)
        body = self.job("Body", 60, hours=1)
        self.job("Eyes again", 4, hours=2)
        self.assertEqual(self.thumbnail(), body.thumbnail_url)

    def test_the_newest_of_jobs_that_weigh_the_same(self):
        self.job("Body", 60, hours=0)
        reprint = self.job("Body reprint", 60, hours=5)
        self.assertEqual(self.thumbnail(), reprint.thumbnail_url)

    def test_jobs_without_a_preview_are_passed_over(self):
        eyes = self.job("Eyes", 4, hours=0)
        PrintJob.objects.create(title="Body", filename="Body.gcode", print=self.ditto, material_used_g=60, started_at=START)
        self.assertEqual(self.thumbnail(), eyes.thumbnail_url)

    def test_no_preview_at_all(self):
        PrintJob.objects.create(title="Body", filename="Body.gcode", print=self.ditto, material_used_g=60, started_at=START)
        self.assertIsNone(self.thumbnail())


class GalleryTests(APITestCase):
    """The Creations gallery: one card for a print, one for each job in no print."""

    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.spool = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White")
        self.flexitoy = Print.objects.create(name="Flexitoy")
        self.body = self.job("Flexitoy body", 1, print=self.flexitoy)
        self.legs = self.job("Flexitoy legs", 30, print=self.flexitoy)
        self.vase = self.job("Vase", 20)
        self.benchy = self.job("Benchy", 40)
        self.failed = self.job("Failed alone", 50, outcome="FAILURE")
        # Only failures: nothing to show
        self.job("Bust", 45, outcome="FAILURE", print=Print.objects.create(name="Bust"))

    def job(self, title, hours, spool=True, **fields):
        job = PrintJob.objects.create(
            title=title, filename=f"{title}.gcode", started_at=START + timedelta(hours=hours), material_used_g=10, **fields
        )
        if spool:
            PrintJobSpool.objects.create(print_job=job, spool=self.spool, material_used_g=10)
        return job

    def cards(self, query=""):
        data = self.client.get(f"/api/print-jobs/gallery/{query}").data
        results = data["results"] if "results" in data else data
        return [card["print"]["name"] if card["type"] == "print" else card["job"]["title"] for card in results]

    def test_a_print_is_one_card_placed_by_its_newest_job(self):
        self.assertEqual(self.cards(), ["Benchy", "Flexitoy", "Vase"])

    def test_cards_are_paged(self):
        page = self.client.get("/api/print-jobs/gallery/?page=2&page_size=2").data
        self.assertEqual((page["count"], page["total_pages"]), (3, 2))
        self.assertEqual([card["job"]["title"] for card in page["results"]], ["Vase"])

    def test_a_print_card_carries_its_totals(self):
        card = next(c for c in self.client.get("/api/print-jobs/gallery/").data if c["type"] == "print")
        self.assertEqual((card["print"]["job_count"], card["print"]["material_used_g"]), (2, 20))

    def test_needing_a_spool(self):
        self.job("Lid", 35, spool=False, print=self.flexitoy)
        self.job("Coaster", 5, spool=False)
        self.assertEqual(self.cards("?needs_spool=1"), ["Flexitoy", "Coaster"])
        flexitoy = next(c for c in self.client.get("/api/print-jobs/gallery/").data if c["type"] == "print")
        self.assertTrue(flexitoy["print"]["needs_spool"])
        summary = self.client.get("/api/print-jobs/summary/").data
        self.assertEqual((summary["gallery_cards"], summary["gallery_cards_needing_spool"]), (4, 2))

    def test_merging_prints_into_one(self):
        other = Print.objects.create(name="Flexitoy again")
        self.vase.print = other
        self.vase.save()
        response = self.client.post(
            f"/api/prints/{self.flexitoy.id}/add_jobs/", {"job_ids": [self.benchy.id], "print_ids": [other.id]}, format="json"
        )
        self.assertEqual(response.data["job_count"], 4)
        self.assertFalse(Print.objects.filter(id=other.id).exists())
        self.assertEqual(self.cards(), ["Flexitoy"])

    def test_merging_an_unknown_print_is_refused(self):
        response = self.client.post(f"/api/prints/{self.flexitoy.id}/add_jobs/", {"print_ids": [999]}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_searching_by_name(self):
        self.assertEqual(self.cards("?search=benchy"), ["Benchy"])
        # A print matches by its name, or by one of its jobs'
        self.assertEqual(self.cards("?search=flexitoy"), ["Flexitoy"])
        self.assertEqual(self.cards("?search=LEGS"), ["Flexitoy"])
        # Every word must match
        self.assertEqual(self.cards("?search=flexitoy+body"), ["Flexitoy"])
        self.assertEqual(self.cards("?search=vase+body"), [])
        self.assertEqual(self.cards("?search=nothing"), [])
