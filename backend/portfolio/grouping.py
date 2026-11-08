"""
Suggests the print an ungrouped job belongs to, from the names jobs are
given (see gcode_meta.title_from_filename). Only ever a suggestion: nothing
is grouped until the user says so.

Two jobs look related when, once the copy numbers slicers append are dropped
('Grips-250x600-693b5 6', 'Hanger Rectangular (5)'), their names
  - are the same: the plates of one model, reprints, a failed first attempt;
  - start with the same two words: the parts of one project,
    'Grumpy Glow auto P-001 bool - Socket Body' and '... - Pin Slot 2';
  - or start with the same word and were printed within a day of each other:
    'Ditto Body - violet' then 'Ditto Eyes - Black'.
Tuned on a Creality Hi's print history, where looser rules (the same
printer within a few hours) paired up unrelated prints made on the same afternoon.
"""
import re
from dataclasses import dataclass
from datetime import timedelta

# How close in time two jobs sharing only their first word must be
SAME_SESSION = timedelta(hours=24)

# A copy number at the end of a name: ' 6', ' (5)', ' (1) (1)'
COPY_NUMBER = re.compile(r"(?:\s+\(?\d+\)?)+$")


def name_words(title):
    """'Grumpy Glow auto P-001 bool - Pin Slot 2 1' -> ['grumpy', 'glow', 'auto', 'p-001', 'bool', '-', 'pin', 'slot']"""
    return COPY_NUMBER.sub("", title.strip()).lower().split()


def shared_start(a, b):
    """How many leading words two word lists share."""
    count = 0
    for x, y in zip(a, b):
        if x != y:
            break
        count += 1
    return count


def meaningful(word):
    # A first word like 'B' or '54' says nothing about what was printed
    return len(word) >= 3 and not word.isdigit()


def related(a, b):
    """a, b: (words, started_at)."""
    (words_a, started_a), (words_b, started_b) = a, b
    if not words_a or not words_b:
        return False
    if words_a == words_b:
        return True
    shared = shared_start(words_a, words_b)
    if shared >= 2:
        return True
    return shared == 1 and meaningful(words_a[0]) and abs(started_a - started_b) <= SAME_SESSION


def common_name(titles):
    """What a new print of these jobs is called: the words their names start
    with, or the first name when they share none worth keeping."""
    split = [COPY_NUMBER.sub("", title.strip()).split() for title in titles]
    lowered = [[word.lower() for word in words] for words in split]
    shared = min(shared_start(lowered[0], other) for other in lowered[1:]) if len(split) > 1 else len(split[0])
    words = split[0][:shared]
    # Not ending on a separator: 'Grumpy Glow auto P-001 bool -'
    while words and not any(ch.isalnum() for ch in words[-1]):
        words.pop()
    return " ".join(words) or titles[0]


def same_model(name, title):
    """Whether a printed job's name looks like a planned model's: the same
    words, or the same first two ('Audi R8 Double Sided Keychain' and
    'Audi R8 keychain plate 1'), or the one meaningful word a short name has."""
    a, b = name_words(name), name_words(title)
    if not a or not b:
        return False
    shared = shared_start(a, b)
    return a == b or shared >= 2 or (shared == 1 and min(len(a), len(b)) == 1 and meaningful(a[0]))


@dataclass
class Suggestion:
    print_id: int | None  # an existing print to add to, or None for a new one
    name: str
    job_ids: list  # the other jobs a new print would group with this one

    def as_dict(self):
        return {"print": self.print_id, "name": self.name, "other_jobs": len(self.job_ids)}


class PrintSuggester:
    """Suggestions for every ungrouped job, worked out from one read of all jobs."""

    def __init__(self, jobs, print_names):
        # jobs: dicts with id, title, started_at, print_id and print_suggestion_dismissed
        self.jobs = [{**job, "words": name_words(job["title"])} for job in jobs]
        self.print_names = print_names

    @classmethod
    def load(cls):
        from .models import Print, PrintJob

        jobs = PrintJob.objects.values("id", "title", "started_at", "print_id", "print_suggestion_dismissed")
        return cls(list(jobs), dict(Print.objects.values_list("id", "name")))

    def for_job(self, job_id):
        job = next((j for j in self.jobs if j["id"] == job_id), None)
        if not job or job["print_id"] or job["print_suggestion_dismissed"]:
            return None
        key = (job["words"], job["started_at"])
        matches = [other for other in self.jobs if other["id"] != job_id and related(key, (other["words"], other["started_at"]))]

        # A print it looks like part of: the one with the related job closest in time
        grouped = [other for other in matches if other["print_id"] in self.print_names]
        if grouped:
            closest = min(grouped, key=lambda other: abs(other["started_at"] - job["started_at"]))
            return Suggestion(closest["print_id"], self.print_names[closest["print_id"]], [])

        # Or a new print, with the ungrouped jobs it looks related to
        loose = [other for other in matches if not other["print_id"] and not other["print_suggestion_dismissed"]]
        if loose:
            ordered = sorted([job, *loose], key=lambda j: j["started_at"])
            return Suggestion(None, common_name([j["title"] for j in ordered]), [other["id"] for other in loose])
        return None


def gallery_cards(jobs):
    """The gallery's cards for some jobs: ("print", id) for a print with any of
    them, ("job", id) for each one in no print. The most recently printed first,
    a print going by its newest job."""
    latest = {}
    for job in jobs.values("id", "print_id", "started_at"):
        card = ("print", job["print_id"]) if job["print_id"] else ("job", job["id"])
        latest[card] = max(latest.get(card, job["started_at"]), job["started_at"])
    return sorted(latest, key=lambda card: (latest[card], card[1]), reverse=True)
