from datetime import datetime, timedelta, timezone as dt_timezone
from urllib.parse import urlsplit

from django.core.validators import MinValueValidator
from django.db import models, transaction
from django.utils import timezone

from .costs import compute_cost
from .gcode_meta import color_distance, parse_hex_color
from .materials import DEFAULT_MATERIAL, MATERIAL_CHOICES, material_code, round_grams

# When a slot's first known spool went in: before any print
LOADED_ALL_ALONG = datetime(2000, 1, 1, tzinfo=dt_timezone.utc)

# Largest squared RGB distance at which two colours still count as the same
# filament: about 63 steps in total, so near-identical shades only
COLOR_MATCH_THRESHOLD = 4000
# For a spool loaded in the printer: any shade of its colour family, as slicers
# and spool presets rarely agree on the hex (about 155 steps in total)
LOADED_COLOR_MATCH_THRESHOLD = 24000


class Printer(models.Model):
    """
    A 3D printer used for printing.
    """

    name = models.CharField(max_length=100, help_text="Nickname for the printer")

    brand = models.CharField(max_length=100, help_text="Manufacturer (e.g. Creality)")

    model = models.CharField(max_length=100, help_text="Model (e.g. Ender 3 V2)")

    photo = models.ImageField(upload_to="printer_photos", blank=True, null=True)

    moonraker_host = models.CharField(max_length=255, default="", blank=True, help_text="IP or hostname of Moonraker server")

    moonraker_port = models.IntegerField(default=7125, help_text="Port of Moonraker server")

    camera_url = models.CharField(
        max_length=500, default="", blank=True,
        help_text="Camera stream address, when Epoch can't find the camera itself",
    )

    power_rating_watts = models.IntegerField(
        default=150, help_text="Average power consumption in Watts"
    )

    electricity_cost_per_kwh = models.DecimalField(
        max_digits=6, decimal_places=4, default=0.25, help_text="Electricity cost per kWh, in the app's currency"
    )

    mounted_spool = models.ForeignKey(
        "Spool",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mounted_printers",
        help_text="Filament spool currently loaded in the printer"
    )

    last_synced_at = models.DateTimeField(
        null=True, blank=True, editable=False, help_text="When its print history was last imported"
    )

    @property
    def moonraker_url(self):
        """Base URL of the printer's Moonraker API; hosts without a scheme are plain http, and a
        port typed into the host wins over moonraker_port."""
        host = self.moonraker_host.strip().rstrip("/")
        if not host.startswith(("http://", "https://")):
            host = f"http://{host}"
        try:
            if urlsplit(host).port:
                return host
        except ValueError:
            pass  # not a port; requests then reports the bad address
        return f"{host}:{self.moonraker_port}"

    def __str__(self):
        return f"{self.name} ({self.brand} {self.model})"


