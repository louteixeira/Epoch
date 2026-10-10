import requests
from datetime import datetime, timezone as dt_timezone
from django.utils import timezone
from rest_framework import mixins, viewsets, status
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from .discovery import candidate_subnets, find_by_mdns, scan_subnets
from .estimation import analyze_upload, auto_assign, purge_old_files, split_slots
from .gcode_meta import (
    GCODE_EXTENSIONS,
    GCODE_HEAD_BYTES,
    GCODE_TAIL_BYTES,
    UPLOAD_EXTENSIONS,
    EstimateError,
    parse_gcode_metadata,
)
from .materials import DEFAULT_MATERIAL, MATERIALS, mm_to_grams
from .models import Estimate, Printer, Print, PrintCategory, PrintJob, PrintJobArtifact, Spool, PrintJobSpool
from .serializers import (
    EstimateSerializer,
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
        # The subnet scan makes hundreds of connection attempts, so it's only
        # the fallback for when nothing announces itself (or mDNS can't reach us)
        printers = find_by_mdns() or scan_subnets(candidate_subnets(request))
        return Response({"printers": printers})


class MaterialsView(APIView):
    """The filament materials spools can be made of, for the frontend's pickers."""

    def get(self, request):
        return Response([
            {"code": code, "label": label, "density": density}
            for code, (label, density) in MATERIALS.items()
        ])


def detect_spool_from_gcode(printer, filename, file_size):
    """
    Reads the G-code footer config block from Moonraker and matches each
    filament's type and colour to a Spool in our inventory.
    """
    import urllib.parse

    if not printer.moonraker_host or not filename or not file_size:
        return []

    # Target the last 30KB of the file
    chunk_size = 30720
    start_byte = max(0, file_size - chunk_size)
    headers = {"Range": f"bytes={start_byte}-{file_size}"}

    quoted_filename = urllib.parse.quote(filename, safe='/')
    url = f"{printer.moonraker_url}/server/files/gcodes/{quoted_filename}"

    detected_items = []
    try:
        response = requests.get(url, headers=headers, timeout=5)
        if response.status_code in [200, 206]:
            for filament in parse_gcode_metadata(response.text)["filaments"]:
                matched_spool = Spool.objects.best_match(filament["type"], filament["color"])
                if matched_spool:
                    detected_items.append({"spool": matched_spool, "weight_g": int(round(filament["grams"]))})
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
        
        url = f"{printer.moonraker_url}/server/info"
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
            
        url = f"{printer.moonraker_url}/server/history/list"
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
                    material_type = detected_items[0]["spool"].material if detected_items else (mounted_spool.material if mounted_spool else DEFAULT_MATERIAL)
                    material_used_g = mm_to_grams(filament_used_mm, material=material_type)
                
                status_str = job.get("status", "completed")
                if status_str == "completed":
                    outcome = "SUCCESS"
                elif status_str == "cancelled":
                    outcome = "ABORTED"
                else:
                    outcome = "FAILURE"

                # 1. Prevent duplicates, but correct dates/details if they differ (self-correction)
                existing_job = PrintJob.objects.filter(printer=printer, moonraker_job_id=job_id).first()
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
        metadata_url = f"{printer.moonraker_url}/server/files/metadata"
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


class EstimateViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Cost forecasts for uploaded slicer files. Create takes a multipart
    upload; updates change the printer or which spool feeds each filament."""

    queryset = Estimate.objects.select_related("printer").order_by("-created_at")
    serializer_class = EstimateSerializer
    parser_classes = (MultiPartParser, JSONParser)
    pagination_class = None

    MAX_UPLOAD_MB = 200

    @action(detail=False, methods=["get"])
    def upload_rules(self, request):
        """What the upload form may send, so the frontend doesn't keep its own copy.
        Only the two ends of a G-code file are read, so that's all it needs to upload."""
        return Response({
            "extensions": UPLOAD_EXTENSIONS,
            "max_mb": self.MAX_UPLOAD_MB,
            "gcode_extensions": GCODE_EXTENSIONS,
            "gcode_head_bytes": GCODE_HEAD_BYTES,
            "gcode_tail_bytes": GCODE_TAIL_BYTES,
        })

    def create(self, request):
        upload = request.FILES.get("file")
        if not upload:
            return Response({"detail": "Choose a file to upload."}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > self.MAX_UPLOAD_MB * 1024 * 1024:
            return Response(
                {"detail": f"Files up to {self.MAX_UPLOAD_MB} MB are supported."}, status=status.HTTP_400_BAD_REQUEST
            )

        printer = None
        if printer_id := request.data.get("printer"):
            printer = Printer.objects.filter(id=printer_id).first()
            if not printer:
                return Response({"detail": "Unknown printer."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            parsed, source, notes = analyze_upload(upload, upload.name)
        except EstimateError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        slots, plates = split_slots(parsed)
        upload.seek(0)
        estimate = Estimate.objects.create(
            file=upload,
            original_name=upload.name[:255],
            printer=printer,
            source=source,
            notes=notes,
            slots=slots,
            plates=plates,
            assignments=auto_assign(slots, printer),
        )
        purge_old_files()
        return Response(self.get_serializer(estimate).data, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        instance.file.delete(save=False)
        instance.delete()
