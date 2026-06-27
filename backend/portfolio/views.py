import math
import requests
from datetime import datetime, timezone as dt_timezone
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Printer, Print, PrintCategory, PrintJob, PrintJobArtifact, Spool
from .serializers import (
    PrinterSerializer,
    PrintSerializer,
    PrintCategorySerializer,
    PrintJobSerializer,
    PrintJobArtifactSerializer,
    SpoolSerializer,
)


def mm_to_grams(length_mm, material="PLA", diameter_mm=1.75):
    """
    Converts filament length in millimeters to weight in grams
    based on standard density properties of 3D printing materials.
    """
    # Standard densities in g/cm3
    densities = {
        "PLA": 1.24,
        "PLA+": 1.24,
        "PETG": 1.27,
        "ABS": 1.04,
        "ASA": 1.07,
        "TPU": 1.21,
        "NYLON": 1.08,
        "OTHER": 1.20,
    }
    density = densities.get(material.upper(), 1.20)
    
    radius_mm = diameter_mm / 2.0
    volume_mm3 = math.pi * (radius_mm ** 2) * length_mm
    volume_cm3 = volume_mm3 / 1000.0
    weight_g = volume_cm3 * density
    return int(round(weight_g))


def detect_spool_from_gcode(printer, filename, file_size):
    """
    Attempts to read the G-code footer config block from Moonraker and
    match the filament_type and filament_colour to a Spool in our inventory.
    """
    import re
    import urllib.parse
    
    if not printer.moonraker_host or not filename or not file_size:
        return None

    host = printer.moonraker_host.strip()
    if not host.startswith("http://") and not host.startswith("https://"):
        host = f"http://{host}"

    # Target the last 30KB of the file
    chunk_size = 30720
    start_byte = max(0, file_size - chunk_size)
    headers = {"Range": f"bytes={start_byte}-{file_size}"}
    
    quoted_filename = urllib.parse.quote(filename, safe='/')
    url = f"{host}:{printer.moonraker_port}/server/files/gcodes/{quoted_filename}"

    try:
        response = requests.get(url, headers=headers, timeout=5)
        if response.status_code in [200, 206]:
            content = response.text
            # Parse filament_type and filament_colour
            type_match = re.search(r';\s*filament_type\s*=\s*(.*)', content)
            color_match = re.search(r';\s*filament_colour\s*=\s*(.*)', content)

            filament_type = type_match.group(1).strip() if type_match else None
            filament_colour = color_match.group(1).strip() if color_match else None

            # Clean quotes if any
            if filament_type:
                filament_type = filament_type.strip('\'"')
            if filament_colour:
                filament_colour = filament_colour.strip('\'"').lower()

            if filament_type and filament_colour:
                # Find matching spool (material: case insensitive, color_hex: case insensitive)
                spools = Spool.objects.filter(
                    material__iexact=filament_type,
                    color_hex__iexact=filament_colour
                )
                if spools.exists():
                    return spools.first()
    except Exception as e:
        print(f"Error detecting spool from Gcode: {e}")
    return None