class PrinterSlot(models.Model):
    """
    A filament slot on a printer (one position of its multi-filament unit) and
    the spool loaded in it.
    """

    printer = models.ForeignKey(Printer, on_delete=models.CASCADE, related_name="slots")

    code = models.CharField(max_length=20, help_text="Slot as the printer names it, e.g. T1A")

    spool = models.ForeignKey(
        "Spool", on_delete=models.SET_NULL, null=True, blank=True, related_name="printer_slots"
    )

    # What the printer last reported in the slot, to notice when that changes
    seen_material = models.CharField(max_length=20, blank=True, default="")

    seen_color = models.CharField(max_length=7, blank=True, default="")

    seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["printer", "code"], name="unique_slot_per_printer"),
        ]

    def link(self, spool, at=None):
        """Puts the spool in the slot (None empties it), ending what was loaded before.
        A slot's first spool counts as loaded all along, as nothing else is known about it."""
        if spool == self.spool:
            return
        at = at or timezone.now()
        loaded_at = at if self.loads.exists() else LOADED_ALL_ALONG
        self.loads.filter(unloaded_at=None).update(unloaded_at=at)
        if spool:
            self.loads.create(spool=spool, loaded_at=loaded_at)
        self.spool = spool
        self.save(update_fields=["spool"])

    def observe(self, material, color):
        """Records what the printer reports in the slot. A link the report contradicts
        is ended: the slot turned empty, or its material or colour changed."""
        material, color = material or "", color or ""
        changed = self.seen_at and (material.upper(), color.upper()) != (self.seen_material.upper(), self.seen_color.upper())
        if self.spool and (not material or changed):
            self.link(None)
        self.seen_material, self.seen_color, self.seen_at = material, color, timezone.now()
        self.save(update_fields=["seen_material", "seen_color", "seen_at"])

    @transaction.atomic
    def swap(self, old, new, at, ran_out):
        """
        The old spool came out of the slot at `at` and the new one went in. Filament
        Epoch matched to the old spool from then on moves to the new one; filament
        the user assigned stays. A spool that ran out leaves the inventory.
        """
        load = self.loads.filter(spool=old, loaded_at__lte=at).filter(
            models.Q(unloaded_at=None) | models.Q(unloaded_at__gt=at)
        ).first()
        if not load:
            raise ValueError(f"{old} wasn't in {self.code} then.")
        until = load.unloaded_at
        if until is None:
            self.link(new, at=at)
        else:
            # A swap found later: the spool that followed went in earlier than recorded
            load.unloaded_at = at
            load.save(update_fields=["unloaded_at"])
            following = self.loads.filter(spool=new, loaded_at=until).first()
            if following:
                following.loaded_at = at
                following.save(update_fields=["loaded_at"])
            else:
                self.loads.create(spool=new, loaded_at=at, unloaded_at=until)

        items = PrintJobSpool.objects.filter(
            source=PrintJobSpool.Source.AUTO, spool=old,
            print_job__printer=self.printer, print_job__started_at__gte=at,
        )
        if until:
            items = items.filter(print_job__started_at__lt=until)
        items.update(spool=new)
        if ran_out:
            old.archive()

    def __str__(self):
        return f"{self.printer.name} {self.code}"


class SpoolLoad(models.Model):
    """A spool's time in a printer slot: the slot's history, so each print is
    matched to the spool that was loaded when it ran."""

    slot = models.ForeignKey(PrinterSlot, on_delete=models.CASCADE, related_name="loads")

    spool = models.ForeignKey("Spool", on_delete=models.CASCADE, related_name="loads")

    loaded_at = models.DateTimeField()

    # Empty while it's still in the slot
    unloaded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["loaded_at"]

    def __str__(self):
        return f"{self.spool} in {self.slot}"


class SpoolQuerySet(models.QuerySet):
    def active(self):
        return self.filter(archived_at__isnull=True)

    def best_match(self, material, color_hex, printer=None, at=None):
        """
        The spool matching a slicer's filament: same material, and the exact
        colour or else the closest one that's still visibly similar. Empty
        spools are skipped. In order:

        1. a spool loaded in the printer's filament slots (when the print ran,
           for one that ran at `at`, even one that has since left the inventory);
        2. the spool the user last chose by hand for this filament;
        3. a loaded spool of a similar shade, as slicer and spool colours rarely agree exactly;
        4. the rest of the inventory.

        Among equally good matches, a spool already in use wins over a fresh one, then the oldest.
        """
        material = material_code(material)
        if not material or not color_hex:
            return None
        usable = [
            spool
            for spool in self.active().filter(material__iexact=material).prefetch_related("print_job_items")
            if spool.remaining_weight_grams > 0
        ]
        usable.sort(key=lambda spool: (spool.used_weight_grams == 0, spool.id))
        if printer and at:
            loads = SpoolLoad.objects.filter(slot__printer=printer, loaded_at__lte=at).filter(
                models.Q(unloaded_at=None) | models.Q(unloaded_at__gt=at)
            )
            loaded = list(Spool.objects.filter(id__in=loads.values("spool_id"), material__iexact=material).order_by("id"))
        else:
            loaded_ids = set(printer.slots.values_list("spool_id", flat=True)) if printer else set()
            loaded = [spool for spool in usable if spool.id in loaded_ids]
        return (
            closest_color(loaded, color_hex)
            or self._chosen_before(material, color_hex, usable)
            or closest_color(loaded, color_hex, LOADED_COLOR_MATCH_THRESHOLD)
            or closest_color(usable, color_hex)
        )

    def _chosen_before(self, material, color_hex, usable):
        """The usable spool the user last assigned by hand to filament of this material and colour."""
        usable_ids = {spool.id: spool for spool in usable}
        chosen = PrintJobSpool.objects.filter(
            source=PrintJobSpool.Source.MANUAL, slicer_color__iexact=color_hex, spool__in=usable_ids
        ).order_by("-id").values_list("spool_id", "slicer_material")
        return next((usable_ids[spool_id] for spool_id, slicer_material in chosen if material_code(slicer_material) == material), None)


