from rest_framework import serializers
from .models import Printer, Spool, Print, PrintCategory, PrintJob, PrintJobArtifact


class PrinterSerializer(serializers.ModelSerializer):
    class Meta:
        model = Printer
        fields = "__all__"


class SpoolSerializer(serializers.ModelSerializer):
    remaining_weight = serializers.ReadOnlyField(source="remaining_weight_grams")

    class Meta:
        model = Spool
        fields = "__all__"


class PrintSerializer(serializers.ModelSerializer):
    class Meta:
        model = Print
        fields = "__all__"


class PrintCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = PrintCategory
        fields = "__all__"


class PrintJobSerializer(serializers.ModelSerializer):
    class Meta:
        model = PrintJob
        fields = "__all__"


class PrintJobArtifactSerializer(serializers.ModelSerializer):
    class Meta:
        model = PrintJobArtifact
        fields = "__all__"
