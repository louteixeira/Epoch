import requests
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from modules.registry import ModuleEnabled
from portfolio.models import Printer

from .finder import creality_answer, creality_signal_url, find_camera


class CameraView(APIView):
    """Where and how to watch the printer's camera; kind is null when it has none."""

    permission_classes = (IsAuthenticated, ModuleEnabled("camera"))

    def get(self, request, pk):
        printer = get_object_or_404(Printer, pk=pk)
        if not printer.moonraker_host and not printer.camera_url:
            return Response({"kind": None, "url": None, "source": None})
        return Response(find_camera(printer.moonraker_url, printer.camera_url))


class CameraOfferView(APIView):
    """Passes the page's WebRTC offer to a Creality camera and returns its answer."""

    permission_classes = (IsAuthenticated, ModuleEnabled("camera"))

    def post(self, request, pk):
        printer = get_object_or_404(Printer, pk=pk)
        url = request.data.get("url", "")
        offer = request.data.get("sdp", "")
        # Only this printer's camera address, so the endpoint can't post elsewhere
        if not offer or url != creality_signal_url(printer.moonraker_url, printer.camera_url):
            return Response({"detail": "Not this printer's camera."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            return Response({"sdp": creality_answer(url, offer)})
        except (requests.RequestException, ValueError, KeyError, TypeError):
            return Response({"detail": "The camera didn't answer."}, status=status.HTTP_502_BAD_GATEWAY)