def closest_color(spools, color_hex, threshold=COLOR_MATCH_THRESHOLD):
    """The first spool of the exact colour, else the first of the closest one within the threshold."""
    exact = next((spool for spool in spools if spool.color_hex.lower() == color_hex.lower()), None)
    if exact:
        return exact

    target = parse_hex_color(color_hex)
    if not target:
        return None
    best, best_dist = None, threshold
    for spool in spools:
        rgb = parse_hex_color(spool.color_hex)
        if rgb and (dist := color_distance(target, rgb)) < best_dist:
            best, best_dist = spool, dist
    return best


class Spool(models.Model):
    """
    An actual physical spool owned by the user.
    """

    objects = SpoolQuerySet.as_manager()

    material = models.CharField(max_length=20, choices=MATERIAL_CHOICES, default=DEFAULT_MATERIAL)

    color_hex = models.CharField(
        max_length=7, default="#000000", help_text="Hex code for UI display"
    )

    color_name = models.CharField(max_length=50, default="Black")

    brand = models.CharField(max_length=50, default="Generic")

    initial_weight_grams = models.IntegerField(
        default=1000, validators=[MinValueValidator(1)], help_text="Initial weight in grams"
    )

    price = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, help_text="Price paid for the spool, in the app's currency"
    )

    archived_at = models.DateTimeField(
        null=True, blank=True, help_text="Set when a spool with print history is removed from the inventory"
    )

    def archive(self):
        """Takes the spool out of the inventory and off the printers; its print history stays."""
        self.archived_at = timezone.now()
        self.save(update_fields=["archived_at"])
        self.mounted_printers.update(mounted_spool=None)
        for slot in self.printer_slots.all():
            slot.link(None)

    @property
    def remaining_weight_grams(self):
        return max(0, round_grams(self.initial_weight_grams - self.used_weight_grams))

    @property
    def used_weight_grams(self):
        # Sum up material used in print job spool items
        return round_grams(sum(item.material_used_g for item in self.print_job_items.all()))

    def __str__(self):
        return f"{self.color_name} {self.material}"


class PrintQuerySet(models.QuerySet):
    def without_jobs(self):
        return self.filter(jobs=None)


class Print(models.Model):
    """
    One printed thing, made by one or more print jobs: its plates, its parts,
    and the attempts that failed on the way.
    """

    objects = PrintQuerySet.as_manager()

    name = models.CharField(max_length=255, help_text="Name of the print")

    reference_url = models.URLField(
        max_length=500, blank=True, null=True, help_text="URL to the reference model"
    )

    description = models.TextField(
        blank=True, null=True, help_text="Description of the print"
    )

    category = models.ForeignKey(
        "PrintCategory", on_delete=models.SET_NULL, null=True, blank=True, related_name="prints"
    )

    image = models.ImageField(upload_to="print_images", blank=True, null=True)

    def __str__(self):
        return self.name


class PrintCategory(models.Model):
    """
    Category of a print.
    """

    name = models.CharField(max_length=255, help_text="Name of the category")

    color_hex = models.CharField(
        max_length=7, default="#000000", help_text="Hex code for UI display"
    )

    def __str__(self):
        return self.name


