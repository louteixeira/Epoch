from django.contrib import admin
from .models import Spool, Printer, Print, PrintCategory, PrintJob, PrintJobArtifact


@admin.register(Spool)
class SpoolAdmin(admin.ModelAdmin):
    list_display = ("__str__", "material", "color_name", "price")
    list_filter = ("material", "brand")
    search_fields = ("color_name", "brand")


@admin.register(Printer)
class PrinterAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "brand",
        "model",
        "moonraker_host",
        "mounted_spool",
        "power_rating_watts",
        "electricity_cost_per_kwh",
    )
    list_filter = ("brand",)
    search_fields = ("name", "model", "moonraker_host")


@admin.register(PrintCategory)
class PrintCategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "color_hex")


@admin.register(Print)
class PrintAdmin(admin.ModelAdmin):
    list_display = ("name", "category")
    list_filter = ("category",)
    search_fields = ("name", "description")


@admin.register(PrintJob)
class PrintJobAdmin(admin.ModelAdmin):
    list_display = ("title", "filename", "outcome", "printer", "started_at", "moonraker_job_id")
    list_filter = ("outcome", "printer", "started_at")
    search_fields = ("title", "filename", "moonraker_job_id")


@admin.register(PrintJobArtifact)
class PrintJobArtifactAdmin(admin.ModelAdmin):
    list_display = ("print_job", "artifact")
