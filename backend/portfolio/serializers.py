from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from .models import Printer, Spool, Print, PrintCategory, PrintJob, PrintJobArtifact, PrintJobSpool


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


class PrintJobSpoolSerializer(serializers.ModelSerializer):
    spool_name = serializers.CharField(source="spool.color_name", read_only=True)
    spool_material = serializers.CharField(source="spool.material", read_only=True)
    spool_color_hex = serializers.CharField(source="spool.color_hex", read_only=True)
    spool_brand = serializers.CharField(source="spool.brand", read_only=True)

    class Meta:
        model = PrintJobSpool
        fields = "__all__"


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
        filament_cost = 0.0
        electricity_cost = 0.0
        
        # 1. Calculate Filament Cost
        spool_items = obj.spool_items.all()
        if spool_items.exists():
            for item in spool_items:
                if item.spool and item.spool.price and item.material_used_g and item.spool.initial_weight_grams:
                    try:
                        filament_cost += (item.material_used_g / item.spool.initial_weight_grams) * float(item.spool.price)
                    except Exception:
                        pass
                
        # 2. Calculate Electricity Cost
        if obj.printer and obj.print_time_seconds:
            try:
                # electricity_cost = (duration_seconds / 3600.0) * (power_rating_watts / 1000.0) * electricity_cost_per_kwh
                hours = obj.print_time_seconds / 3600.0
                kw = obj.printer.power_rating_watts / 1000.0
                electricity_cost = hours * kw * float(obj.printer.electricity_cost_per_kwh)
            except Exception:
                pass
                
        total_cost = filament_cost + electricity_cost
        
        return {
            "filament_cost": round(filament_cost, 2),
            "electricity_cost": round(electricity_cost, 2),
            "total_cost": round(total_cost, 2)
        }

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
