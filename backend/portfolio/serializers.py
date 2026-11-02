from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from .costs import compute_cost
from .estimation import summarize
from .models import Estimate, Printer, Spool, Print, PrintCategory, PrintJob, PrintJobArtifact, PrintJobSpool


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'is_staff')


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True)

    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'password')

    def validate(self, attrs):
        # Unsaved user so UserAttributeSimilarityValidator can compare against username/email
        user = User(username=attrs.get('username'), email=attrs.get('email', ''))
        try:
            validate_password(attrs['password'], user=user)
        except DjangoValidationError as e:
            raise serializers.ValidationError({'password': list(e.messages)})
        return attrs

    def create(self, validated_data):
        user = User.objects.create_user(
            username=validated_data['username'],
            email=validated_data.get('email', ''),
            password=validated_data['password']
        )
        return user



class PrinterSerializer(serializers.ModelSerializer):
    class Meta:
        model = Printer
        fields = "__all__"


class SpoolSerializer(serializers.ModelSerializer):
    remaining_weight = serializers.ReadOnlyField(source="remaining_weight_grams")
    used_weight_grams = serializers.ReadOnlyField()
    weight_initial_g = serializers.ReadOnlyField(source="initial_weight_grams")
    weight_remaining_g = serializers.ReadOnlyField(source="remaining_weight_grams")
    is_active = serializers.SerializerMethodField()

    class Meta:
        model = Spool
        fields = "__all__"
        read_only_fields = ["archived_at"]

    def get_is_active(self, obj):
        return obj.archived_at is None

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


class PrintJobSpoolSerializer(serializers.ModelSerializer):
    # All null for filament that has no spool yet
    spool_name = serializers.CharField(source="spool.color_name", read_only=True, allow_null=True)
    spool_material = serializers.CharField(source="spool.material", read_only=True, allow_null=True)
    spool_color_hex = serializers.CharField(source="spool.color_hex", read_only=True, allow_null=True)
    spool_brand = serializers.CharField(source="spool.brand", read_only=True, allow_null=True)
    # For filament without a spool: the one that matches it best now, as the inventory may
    # have changed since the print was imported
    suggested_spool = serializers.SerializerMethodField()

    class Meta:
        model = PrintJobSpool
        fields = "__all__"

    def get_suggested_spool(self, obj):
        if obj.spool_id:
            return None
        match = Spool.objects.best_match(obj.slicer_material, obj.slicer_color, obj.print_job.printer)
        return match.id if match else None


class PrintJobSerializer(serializers.ModelSerializer):
    print_name = serializers.CharField(source="title", required=False)
    status = serializers.SerializerMethodField()
    duration_seconds = serializers.IntegerField(source="print_time_seconds", required=False)
    printer_name = serializers.CharField(source="printer.name", read_only=True)
    spool_name = serializers.SerializerMethodField()
    spool_material = serializers.SerializerMethodField()
    spool_color_hex = serializers.SerializerMethodField()
    spools = PrintJobSpoolSerializer(source="spool_items", many=True, read_only=True)
    cost = serializers.SerializerMethodField()
    needs_spool = serializers.ReadOnlyField()
    thumbnail = serializers.ReadOnlyField(source="thumbnail_url")

    class Meta:
        model = PrintJob
        fields = [
            "id",
            "title",
            "filename",
            "moonraker_job_id",
            "spools",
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
            "cost",
            "needs_spool",
            "thumbnail",
        ]

    def get_status(self, obj):
        if obj.outcome == "SUCCESS":
            return "success"
        elif obj.outcome == "FAILURE":
            return "failed"
        elif obj.outcome == "ABORTED":
            return "cancelled"
        return "printing"

    def get_spool_name(self, obj):
        first_item = obj.spool_items.first()
        if first_item and first_item.spool:
            return first_item.spool.color_name
        return None

    def get_spool_material(self, obj):
        first_item = obj.spool_items.first()
        if first_item and first_item.spool:
            return first_item.spool.material
        return None

    def get_spool_color_hex(self, obj):
        first_item = obj.spool_items.first()
        if first_item and first_item.spool:
            return first_item.spool.color_hex
        return None

    def get_cost(self, obj):
        spool_grams = [(item.spool, item.material_used_g) for item in obj.spool_items.all()]
        return compute_cost(obj.printer, spool_grams, obj.print_time_seconds)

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


class EstimateSerializer(serializers.ModelSerializer):
    printer_name = serializers.CharField(source="printer.name", read_only=True)

    class Meta:
        model = Estimate
        fields = ["id", "original_name", "printer", "printer_name", "source", "notes", "assignments", "created_at"]
        read_only_fields = ["original_name", "source", "notes", "created_at"]

    def validate_assignments(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Expected {slot: spool_id}.")
        known_slots = {str(s["slot"]) for s in self.instance.slots} if self.instance else set()
        cleaned = {}
        for slot, spool_id in value.items():
            if str(slot) not in known_slots:
                raise serializers.ValidationError(f"This file has no filament slot {slot}.")
            if spool_id is None:
                continue
            if not Spool.objects.filter(id=spool_id).exists():
                raise serializers.ValidationError(f"Spool {spool_id} doesn't exist.")
            cleaned[str(slot)] = spool_id
        return cleaned

    def to_representation(self, instance):
        return {**super().to_representation(instance), **summarize(instance)}
