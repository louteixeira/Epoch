from rest_framework import serializers
from .models import Printer, Spool, Print, PrintCategory, PrintJob, PrintJobArtifact


class PrinterSerializer(serializers.ModelSerializer):
    class Meta:
        model = Printer
        fields = "__all__"


class SpoolSerializer(serializers.ModelSerializer):
    remaining_weight = serializers.ReadOnlyField(source="remaining_weight_grams")
    used_weight_grams = serializers.ReadOnlyField()
    weight_initial_g = serializers.ReadOnlyField(source="initial_weight_grams")
    weight_remaining_g = serializers.ReadOnlyField(source="remaining_weight_grams")
    price = serializers.SerializerMethodField()
    purchased_at = serializers.SerializerMethodField()
    is_active = serializers.SerializerMethodField()

    class Meta:
        model = Spool
        fields = "__all__"

    def get_price(self, obj):
        return None

    def get_purchased_at(self, obj):
        return None

    def get_is_active(self, obj):
        return True

    def to_internal_value(self, data):
        if "brand" in data and not data.get("brand"):
            data = data.copy()
            data["brand"] = "Generic"
        return super().to_internal_value(data)


class PrintSerializer(serializers.ModelSerializer):
    class Meta:
        model = Print
        fields = "__all__"


class PrintCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = PrintCategory
        fields = "__all__"


class PrintJobSerializer(serializers.ModelSerializer):
    print_name = serializers.CharField(source="title", required=False)
    status = serializers.SerializerMethodField()
    duration_seconds = serializers.IntegerField(source="print_time_seconds", required=False)
    printer_name = serializers.CharField(source="printer.name", read_only=True)
    spool_name = serializers.CharField(source="spool.color_name", read_only=True)
    spool_material = serializers.CharField(source="spool.material", read_only=True)
    spool_color_hex = serializers.CharField(source="spool.color_hex", read_only=True)

    class Meta:
        model = PrintJob
        fields = [
            "id",
            "title",
            "filename",
            "moonraker_job_id",
            "spool",
            "outcome",
            "rating",
            "notes",
            "printer",
            "print_time_seconds",
            "started_at",
            "ended_at",
            "material_used_g",
            "print_name",
            "status",
            "duration_seconds",
            "printer_name",
            "spool_name",
            "spool_material",
            "spool_color_hex",
        ]

    def get_status(self, obj):
        if obj.outcome == "SUCCESS":
            return "success"
        elif obj.outcome == "FAILURE":
            return "failed"
        elif obj.outcome == "ABORTED":
            return "cancelled"
        return "printing"

    def to_internal_value(self, data):
        if "print_name" in data and not data.get("title"):
            data = data.copy()
            data["title"] = data["print_name"]
        if "duration_seconds" in data and not data.get("print_time_seconds"):
            data = data.copy()
            data["print_time_seconds"] = data["duration_seconds"]
        if "status" in data and not data.get("outcome"):
            data = data.copy()
            status_map = {
                "success": "SUCCESS",
                "failed": "FAILURE",
                "cancelled": "ABORTED",
            }
            data["outcome"] = status_map.get(data["status"], "SUCCESS")
        return super().to_internal_value(data)


class PrintJobArtifactSerializer(serializers.ModelSerializer):
    class Meta:
        model = PrintJobArtifact
        fields = "__all__"