class PrintJobQuerySet(models.QuerySet):
    def needing_spool(self):
        """Prints with filament that isn't tied to a spool, or with no filament recorded at all."""
        return self.filter(spool_items__spool=None).distinct()

    def needing_verdict(self):
        """Recently finished jobs the printer called done that the user hasn't judged yet."""
        since = timezone.now() - PrintJob.VERDICT_WINDOW
        return self.filter(outcome="SUCCESS", rating=None, ended_at__gte=since)


class PrintJob(models.Model):
    """
    Log of a deducted print.
    """

    objects = PrintJobQuerySet.as_manager()

    OUTCOME_CHOICES = [
        ("SUCCESS", "Success"),
        ("FAILURE", "Failure"),
        ("ABORTED", "Aborted"),
    ]

    title = models.CharField(max_length=255, help_text="Title of the print")

    filename = models.CharField(max_length=255, help_text="Original GCode filename")

    moonraker_job_id = models.CharField(
        max_length=100, blank=True, null=True, help_text="Job ID from the printer's Moonraker history (unique per printer)"
    )

    spools = models.ManyToManyField(
        Spool, through="PrintJobSpool", related_name="print_jobs_multi", blank=True
    )

    outcome = models.CharField(
        max_length=20, choices=OUTCOME_CHOICES, default="SUCCESS"
    )

    # The tray's 👍/👎 after a print: 5 and 1 on the same 1-5 scale a print logged by hand gets
    THUMBS_UP = 5
    THUMBS_DOWN = 1
    # How long after a print the tray still asks how it went
    VERDICT_WINDOW = timedelta(days=7)

    rating = models.IntegerField(
        choices=[(1, "1"), (2, "2"), (3, "3"), (4, "4"), (5, "5")],
        null=True,
        blank=True,
        help_text="How the print came out, 1 (failed) to 5; empty until the user says",
    )

    notes = models.TextField(blank=True, null=True, help_text="Notes about the print")

    printer = models.ForeignKey(
        Printer,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="print_jobs",
    )

    # Ungrouping a print keeps its jobs; they stand on their own again
    print = models.ForeignKey(
        Print,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="jobs",
        help_text="The print this job is part of",
    )

    # Set when the user turned a suggestion down, or took the job out of a print
    print_suggestion_dismissed = models.BooleanField(
        default=False, help_text="Stops suggesting a print for this job"
    )

    print_time_seconds = models.IntegerField(
        default=0, help_text="Duration of print in seconds"
    )

    material_used_g = models.FloatField(
        default=0, help_text="Material used in grams: what the print's filament adds up to"
    )

    filament_used_mm = models.FloatField(
        null=True, blank=True, help_text="Length of filament the printer reported pushing through, in mm"
    )

    started_at = models.DateTimeField(default=timezone.now)

    ended_at = models.DateTimeField(null=True, blank=True)

    thumbnail = models.ImageField(
        upload_to="print_thumbnails", blank=True, help_text="The slicer's preview picture from the G-code"
    )

    @property
    def thumbnail_url(self):
        return self.thumbnail.url if self.thumbnail else None

    class Meta:
        constraints = [
            # Each Moonraker numbers its own jobs, so IDs repeat across printers
            models.UniqueConstraint(
                fields=["printer", "moonraker_job_id"], name="unique_moonraker_job_per_printer"
            ),
        ]

    def filament_total(self):
        """Grams over all of the print's filament."""
        return round_grams(sum(item.material_used_g for item in self.spool_items.all()))

    def cost(self):
        spool_grams = [(item.spool, item.material_used_g) for item in self.spool_items.all()]
        return compute_cost(self.printer, spool_grams, self.print_time_seconds)

    @property
    def needs_spool(self):
        return PrintJob.objects.needing_spool().filter(pk=self.pk).exists()

    def __str__(self):
        return f"{self.filename}"