class PrinterViewSet(viewsets.ModelViewSet):
    queryset = Printer.objects.all().order_by("name")
    serializer_class = PrinterSerializer

    @action(detail=True, methods=["post"])
    def test_connection(self, request, pk=None):
        printer = self.get_object()
        if not printer.moonraker_host:
            return Response(
                {"status": "error", "message": "Moonraker host not configured for this printer."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        host = printer.moonraker_host.strip()
        if not host.startswith("http://") and not host.startswith("https://"):
            host = f"http://{host}"
        
        url = f"{host}:{printer.moonraker_port}/server/info"
        headers = {}

        try:
            response = requests.get(url, headers=headers, timeout=5)
            if response.status_code == 200:
                data = response.json()
                return Response({
                    "status": "success",
                    "message": f"Successfully connected to Moonraker! (Version: {data.get('result', {}).get('api_version_string', 'Unknown')})"
                })
            else:
                return Response({
                    "status": "error",
                    "message": f"Server returned error code {response.status_code}: {response.text}"
                }, status=status.HTTP_400_BAD_REQUEST)
        except requests.exceptions.RequestException as e:
            return Response({
                "status": "error",
                "message": f"Failed to connect to Moonraker: {str(e)}"
            }, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=["post"])
    def sync_history(self, request, pk=None):
        printer = self.get_object()
        if not printer.moonraker_host:
            return Response(
                {"status": "error", "message": "Moonraker host not configured for this printer."},
                status=status.HTTP_400_BAD_REQUEST
            )
            
        host = printer.moonraker_host.strip()
        if not host.startswith("http://") and not host.startswith("https://"):
            host = f"http://{host}"
            
        url = f"{host}:{printer.moonraker_port}/server/history/list"
        headers = {}
            
        params = {"limit": 100}
        
        try:
            response = requests.get(url, headers=headers, params=params, timeout=10)
            if response.status_code != 200:
                return Response({
                    "status": "error",
                    "message": f"Server returned error code {response.status_code}: {response.text}"
                }, status=status.HTTP_400_BAD_REQUEST)
                
            history_data = response.json()
            jobs = history_data.get("result", {}).get("jobs", [])
            imported_count = 0
            updated_count = 0
            
            for job in jobs:
                job_id = job.get("job_id")
                if not job_id:
                    continue
                    
                filename = job.get("filename", "unknown.gcode")
                title = filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").title()
                
                start_time_ts = job.get("start_time")
                end_time_ts = job.get("end_time")
                
                started_at = datetime.fromtimestamp(start_time_ts, tz=dt_timezone.utc) if start_time_ts else timezone.now()
                ended_at = datetime.fromtimestamp(end_time_ts, tz=dt_timezone.utc) if end_time_ts else timezone.now()
                
                duration_seconds = int(job.get("print_duration", 0))
                filament_used_mm = float(job.get("filament_used", 0))
                
                mounted_spool = printer.mounted_spool
                
                # Try auto-detecting the spool from Gcode comments first
                file_size = job.get("metadata", {}).get("size")
                detected_spool = detect_spool_from_gcode(printer, filename, file_size)
                spool_to_use = detected_spool if detected_spool else mounted_spool
                
                material_used_g = 0
                if filament_used_mm > 0:
                    material_type = spool_to_use.material if spool_to_use else "PLA"
                    material_used_g = mm_to_grams(filament_used_mm, material=material_type)
                
                status_str = job.get("status", "completed")
                if status_str == "completed":
                    outcome = "SUCCESS"
                elif status_str == "cancelled":
                    outcome = "ABORTED"
                else:
                    outcome = "FAILURE"

                # 1. Prevent duplicates, but correct dates/details if they differ (self-correction)
                existing_job = PrintJob.objects.filter(moonraker_job_id=job_id).first()
                if existing_job:
                    changed = False
                    if existing_job.started_at != started_at:
                        existing_job.started_at = started_at
                        changed = True
                    if existing_job.ended_at != ended_at:
                        existing_job.ended_at = ended_at
                        changed = True
                    if existing_job.outcome != outcome:
                        existing_job.outcome = outcome
                        changed = True
                    if existing_job.print_time_seconds != duration_seconds:
                        existing_job.print_time_seconds = duration_seconds
                        changed = True
                    if existing_job.material_used_g != material_used_g:
                        existing_job.material_used_g = material_used_g
                        changed = True
                    if not existing_job.spool and spool_to_use:
                        existing_job.spool = spool_to_use
                        changed = True
                    if changed:
                        existing_job.save()
                        updated_count += 1
                    continue
                    
                # 2. Create a new PrintJob
                PrintJob.objects.create(
                    title=title,
                    filename=filename,
                    moonraker_job_id=job_id,
                    spool=spool_to_use,
                    outcome=outcome,
                    printer=printer,
                    print_time_seconds=duration_seconds,
                    material_used_g=material_used_g,
                    started_at=started_at,
                    ended_at=ended_at,
                    notes=f"Auto-imported from printer print history. (Original Job ID: {job_id})"
                )
                imported_count += 1
                
            return Response({
                "status": "success",
                "imported_count": imported_count,
                "message": f"Successfully synced history! Imported {imported_count} new print job(s) and updated {updated_count} existing job(s)."
            })
            
        except requests.exceptions.RequestException as e:
            return Response({
                "status": "error",
                "message": f"Failed to connect to Moonraker history endpoint: {str(e)}"
            }, status=status.HTTP_400_BAD_REQUEST)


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

    @action(detail=True, methods=["post"])
    def detect_spool(self, request, pk=None):
        print_job = self.get_object()
        if not print_job.printer:
            return Response(
                {"status": "error", "message": "No printer associated with this print job."},
                status=status.HTTP_400_BAD_REQUEST
            )
            
        printer = print_job.printer
        host = printer.moonraker_host.strip()
        if not host.startswith("http://") and not host.startswith("https://"):
            host = f"http://{host}"
            
        metadata_url = f"{host}:{printer.moonraker_port}/server/files/metadata"
        params = {"filename": print_job.filename}
        
        file_size = None
        try:
            res = requests.get(metadata_url, params=params, timeout=5)
            if res.status_code == 200:
                metadata = res.json().get("result", {})
                file_size = metadata.get("size")
        except Exception:
            pass
            
        detected_spool = detect_spool_from_gcode(printer, print_job.filename, file_size)
        if detected_spool:
            print_job.spool = detected_spool
            print_job.save()
            
            serializer = self.get_serializer(print_job)
            return Response({
                "status": "success",
                "message": f"Successfully detected and assigned spool: {detected_spool.color_name} {detected_spool.material}",
                "job": serializer.data
            })
        else:
            return Response(
                {"status": "error", "message": "Could not automatically detect a matching spool from G-code. Ensure the spool color and material are configured in your inventory, and the printer is online."},
                status=status.HTTP_400_BAD_REQUEST
            )


class PrintJobArtifactViewSet(viewsets.ModelViewSet):
    queryset = PrintJobArtifact.objects.all().order_by("-id")
    serializer_class = PrintJobArtifactSerializer
