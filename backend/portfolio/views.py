from rest_framework import viewsets
from .models import Printer, Print, PrintCategory, PrintJob, PrintJobArtifact, Spool
from .serializers import (
    PrinterSerializer,
    PrintSerializer,
    PrintCategorySerializer,
    PrintJobSerializer,
    PrintJobArtifactSerializer,
    SpoolSerializer,
)


class PrinterViewSet(viewsets.ModelViewSet):
    queryset = Printer.objects.all().order_by("name")
    serializer_class = PrinterSerializer


class SpoolViewSet(viewsets.ModelViewSet):
    queryset = Spool.objects.all().order_by("material")
    serializer_class = SpoolSerializer


class PrintViewSet(viewsets.ModelViewSet):
    queryset = Print.objects.all().order_by("name")
    serializer_class = PrintSerializer


class PrintCategoryViewSet(viewsets.ModelViewSet):
    queryset = PrintCategory.objects.all().order_by("name")
    serializer_class = PrintCategorySerializer


class PrintJobViewSet(viewsets.ModelViewSet):
    queryset = PrintJob.objects.all().order_by("ended_at")
    serializer_class = PrintJobSerializer


class PrintJobArtifactViewSet(viewsets.ModelViewSet):
    queryset = PrintJobArtifact.objects.all().order_by("-id")
    serializer_class = PrintJobArtifactSerializer