class PrintJobSpool(models.Model):
    """
    One filament of a PrintJob: how much was used and which Spool it came from.
    The spool is empty while the slicer's filament hasn't been matched to one.
    """

    class Source(models.TextChoices):
        AUTO = "AUTO", "Matched from the G-code"
        MANUAL = "MANUAL", "Chosen by the user"

    print_job = models.ForeignKey(
        PrintJob, on_delete=models.CASCADE, related_name="spool_items"
    )

    # Spools with print history are archived, never deleted
    spool = models.ForeignKey(
        Spool, on_delete=models.PROTECT, null=True, blank=True, related_name="print_job_items"
    )

    source = models.CharField(
        max_length=10, choices=Source.choices, default=Source.MANUAL,
        help_text="Syncing only replaces links it made itself"
    )

    slicer_material = models.CharField(max_length=20, blank=True, default="", help_text="Filament type in the G-code")

    slicer_color = models.CharField(max_length=7, blank=True, default="", help_text="Filament colour in the G-code")

    material_used_g = models.FloatField(
        default=0, help_text="Material used from this specific spool in grams"
    )

    def __str__(self):
        return f"{self.print_job.filename} - {self.spool or 'no spool'} ({self.material_used_g}g)"


class PrintJobArtifact(models.Model):
    """
    Artifact of a print job.
    """

    print_job = models.ForeignKey(
        PrintJob, on_delete=models.CASCADE, related_name="artifacts"
    )

    artifact = models.ImageField(upload_to="print_job_artifacts")

    def __str__(self):
        return f"{self.print_job.filename} - {self.artifact.name}"


class Estimate(models.Model):
    """
    A cost forecast for a print that hasn't happened yet, read from an
    uploaded slicer file.
    """

    class Source(models.TextChoices):
        METADATA = "METADATA", "Slicer metadata"
        GEOMETRY = "GEOMETRY", "Model shape"
        MAKERWORLD = "MAKERWORLD", "MakerWorld print profile"

    file = models.FileField(
        upload_to="estimates", blank=True, help_text="Uploaded file; cleared after a week"
    )

    original_name = models.CharField(max_length=255)

    printer = models.ForeignKey(
        Printer,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="estimates",
    )

    source = models.CharField(max_length=20, choices=Source.choices, default=Source.METADATA)

    slots = models.JSONField(
        default=list, help_text="Filaments the file uses: [{slot, type, color}]"
    )

    plates = models.JSONField(
        default=list,
        help_text="Per plate estimate: [{index, print_time_seconds, filaments: [{slot, grams}]}]",
    )

    assignments = models.JSONField(
        default=dict, help_text="Spool chosen for each filament slot: {slot: spool_id}"
    )

    notes = models.JSONField(
        default=list, help_text="What a shape estimate leaves out, e.g. ['supports', 'purge']"
    )

    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.original_name


class PlannedPrintQuerySet(models.QuerySet):
    def queued(self):
        return self.filter(printed_at=None)


class PlannedPrint(models.Model):
    """
    A model the user means to print, usually saved from a MakerWorld link,
    with an estimate of what it takes so it's easy to pick one and start.
    """

    objects = PlannedPrintQuerySet.as_manager()

    name = models.CharField(max_length=255)

    url = models.URLField(max_length=500, blank=True, default="", help_text="Where the model is, e.g. its MakerWorld page")

    designer = models.CharField(max_length=100, blank=True, default="")

    image = models.ImageField(upload_to="planned_print_images", blank=True)

    estimate = models.OneToOneField(
        Estimate, on_delete=models.SET_NULL, null=True, blank=True, related_name="planned_print"
    )

    # The list's order, smallest first; moving one to the top gives it the smallest
    position = models.IntegerField(default=0)

    created_at = models.DateTimeField(auto_now_add=True)

    printed_at = models.DateTimeField(null=True, blank=True)

    printed_job = models.ForeignKey(
        PrintJob, on_delete=models.SET_NULL, null=True, blank=True, related_name="planned_prints",
        help_text="The synced job it was printed as, when the user confirmed one"
    )

    # Only jobs started after this are suggested as this model printed; turning a
    # suggestion down moves it past that job
    suggest_after = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return self.name


class SiteSettings(models.Model):
    """Settings of the whole installation, the same for everyone: one row, made on first use."""

    # ISO 4217 code every price and cost is in; changing it relabels amounts, it doesn't convert them
    currency = models.CharField(max_length=3, default="EUR")

    @classmethod
    def load(cls):
        return cls.objects.get_or_create(pk=1)[0]
