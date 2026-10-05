import math
import requests
from datetime import datetime, timezone as dt_timezone
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
import time
from zeroconf import ServiceBrowser, Zeroconf, ServiceStateChange

from .models import Printer, Print, PrintCategory, PrintJob, PrintJobArtifact, Spool, PrintJobSpool
from .serializers import (
    PrinterSerializer,
    PrintSerializer,
    PrintCategorySerializer,
    PrintJobSerializer,
    PrintJobArtifactSerializer,
    SpoolSerializer,
    RegisterSerializer,
    UserSerializer,
)
from rest_framework import generics
from rest_framework.exceptions import PermissionDenied
from rest_framework.views import APIView
from django.contrib.auth.models import User
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated


class RegisterView(generics.CreateAPIView):
    """First-run setup: creates the admin account. Closed once any user exists;
    after that, admins add users through UserListCreateView."""
    queryset = User.objects.all()
    authentication_classes = ()
    permission_classes = (AllowAny,)
    serializer_class = RegisterSerializer

    def create(self, request, *args, **kwargs):
        if User.objects.exists():
            raise PermissionDenied("Registration is closed. Ask an admin to add you.")
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        user = serializer.save()
        user.is_staff = True
        user.save(update_fields=["is_staff"])


class UserListCreateView(generics.ListCreateAPIView):
    """Admins list accounts and add new ones from Settings."""
    queryset = User.objects.order_by("id")
    permission_classes = (IsAdminUser,)
    pagination_class = None

    def get_serializer_class(self):
        return RegisterSerializer if self.request.method == "POST" else UserSerializer


class RegistrationStatusView(APIView):
    authentication_classes = ()
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response({"first_run": not User.objects.exists()})


class UserView(generics.RetrieveAPIView):
    queryset = User.objects.all()
    permission_classes = (IsAuthenticated,)
    serializer_class = UserSerializer

    def get_object(self):
        return self.request.user


class DiscoverPrintersView(APIView):
    def get(self, request):
        discovered = []
        def on_service_state_change(zeroconf, service_type, name, state_change):
            if state_change is ServiceStateChange.Added:
                info = zeroconf.get_service_info(service_type, name)
                if info:
                    addresses = info.parsed_addresses()
                    if addresses:
                        # Extract a cleaner name
                        clean_name = name.split('.')[0]
                        discovered.append({
                            "name": clean_name,
                            "host": addresses[0],
                            "port": info.port,
                            "type": "moonraker" if "moonraker" in service_type else "octoprint"
                        })

        zc = Zeroconf()
        browser1 = ServiceBrowser(zc, "_moonraker._tcp.local.", handlers=[on_service_state_change])
        browser2 = ServiceBrowser(zc, "_octoprint._tcp.local.", handlers=[on_service_state_change])
        time.sleep(2.0) # Wait for responses
        zc.close()
        
        # Deduplicate
        unique_printers = {}
        for d in discovered:
            key = f"{d['host']}:{d['port']}"
            unique_printers[key] = d
            
        return Response({"printers": list(unique_printers.values())})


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


def parse_hex_color(hex_str):
    try:
        hex_str = hex_str.strip().lstrip('#')
        if len(hex_str) == 6:
            r = int(hex_str[0:2], 16)
            g = int(hex_str[2:4], 16)
            b = int(hex_str[4:6], 16)
            return r, g, b
    except Exception:
        pass
    return None


def color_distance(rgb1, rgb2):
    return (rgb1[0] - rgb2[0])**2 + (rgb1[1] - rgb2[1])**2 + (rgb1[2] - rgb2[2])**2


