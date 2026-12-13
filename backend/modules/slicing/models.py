from django.db import models

from portfolio.models import Printer


class SlicingSetup(models.Model):
    """Where OrcaSlicer is on this machine; one row. Empty means look where it's usually installed."""

    orca_path = models.CharField(max_length=500, blank=True, default="")

    @classmethod
    def get(cls):
        return cls.objects.get_or_create(pk=1)[0]


class SlicingProfile(models.Model):
    """How a printer slices: every setting of a print the user made on it, read from that
    print's G-code, so Epoch slices the way their slicer last did."""

    printer = models.OneToOneField(Printer, on_delete=models.CASCADE, related_name="slicing_profile")

    settings = models.JSONField(help_text="The G-code's slicer settings: {key: raw value}")

    source_filename = models.CharField(max_length=255, help_text="The print the settings came from")

    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.printer.name}: {self.source_filename}"
