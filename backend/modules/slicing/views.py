from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import SAFE_METHODS, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from modules.registry import ModuleEnabled
from portfolio.models import Estimate, Printer
from portfolio.serializers import EstimateSerializer
from portfolio.views import delete_estimate

from . import orca, profiles
from .models import SlicingProfile, SlicingSetup
from .service import learn_profile, slice_estimate

PERMISSIONS = (IsAuthenticated, ModuleEnabled("slicing"))


def profile_info(profile):
    return {
        "printer": profile.printer_id,
        "source_filename": profile.source_filename,
        "updated_at": profile.updated_at,
        **profiles.describe(profile.settings),
    }


class SlicingSetupView(APIView):
    """GET: whether OrcaSlicer was found, and how each printer slices. PATCH {orca_path}: an
    admin sets where Orca is."""

    permission_classes = PERMISSIONS

    def get_permissions(self):
        extra = [] if self.request.method in SAFE_METHODS else [IsAdminUser()]
        return [p() for p in self.permission_classes] + extra

    def get(self, request):
        setup = SlicingSetup.get()
        program = orca.find_orca(setup.orca_path)
        return Response({
            "orca_path": setup.orca_path,
            "orca_found": program,
            "orca_version": orca.orca_version(program) if program else None,
            "profiles": [profile_info(p) for p in SlicingProfile.objects.all()],
        })

    def patch(self, request):
        setup = SlicingSetup.get()
        setup.orca_path = str(request.data.get("orca_path", "")).strip()[:500]
        setup.save()
        return self.get(request)


class LearnProfileView(APIView):
    """Reads how a printer slices from its newest print's G-code."""

    permission_classes = PERMISSIONS

    def post(self, request, pk):
        printer = get_object_or_404(Printer, pk=pk)
        if not printer.moonraker_host:
            return Response({"detail": "Set this printer's address first."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            return Response(profile_info(learn_profile(printer)))
        except profiles.ProfileError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)


class SliceEstimateView(APIView):
    """Slices an estimate's model with its printer's profile and spools, and replaces the
    estimate with the sliced one (a To Print card keeps its place)."""

    permission_classes = PERMISSIONS

    def post(self, request, pk):
        estimate = get_object_or_404(Estimate, pk=pk)
        try:
            sliced = slice_estimate(estimate, estimate.printer)
        except (orca.SliceError, profiles.ProfileError) as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        planned = getattr(estimate, "planned_print", None)
        if planned:
            planned.estimate = sliced
            planned.save(update_fields=["estimate"])
        delete_estimate(estimate)
        return Response(EstimateSerializer(sliced).data, status=status.HTTP_201_CREATED)
