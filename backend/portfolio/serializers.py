from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from .costs import COST_KEYS
from .estimation import summarize
from .grouping import PrintSuggester, same_model
from .materials import round_grams
from .models import (
    Estimate, PlannedPrint, Printer, SiteSettings, Spool, SpoolLoad, Print, PrintCategory, PrintJob, PrintJobArtifact, PrintJobSpool,
)


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'is_staff')


class SiteSettingsSerializer(serializers.ModelSerializer):
    currency = serializers.RegexField(r"^[A-Z]{3}$", error_messages={"invalid": "A three-letter currency code, like EUR."})

    class Meta:
        model = SiteSettings
        fields = ["currency"]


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
    """A print with totals over all of its jobs, failed ones included: what it really took to make."""

    # The jobs a new print is made of
    job_ids = serializers.PrimaryKeyRelatedField(
        queryset=PrintJob.objects.all(), many=True, write_only=True, required=False
    )
    job_count = serializers.SerializerMethodField()
    successful_jobs = serializers.SerializerMethodField()
    print_time_seconds = serializers.SerializerMethodField()
    material_used_g = serializers.SerializerMethodField()
    cost = serializers.SerializerMethodField()
    thumbnail = serializers.SerializerMethodField()
    first_started_at = serializers.SerializerMethodField()
    last_started_at = serializers.SerializerMethodField()
    # As the gallery has it: one of its successful jobs has filament without a spool
    needs_spool = serializers.SerializerMethodField()

    class Meta:
        model = Print
        fields = [
            "id", "name", "description", "reference_url", "category", "image", "job_ids",
            "job_count", "successful_jobs", "print_time_seconds", "material_used_g", "cost",
            "thumbnail", "first_started_at", "last_started_at", "needs_spool",
        ]

    def validate(self, attrs):
        if self.instance is None and not attrs.get("job_ids"):
            raise serializers.ValidationError({"job_ids": "Choose the print jobs that make this print."})
        return attrs

    def jobs(self, obj):
        # Newest first; prefetched by the view
        return sorted(obj.jobs.all(), key=lambda job: job.started_at, reverse=True)

    def get_job_count(self, obj):
        return len(self.jobs(obj))

    def get_successful_jobs(self, obj):
        return sum(job.outcome == "SUCCESS" for job in self.jobs(obj))

    def get_print_time_seconds(self, obj):
        return sum(job.print_time_seconds for job in self.jobs(obj))

    def get_material_used_g(self, obj):
        return round_grams(sum(job.material_used_g for job in self.jobs(obj)))

    def get_cost(self, obj):
        costs = [job.cost() for job in self.jobs(obj)]
        return {key: round(sum(cost[key] for cost in costs), 2) for key in COST_KEYS}

    def get_thumbnail(self, obj):
        if obj.image:
            return obj.image.url
        # The slicer preview of the job that used the most filament: the print's main
        # part, not a small piece of it. The newest of those that weigh the same
        with_preview = [job for job in self.jobs(obj) if job.thumbnail]
        heaviest = max(with_preview, key=lambda job: (job.material_used_g, job.started_at), default=None)
        return heaviest.thumbnail_url if heaviest else None

    def get_needs_spool(self, obj):
        return obj.jobs.filter(outcome="SUCCESS").needing_spool().exists()

    def get_first_started_at(self, obj):
        jobs = self.jobs(obj)
        return serializers.DateTimeField().to_representation(jobs[-1].started_at) if jobs else None

    def get_last_started_at(self, obj):
        jobs = self.jobs(obj)
        return serializers.DateTimeField().to_representation(jobs[0].started_at) if jobs else None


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
    # The printer slot the spool was in when the print ran, so a swap can be recorded from the print
    slot = serializers.SerializerMethodField()

    class Meta:
        model = PrintJobSpool
        fields = "__all__"

    def get_slot(self, obj):
        job = obj.print_job
        if not obj.spool_id or not job.printer_id:
            return None
        # Each printer's slot history is read once per response, not once per filament
        cache = self.context.setdefault("spool_loads", {}) if self.context is not None else {}
        if job.printer_id not in cache:
            cache[job.printer_id] = list(
                SpoolLoad.objects.filter(slot__printer=job.printer_id)
                .values_list("spool_id", "slot__code", "loaded_at", "unloaded_at")
            )
        return next((
            code for spool_id, code, loaded_at, unloaded_at in cache[job.printer_id]
            if spool_id == obj.spool_id and loaded_at <= job.started_at and (unloaded_at is None or unloaded_at > job.started_at)
        ), None)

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
    # Which print the job is part of; changed through the print's own actions
    print_title = serializers.CharField(source="print.name", read_only=True, allow_null=True)
    # For a job in no print: the print it looks like part of, or a new one with the jobs
    # it looks related to. {"print": id or null, "name": ..., "other_jobs": count}
    print_suggestion = serializers.SerializerMethodField()

    class Meta:
        model = PrintJob
        read_only_fields = ["print"]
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
            "print",
            "print_title",
            "print_suggestion",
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
        return obj.cost()

    def get_print_suggestion(self, obj):
        if obj.print_id or obj.print_suggestion_dismissed:
            return None
        # Worked out once for a whole list of jobs
        if "print_suggester" not in self.context:
            self.context["print_suggester"] = PrintSuggester.load()
        suggestion = self.context["print_suggester"].for_job(obj.id)
        return suggestion.as_dict() if suggestion else None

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
        fields = ["id", "original_name", "printer", "printer_name", "source", "notes", "assignments", "created_at", "has_model"]
        read_only_fields = ["original_name", "source", "notes", "created_at"]

    # Whether the model it was made from (STL or 3MF) is still kept, so it can be sliced
    has_model = serializers.SerializerMethodField()

    def get_has_model(self, obj):
        return bool(obj.file) and obj.file.name.lower().endswith((".stl", ".3mf"))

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


def printed_suggestion(planned, jobs):
    """The newest successful job since the model was planned whose name looks like it."""
    return next(
        (job for job in jobs if job.started_at > planned.suggest_after and same_model(planned.name, job.title)),
        None,
    )


class PlannedPrintSerializer(serializers.ModelSerializer):
    estimate = EstimateSerializer(read_only=True)
    printed_suggestion = serializers.SerializerMethodField()

    class Meta:
        model = PlannedPrint
        fields = ["id", "name", "url", "designer", "image", "estimate", "position", "created_at", "printed_at", "printed_suggestion"]
        read_only_fields = ["designer", "image", "position", "created_at", "printed_at"]

    def get_printed_suggestion(self, obj):
        if obj.printed_at:
            return None
        # A list reads the jobs once and passes them in
        jobs = self.context.get("recent_jobs")
        if jobs is None:
            jobs = PrintJob.objects.filter(
                outcome="SUCCESS", started_at__gt=obj.suggest_after, planned_prints=None
            ).order_by("-started_at")
        job = printed_suggestion(obj, jobs)
        return {"job": job.id, "name": job.title, "started_at": job.started_at} if job else None
