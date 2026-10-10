from django.db import models
from django.utils import timezone

from .gcode_meta import color_distance, parse_hex_color
from .materials import DEFAULT_MATERIAL, MATERIAL_CHOICES

# Largest squared RGB distance at which two colours still count as the same
# filament: about 63 steps in total, so near-identical shades only
COLOR_MATCH_THRESHOLD = 4000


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

    power_rating_watts = models.IntegerField(
        default=150, help_text="Average power consumption in Watts"
    )

    electricity_cost_per_kwh = models.DecimalField(
        max_digits=6, decimal_places=4, default=0.25, help_text="Electricity cost per kWh in EUR"
    )

    mounted_spool = models.ForeignKey(
        "Spool",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mounted_printers",
        help_text="Filament spool currently loaded in the printer"
    )

    @property
    def moonraker_url(self):
        """Base URL of the printer's Moonraker API; hosts without a scheme are plain http."""
        host = self.moonraker_host.strip()
        if not host.startswith(("http://", "https://")):
            host = f"http://{host}"
        return f"{host}:{self.moonraker_port}"

    def __str__(self):
        return f"{self.name} ({self.brand} {self.model})"


class SpoolQuerySet(models.QuerySet):
    def best_match(self, material, color_hex):
        """
        The spool matching a slicer's filament: same material, and the exact
        colour or else the closest one that's still visibly similar.
        """
        if not material or not color_hex:
            return None
        candidates = self.filter(material__iexact=material)
        exact = candidates.filter(color_hex__iexact=color_hex).first()
        if exact:
            return exact

        target = parse_hex_color(color_hex)
        if not target:
            return None
        best, best_dist = None, COLOR_MATCH_THRESHOLD
        for spool in candidates:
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

    initial_weight_grams = models.IntegerField(default=1000, help_text="Initial weight in grams")

    price = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, help_text="Price paid for the spool in EUR"
    )

    @property
    def remaining_weight_grams(self):
        # Sum up material used in print job spool items
        used = sum(item.material_used_g for item in self.print_job_items.all() if item.material_used_g)
        return max(0, self.initial_weight_grams - used)

    @property
    def used_weight_grams(self):
        return sum(item.material_used_g for item in self.print_job_items.all() if item.material_used_g)

    def __str__(self):
        return f"{self.color_name} {self.material}"


class Print(models.Model):
    """
    A 3D print concept.
    """

    name = models.CharField(max_length=255, help_text="Name of the print")

    reference_url = models.URLField(
        max_length=500, blank=True, null=True, help_text="URL to the reference model"
    )

    description = models.TextField(
        blank=True, null=True, help_text="Description of the print"
    )

    category = models.ForeignKey(
        "PrintCategory", on_delete=models.CASCADE, related_name="prints"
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


class PrintJob(models.Model):
    """
    Log of a deducted print.
    """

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

    rating = models.IntegerField(
        choices=[(1, "1"), (2, "2"), (3, "3"), (4, "4"), (5, "5")],
        default=5,
        help_text="Rating of the print",
    )

    notes = models.TextField(blank=True, null=True, help_text="Notes about the print")

    printer = models.ForeignKey(
        Printer,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="print_jobs",
    )

    print_time_seconds = models.IntegerField(
        default=0, help_text="Duration of print in seconds"
    )

    material_used_g = models.IntegerField(
        default=0, help_text="Material used in grams"
    )

    started_at = models.DateTimeField(default=timezone.now)

    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            # Each Moonraker numbers its own jobs, so IDs repeat across printers
            models.UniqueConstraint(
                fields=["printer", "moonraker_job_id"], name="unique_moonraker_job_per_printer"
            ),
        ]

    def __str__(self):
        return f"{self.filename}"


class PrintJobSpool(models.Model):
    """
    Through model linking a PrintJob to one or more Spools with specific material usage.
    """

    print_job = models.ForeignKey(
        PrintJob, on_delete=models.CASCADE, related_name="spool_items"
    )

    spool = models.ForeignKey(
        Spool, on_delete=models.CASCADE, related_name="print_job_items"
    )

    material_used_g = models.IntegerField(
        default=0, help_text="Material used from this specific spool in grams"
    )

    def __str__(self):
        return f"{self.print_job.filename} - {self.spool} ({self.material_used_g}g)"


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