def detect_spool_from_gcode(printer, filename, file_size):
    """
    Attempts to read the G-code footer config block from Moonraker and
    match the filament_type and filament_colour to a Spool in our inventory.
    Supports multi-filament (semicolon separated) and closest color distance matching.
    """
    import re
    import urllib.parse
    
    if not printer.moonraker_host or not filename or not file_size:
        return []

    host = printer.moonraker_host.strip()
    if not host.startswith("http://") and not host.startswith("https://"):
        host = f"http://{host}"

    # Target the last 30KB of the file
    chunk_size = 30720
    start_byte = max(0, file_size - chunk_size)
    headers = {"Range": f"bytes={start_byte}-{file_size}"}
    
    quoted_filename = urllib.parse.quote(filename, safe='/')
    url = f"{host}:{printer.moonraker_port}/server/files/gcodes/{quoted_filename}"

    detected_items = []
    try:
        response = requests.get(url, headers=headers, timeout=5)
        if response.status_code in [200, 206]:
            content = response.text
            # Parse filament_type, filament_colour, filament_weight, filament_used
            type_match = re.search(r';\s*filament_type\s*=\s*(.*)', content)
            color_match = re.search(r';\s*filament_colour\s*=\s*(.*)', content)
            weight_match = re.search(r';\s*filament_weight\s*=\s*(.*)', content)
            used_match = re.search(r';\s*filament_used\s*=\s*(.*)', content)

            filament_type = type_match.group(1).strip() if type_match else None
            filament_colour = color_match.group(1).strip() if color_match else None
            filament_weight = weight_match.group(1).strip() if weight_match else None
            filament_used = used_match.group(1).strip() if used_match else None

            # Clean quotes if any
            if filament_type:
                filament_type = filament_type.strip('\'"')
            if filament_colour:
                filament_colour = filament_colour.strip('\'"').lower()
            if filament_weight:
                filament_weight = filament_weight.strip('\'"[]')
            if filament_used:
                filament_used = filament_used.strip('\'"[]')

            if filament_type and filament_colour:
                types = [t.strip() for t in filament_type.split(';')]
                colours = [c.strip() for c in filament_colour.split(';')]
                
                weights = []
                if filament_weight:
                    # Could be semicolon or comma separated
                    sep = ';' if ';' in filament_weight else ','
                    for w in filament_weight.split(sep):
                        try:
                            weights.append(float(w.strip()))
                        except Exception:
                            weights.append(0.0)
                elif filament_used:
                    sep = ';' if ';' in filament_used else ','
                    for u in filament_used.split(sep):
                        try:
                            # filament_used is usually in mm or m. If > 100, likely mm.
                            val = float(u.strip())
                            if val > 100:
                                weights.append(float(mm_to_grams(val)))
                            else:
                                # if in meters, convert to mm
                                weights.append(float(mm_to_grams(val * 1000.0)))
                        except Exception:
                            weights.append(0.0)
                            
                while len(weights) < len(types):
                    weights.append(0.0)

                for t, c, w in zip(types, colours, weights):
                    matched_spool = None
                    spools = Spool.objects.filter(material__iexact=t, color_hex__iexact=c)
                    if spools.exists():
                        matched_spool = spools.first()
                    else:
                        # Try closest color distance matching
                        rgb_gcode = parse_hex_color(c)
                        if rgb_gcode:
                            min_dist = float('inf')
                            candidate_spools = Spool.objects.filter(material__iexact=t)
                            for spool in candidate_spools:
                                rgb_spool = parse_hex_color(spool.color_hex)
                                if not rgb_spool:
                                    continue
                                dist = color_distance(rgb_gcode, rgb_spool)
                                if dist < min_dist:
                                    min_dist = dist
                                    matched_spool = spool
                            if min_dist >= 4000:
                                matched_spool = None
                                
                    if matched_spool:
                        detected_items.append({"spool": matched_spool, "weight_g": int(round(w))})
                        
    except Exception as e:
        print(f"Error detecting spool from Gcode: {e}")
    return detected_items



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
                detected_items = detect_spool_from_gcode(printer, filename, file_size)
                
                material_used_g = 0
                if filament_used_mm > 0:
                    material_type = detected_items[0]["spool"].material if detected_items else (mounted_spool.material if mounted_spool else "PLA")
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
                if not existing_job:
                    existing_job = PrintJob.objects.create(
                        title=title,
                        filename=filename,
                        moonraker_job_id=job_id,
                        outcome=outcome,
                        printer=printer,
                        print_time_seconds=duration_seconds,
                        material_used_g=material_used_g,
                        started_at=started_at,
                        ended_at=ended_at,
                        notes=f"Auto-imported from printer print history. (Original Job ID: {job_id})"
                    )
                    imported_count += 1
                else:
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
                    if changed:
                        existing_job.save()
                        updated_count += 1

                # Update PrintJobSpool items
                if detected_items:
                    total_detected_weight = sum(item["weight_g"] for item in detected_items)
                    if total_detected_weight == 0 and material_used_g > 0:
                        per_spool_weight = material_used_g // len(detected_items)
                        for item in detected_items:
                            item["weight_g"] = per_spool_weight
                    
                    existing_job.spool_items.all().delete()
                    for item in detected_items:
                        PrintJobSpool.objects.create(
                            print_job=existing_job,
                            spool=item["spool"],
                            material_used_g=item["weight_g"]
                        )
                elif mounted_spool and not existing_job.spool_items.exists():
                    PrintJobSpool.objects.create(
                        print_job=existing_job,
                        spool=mounted_spool,
                        material_used_g=material_used_g
                    )
                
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
            
        detected_items = detect_spool_from_gcode(printer, print_job.filename, file_size)
        if detected_items:
            
            total_detected_weight = sum(item["weight_g"] for item in detected_items)
            if total_detected_weight == 0 and print_job.material_used_g:
                per_spool_weight = print_job.material_used_g // len(detected_items)
                for item in detected_items:
                    item["weight_g"] = per_spool_weight
                    
            print_job.spool_items.all().delete()
            for item in detected_items:
                PrintJobSpool.objects.create(
                    print_job=print_job,
                    spool=item["spool"],
                    material_used_g=item["weight_g"]
                )
            
            spool_names = ", ".join([f"{item['spool'].color_name} {item['spool'].material} ({item['weight_g']}g)" for item in detected_items])
            serializer = self.get_serializer(print_job)
            return Response({
                "status": "success",
                "message": f"Successfully detected and assigned spools: {spool_names}",
                "job": serializer.data
            })
        else:
            return Response(
                {"status": "error", "message": "Could not automatically detect a matching spool from G-code. Ensure the spool color and material are configured in your inventory, and the printer is online."},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=True, methods=["post"])
    def manage_spools(self, request, pk=None):
        print_job = self.get_object()
        action_type = request.data.get("action")
        spool_id = request.data.get("spool_id")
        material_used_g = int(request.data.get("material_used_g", 0))
        
        if action_type == "add":
            spool = Spool.objects.filter(id=spool_id).first()
            if not spool:
                return Response({"status": "error", "message": "Invalid spool ID."}, status=status.HTTP_400_BAD_REQUEST)
            if print_job.spool_items.filter(spool=spool).exists():
                return Response({"status": "error", "message": "This spool is already assigned to this creation."}, status=status.HTTP_400_BAD_REQUEST)
            PrintJobSpool.objects.create(print_job=print_job, spool=spool, material_used_g=material_used_g)
        elif action_type == "remove":
            item_id = request.data.get("item_id")
            print_job.spool_items.filter(id=item_id).delete()
        elif action_type == "update_weight":
            item_id = request.data.get("item_id")
            item = print_job.spool_items.filter(id=item_id).first()
            if item:
                item.material_used_g = material_used_g
                item.save()
        elif action_type == "sync":
            spools_data = request.data.get("spools", [])
            keep_spool_ids = [item["spool_id"] for item in spools_data]
            print_job.spool_items.exclude(spool_id__in=keep_spool_ids).delete()
            for item_data in spools_data:
                s_id = item_data.get("spool_id")
                w_g = int(item_data.get("material_used_g", 0))
                spool_obj = Spool.objects.filter(id=s_id).first()
                if spool_obj:
                    pjs, created = PrintJobSpool.objects.get_or_create(print_job=print_job, spool=spool_obj, defaults={"material_used_g": w_g})
                    if not created:
                        pjs.material_used_g = w_g
                        pjs.save()
                
        # Recalculate total material_used_g on PrintJob if spool items exist
        total_g = sum(item.material_used_g for item in print_job.spool_items.all())
        print_job.material_used_g = total_g
        print_job.save()
            
        serializer = self.get_serializer(print_job)
        return Response({"status": "success", "job": serializer.data})


class PrintJobArtifactViewSet(viewsets.ModelViewSet):
    queryset = PrintJobArtifact.objects.all().order_by("-id")
    serializer_class = PrintJobArtifactSerializer
