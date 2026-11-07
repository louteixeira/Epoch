from datetime import datetime, timedelta, timezone

from django.contrib.auth.models import User
from django.db import connection
from django.test import SimpleTestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from .grouping import common_name, name_words, related
from .models import Print, Printer, PrintJob

DAY = datetime(2026, 9, 25, 9, tzinfo=timezone.utc)


def at(hours):
    return DAY + timedelta(hours=hours)


class RelatedNameTests(SimpleTestCase):
    """Names from a Creality Hi's print history, as title_from_filename gives them."""

    def looks_related(self, a, b, hours_apart=0):
        return related((name_words(a), at(0)), (name_words(b), at(hours_apart)))

    def test_copy_numbers_are_dropped(self):
        self.assertEqual(name_words("Grips-250x600-693b5 6"), ["grips-250x600-693b5"])
        self.assertEqual(name_words("Button KeychainV1 Fixed Rope (1) (1) Boolean"), ["button", "keychainv1", "fixed", "rope", "(1)", "(1)", "boolean"])
        self.assertEqual(name_words("Hanger Rectangular (5)"), ["hanger", "rectangular"])
        self.assertEqual(name_words("Grumpy Glow auto P-001 bool - Pin Slot 2 1")[-2:], ["pin", "slot"])
        self.assertEqual(name_words("54"), ["54"])

    def test_same_name_months_apart(self):
        self.assertTrue(self.looks_related("Bac OralB x2 v4", "Bac OralB x2 v4", hours_apart=24 * 90))
        self.assertTrue(self.looks_related("Grips-250x600-693b5 1", "Grips-250x600-693b5 6"))

    def test_parts_of_one_project(self):
        self.assertTrue(self.looks_related(
            "Grumpy Glow auto P-001 bool - Socket Body bool 1", "Grumpy Glow auto P-001 bool - Pin Slot 2 1", hours_apart=4
        ))
        self.assertTrue(self.looks_related("Button KeychainV1 Fixed Rope", "Button KeychainV1 Fixed Rope (1) (1) Boolean", hours_apart=19))

    def test_first_word_only_on_the_same_day(self):
        self.assertTrue(self.looks_related("Ditto Body - violet", "Ditto Eyes - Black", hours_apart=3))
        self.assertTrue(self.looks_related("Handsonkatie channel-i04 base", "Handsonkatie detaching-tool", hours_apart=17.5))
        self.assertFalse(self.looks_related("Handsonkatie channel-i04 base", "Handsonkatie standard-underware-connector", hours_apart=24 * 11))

    def test_unrelated_prints_made_the_same_afternoon(self):
        self.assertFalse(self.looks_related("Grumpy Glow auto P-001 bool - Pin Slot 2 1", "Magsafe with airpods v3", hours_apart=1.3))
        self.assertFalse(self.looks_related("Poop Bin", "Scraper", hours_apart=2))
        self.assertFalse(self.looks_related("Bac OralB x2 v4", "Support OralB x2 v13", hours_apart=3))
        # Short first words say nothing
        self.assertFalse(self.looks_related("B", "B side panel", hours_apart=1))

    def test_a_new_print_is_named_after_what_its_jobs_share(self):
        self.assertEqual(common_name([
            "Grumpy Glow auto P-001 bool - Socket Body bool 1",
            "Grumpy Glow auto P-001 bool - Socket Body 1 1",
            "Grumpy Glow auto P-001 bool - Pin Slot 2 1",
        ]), "Grumpy Glow auto P-001 bool")
        self.assertEqual(common_name(["Ditto Body - violet", "Ditto Eyes - Black"]), "Ditto")
        self.assertEqual(common_name(["Grips-250x600-693b5 1", "Grips-250x600-693b5 6"]), "Grips-250x600-693b5")
        self.assertEqual(common_name(["Flexitoy", "Flexitoy"]), "Flexitoy")


class PrintSuggestionTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        self.printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi")

    def job(self, title, hours, **fields):
        return PrintJob.objects.create(title=title, filename=f"{title}.gcode", printer=self.printer, started_at=at(hours), **fields)

    def suggestion(self, job):
        return self.client.get(f"/api/print-jobs/{job.id}/").data["print_suggestion"]

    def test_a_reprint_is_suggested_for_its_print(self):
        flexitoy = Print.objects.create(name="Flexitoy rex")
        self.job("Flexitoy", 0, print=flexitoy)
        reprint = self.job("Flexitoy", 24 * 30)
        self.assertEqual(self.suggestion(reprint), {"print": flexitoy.id, "name": "Flexitoy rex", "other_jobs": 0})

    def test_the_print_with_the_closest_related_job_is_suggested(self):
        march, october = Print.objects.create(name="Ditto"), Print.objects.create(name="Ditto again")
        self.job("Ditto Eyes - Black", 0, print=march)
        self.job("Ditto Eyes - Black", 24 * 200, print=october)
        eyes = self.job("Ditto Eyes - Black", 24 * 190)
        self.assertEqual(self.suggestion(eyes)["print"], october.id)

    def test_related_loose_jobs_are_suggested_as_a_new_print(self):
        body = self.job("Grumpy Glow auto P-001 bool - Socket Body bool 1", 0)
        self.job("Grumpy Glow auto P-001 bool - Pin Slot 2 1", 4)
        self.job("Magsafe with airpods v3", 5)
        self.assertEqual(self.suggestion(body), {"print": None, "name": "Grumpy Glow auto P-001 bool", "other_jobs": 1})

    def test_nothing_is_suggested_for_a_job_on_its_own(self):
        self.assertIsNone(self.suggestion(self.job("Spongebob", 0)))

    def test_grouped_jobs_get_no_suggestion(self):
        flexitoy = Print.objects.create(name="Flexitoy")
        grouped = self.job("Flexitoy", 0, print=flexitoy)
        self.job("Flexitoy", 1)
        self.assertIsNone(self.suggestion(grouped))

    def test_accepting_adds_the_job_to_the_print(self):
        flexitoy = Print.objects.create(name="Flexitoy")
        self.job("Flexitoy", 0, print=flexitoy)
        reprint = self.job("Flexitoy", 24)
        response = self.client.post(f"/api/print-jobs/{reprint.id}/accept_print_suggestion/")
        self.assertEqual((response.data["print"], response.data["print_title"]), (flexitoy.id, "Flexitoy"))
        self.assertIsNone(response.data["print_suggestion"])

    def test_accepting_a_new_print_groups_the_related_jobs(self):
        body = self.job("Ditto Body - violet", 0)
        eyes = self.job("Ditto Eyes - Black", 3)
        response = self.client.post(f"/api/print-jobs/{eyes.id}/accept_print_suggestion/")
        made = Print.objects.get()
        self.assertEqual((made.name, set(made.jobs.all())), ("Ditto", {body, eyes}))
        self.assertEqual(response.data["print_title"], "Ditto")

    def test_accepting_without_a_suggestion_is_refused(self):
        response = self.client.post(f"/api/print-jobs/{self.job('Spongebob', 0).id}/accept_print_suggestion/")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Print.objects.exists())

    def test_a_dismissed_suggestion_stays_dismissed(self):
        first = self.job("Flexitoy", 0)
        second = self.job("Flexitoy", 1)
        response = self.client.post(f"/api/print-jobs/{second.id}/dismiss_print_suggestion/")
        self.assertIsNone(response.data["print_suggestion"])
        # Nor is it offered to the job it was paired with
        self.assertIsNone(self.suggestion(first))

    def test_a_job_taken_out_of_a_print_is_not_suggested_back(self):
        flexitoy = Print.objects.create(name="Flexitoy")
        self.job("Flexitoy", 0, print=flexitoy)
        legs = self.job("Flexitoy", 1, print=flexitoy)
        self.client.post(f"/api/prints/{flexitoy.id}/remove_jobs/", {"job_ids": [legs.id]}, format="json")
        self.assertIsNone(self.suggestion(legs))

    def test_ungrouped_jobs_are_not_suggested_back_together(self):
        flexitoy = Print.objects.create(name="Flexitoy")
        body = self.job("Flexitoy", 0, print=flexitoy)
        self.job("Flexitoy", 1, print=flexitoy)
        self.client.delete(f"/api/prints/{flexitoy.id}/")
        self.assertIsNone(self.suggestion(body))

    def test_a_list_of_jobs_reads_the_names_once(self):
        for hour in range(6):
            self.job("Flexitoy", hour)
        with CaptureQueriesContext(connection) as queries:
            listed = self.client.get("/api/print-jobs/?page=1&page_size=6").data["results"]
        self.assertTrue(all(job["print_suggestion"]["other_jobs"] == 5 for job in listed))
        name_reads = [q for q in queries if '"print_suggestion_dismissed" FROM "portfolio_printjob"' in q["sql"]]
        self.assertEqual(len(name_reads), 1)
