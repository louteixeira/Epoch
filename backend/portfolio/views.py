import requests
from datetime import datetime, timezone as dt_timezone
from django.core.files.base import ContentFile
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import mixins, viewsets, status
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from .filament_slots import read_slots
from .discovery import candidate_subnets, find_by_mdns, scan_subnets
from .estimation import analyze_upload, auto_assign, purge_old_files, split_slots
from .gcode_meta import (
    GCODE_EXTENSIONS,
    GCODE_HEAD_BYTES,
    GCODE_TAIL_BYTES,
    UPLOAD_EXTENSIONS,
    EstimateError,
    parse_gcode_metadata,
    parse_thumbnail,
    title_from_filename,
)
from .materials import DEFAULT_MATERIAL, MATERIALS, mm_to_grams, round_grams
from .models import Estimate, Printer, PrinterSlot, Print, PrintCategory, PrintJob, PrintJobArtifact, Spool, PrintJobSpool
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


class HealthView(APIView):
    """Answers once the server is up; the installed app waits for it before opening its window."""
    authentication_classes = ()
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response({"ok": True})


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


def fetch_gcode(printer, filename, first_byte, last_byte):
    """Part of a G-code file on the printer, as text; empty when it can't be read."""
    import urllib.parse

    if not printer.moonraker_host or not filename:
        return ""

    quoted_filename = urllib.parse.quote(filename, safe='/')
    url = f"{printer.moonraker_url}/server/files/gcodes/{quoted_filename}"
    try:
        response = requests.get(url, headers={"Range": f"bytes={first_byte}-{last_byte}"}, timeout=5)
        if response.status_code in [200, 206]:
            return response.text
    except Exception as e:
        print(f"Error reading Gcode from the printer: {e}")
    return ""


def save_gcode_thumbnail(print_job, header_bytes):
    """Keeps the slicer's preview picture of a print, from the top of its G-code on the printer."""
    header = fetch_gcode(print_job.printer, print_job.filename, 0, header_bytes or GCODE_HEAD_BYTES)
    if image := parse_thumbnail(header):
        print_job.thumbnail.save(f"{print_job.id}.png", ContentFile(image))


def detect_spool_from_gcode(printer, filename, file_size, measured_mm=None):
    """
    Reads the G-code footer config block from Moonraker and matches each
    filament's type and colour to a Spool in our inventory. A filament nothing
    matches comes back without a spool, so its grams aren't lost.

    The slicer only estimates the weights. With the length the printer really
    pushed through (measured_mm), they are scaled to it: the printer says how
    much was used, the slicer how that splits between the filaments.
    """
    if not file_size:
        return []

    # Target the last 30KB of the file
    chunk_size = 30720
    start_byte = max(0, file_size - chunk_size)

    detected_items = []
    for filament in parse_gcode_metadata(fetch_gcode(printer, filename, start_byte, file_size))["filaments"]:
        detected_items.append({
            "spool": Spool.objects.best_match(filament["type"], filament["color"], printer=printer),
            "material": filament["type"] or "",
            "color": filament["color"] or "",
            "weight_g": filament["grams"],
            "length_mm": filament["mm"],
        })

    slicer_mm = sum(item["length_mm"] for item in detected_items)
    scale = measured_mm / slicer_mm if measured_mm and slicer_mm else 1
    for item in detected_items:
        item["weight_g"] = round_grams(item["weight_g"] * scale)

    # A single filament nothing matched is whatever is mounted on the printer
    if len(detected_items) == 1 and not detected_items[0]["spool"]:
        detected_items[0]["spool"] = printer.mounted_spool
    return detected_items


def save_detected_spools(print_job, detected_items, overwrite=False):
    """
    Replaces a print's spool links with what detection found. Links the user
    chose are kept unless they asked for the detection themselves (overwrite).
    """
    if not overwrite and print_job.spool_items.filter(source=PrintJobSpool.Source.MANUAL).exists():
        return

    print_job.spool_items.all().delete()
    for item in detected_items:
        PrintJobSpool.objects.create(
            print_job=print_job,
            spool=item["spool"],
            source=PrintJobSpool.Source.AUTO,
            slicer_material=item["material"],
            slicer_color=item["color"],
            material_used_g=item["weight_g"]
        )


def describe_filament(item):
    """'White PLA (12.9g)' for a matched filament, 'PLA #56DF3D (36.2g)' for one without a spool."""
    spool = item["spool"]
    name = f"{spool.color_name} {spool.material}" if spool else f"{item['material'] or 'Unknown'} {item['color']}".strip()
    return f"{name} ({item['weight_g']:g}g)"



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

    @action(detail=True, methods=["get", "put"])
    def slots(self, request, pk=None):
        """The printer's filament slots: what the printer says is loaded in each,
        and the spool each is linked to. PUT {code, spool} links or unlinks one."""
        printer = self.get_object()
        reported = read_slots(printer.moonraker_url) if printer.moonraker_host else None
        slots = {slot["code"]: slot for slot in reported or []}
        links = {slot.code: slot.spool_id for slot in printer.slots.exclude(spool=None)}

        if request.method == "PUT":
            code, spool_id = request.data.get("code"), request.data.get("spool")
            spool = Spool.objects.active().filter(id=spool_id).first() if spool_id else None
            # Only slots the printer has, or ones linked while it had them
            if (code not in slots and code not in links) or (spool_id and not spool):
                return Response({"detail": "Unknown slot or spool."}, status=status.HTTP_400_BAD_REQUEST)
            PrinterSlot.objects.update_or_create(printer=printer, code=code, defaults={"spool": spool})
            links[code] = spool.id if spool else None

        # Linked slots the printer doesn't report stay listed, so they can be unlinked
        for code, spool_id in links.items():
            if spool_id:
                slots.setdefault(code, {"code": code, "material": None, "color": None})

        for slot in slots.values():
            suggestion = Spool.objects.best_match(slot["material"], slot["color"])
            slot["spool"] = links.get(slot["code"])
            slot["suggested_spool"] = suggestion.id if suggestion else None
        return Response({"connected": reported is not None, "slots": sorted(slots.values(), key=lambda s: s["code"])})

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
                title = title_from_filename(filename)
                
                start_time_ts = job.get("start_time")
                end_time_ts = job.get("end_time")
                
                started_at = datetime.fromtimestamp(start_time_ts, tz=dt_timezone.utc) if start_time_ts else timezone.now()
                ended_at = datetime.fromtimestamp(end_time_ts, tz=dt_timezone.utc) if end_time_ts else timezone.now()
                
                duration_seconds = int(job.get("print_duration", 0))
                filament_used_mm = float(job.get("filament_used", 0))
                
                mounted_spool = printer.mounted_spool
                
                # Try auto-detecting the spool from Gcode comments first
                file_size = job.get("metadata", {}).get("size")
                detected_items = detect_spool_from_gcode(printer, filename, file_size, filament_used_mm)

                status_str = job.get("status", "completed")
                if status_str == "completed":
                    outcome = "SUCCESS"
                elif status_str == "cancelled":
                    outcome = "ABORTED"
                else:
                    outcome = "FAILURE"

                # 1. Prevent duplicates, but correct dates/details if they differ (self-correction)
                existing_job = PrintJob.objects.filter(printer=printer, moonraker_job_id=job_id).first()
                is_new = existing_job is None
                if is_new:
                    existing_job = PrintJob.objects.create(
                        title=title,
                        filename=filename,
                        moonraker_job_id=job_id,
                        printer=printer,
                        notes=f"Auto-imported from printer print history. (Original Job ID: {job_id})"
                    )
                    imported_count += 1

                if not existing_job.thumbnail:
                    save_gcode_thumbnail(existing_job, job.get("metadata", {}).get("gcode_start_byte"))

                # Update PrintJobSpool items
                measured_g = mm_to_grams(filament_used_mm, material=mounted_spool.material if mounted_spool else DEFAULT_MATERIAL)
                if detected_items:
                    save_detected_spools(existing_job, detected_items)
                elif mounted_spool and not existing_job.spool_items.exists():
                    PrintJobSpool.objects.create(
                        print_job=existing_job,
                        spool=mounted_spool,
                        source=PrintJobSpool.Source.AUTO,
                        material_used_g=measured_g
                    )

                # A print's total is what its filament adds up to; with none recorded, what the printer measured
                has_filament = existing_job.spool_items.exists()
                details = {
                    "started_at": started_at,
                    "ended_at": ended_at,
                    "outcome": outcome,
                    "print_time_seconds": duration_seconds,
                    "filament_used_mm": filament_used_mm,
                    "material_used_g": existing_job.filament_total() if has_filament else measured_g,
                }
                changed = [field for field, value in details.items() if getattr(existing_job, field) != value]
                if changed:
                    for field in changed:
                        setattr(existing_job, field, details[field])
                    existing_job.save()
                    updated_count += not is_new

            printer.last_synced_at = timezone.now()
            printer.save(update_fields=["last_synced_at"])
            unassigned_count = printer.print_jobs.needing_spool().count()
            message = f"Successfully synced history! Imported {imported_count} new print job(s) and updated {updated_count} existing job(s)."
            if unassigned_count:
                message += f" {unassigned_count} print(s) have filament without a spool."
            return Response({
                "status": "success",
                "imported_count": imported_count,
                "unassigned_count": unassigned_count,
                "message": message
            })
            
        except requests.exceptions.RequestException as e:
            return Response({
                "status": "error",
                "message": f"Failed to connect to Moonraker history endpoint: {str(e)}"
            }, status=status.HTTP_400_BAD_REQUEST)


class SpoolViewSet(viewsets.ModelViewSet):
    queryset = Spool.objects.all().order_by("material")
    serializer_class = SpoolSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action != "list":
            return queryset
        # The inventory and every spool picker list active spools; ?archived=1 lists the others
        if self.request.query_params.get("archived"):
            return queryset.exclude(archived_at=None)
        return queryset.active()

    def perform_destroy(self, instance):
        # Prints keep their spool and filament cost, so a used spool is only archived
        if instance.print_job_items.exists():
            instance.archive()
        else:
            instance.delete()

    @action(detail=True, methods=["post"])
    def restore(self, request, pk=None):
        spool = self.get_object()
        spool.archived_at = None
        spool.save(update_fields=["archived_at"])
        return Response(self.get_serializer(spool).data)


class PrintViewSet(viewsets.ModelViewSet):
    queryset = Print.objects.all().order_by("name")
    serializer_class = PrintSerializer


class PrintCategoryViewSet(viewsets.ModelViewSet):
    queryset = PrintCategory.objects.all().order_by("name")
    serializer_class = PrintCategorySerializer


class PrintJobPagination(PageNumberPagination):
    """Pages the print list, newest first, but only when asked with ?page=.
    The pages ask for as many prints as fit their screen with ?page_size=."""

    page_size = 6
    page_size_query_param = "page_size"
    max_page_size = 100

    def paginate_queryset(self, queryset, request, view=None):
        if self.page_query_param not in request.query_params:
            return None
        return super().paginate_queryset(queryset.order_by("-started_at", "-id"), request, view)

    def get_page_number(self, request, paginator):
        # A page past the end (after a delete, or a bigger page size) is the last one
        number = super().get_page_number(request, paginator)
        return min(int(number), paginator.num_pages) if str(number).isdecimal() else number

    def get_paginated_response(self, data):
        paginator = self.page.paginator
        return Response({
            "count": paginator.count,
            "page": self.page.number,
            "total_pages": paginator.num_pages,
            "results": data,
        })


class PrintJobViewSet(viewsets.ModelViewSet):
    queryset = PrintJob.objects.all().order_by("ended_at")
    serializer_class = PrintJobSerializer
    pagination_class = PrintJobPagination

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action != "list":
            return queryset
        # The gallery lists successful prints, or only those still missing a spool
        if outcome := self.request.query_params.get("outcome"):
            queryset = queryset.filter(outcome=outcome)
        if self.request.query_params.get("needs_spool"):
            queryset = queryset.needing_spool()
        return queryset

    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Totals over every print, and the successful ones in order for the
        usage chart: what the home page shows beside its one page of prints."""
        successful = Q(outcome="SUCCESS")
        totals = PrintJob.objects.aggregate(
            total_jobs=Count("id"),
            successful_jobs=Count("id", filter=successful),
            print_time_seconds=Sum("print_time_seconds", default=0),
            material_used_g=Sum("material_used_g", default=0),
        )
        totals["material_used_g"] = round_grams(totals["material_used_g"])
        successes = PrintJob.objects.filter(successful).order_by("started_at")
        return Response({
            **totals,
            "successful_needing_spool": successes.needing_spool().count(),
            "successes": list(successes.values("started_at", "material_used_g")),
        })

    def perform_create(self, serializer):
        print_job = serializer.save()
        # The creation form names one spool for the whole print
        if spool := Spool.objects.filter(id=self.request.data.get("spool")).first():
            PrintJobSpool.objects.create(print_job=print_job, spool=spool, material_used_g=print_job.material_used_g)

    def perform_destroy(self, instance):
        instance.thumbnail.delete(save=False)
        instance.delete()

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
            
        detected_items = detect_spool_from_gcode(printer, print_job.filename, file_size, print_job.filament_used_mm)
        if not detected_items:
            return Response(
                {"status": "error", "message": "Could not read any filament from the G-code. Ensure the printer is online and the file is still on it."},
                status=status.HTTP_400_BAD_REQUEST
            )

        matched = [item for item in detected_items if item["spool"]]
        unmatched = [item for item in detected_items if not item["spool"]]
        # Filament without a spool is recorded too, but on its own it doesn't replace the user's choices
        save_detected_spools(print_job, detected_items, overwrite=bool(matched))
        print_job.material_used_g = print_job.filament_total()
        print_job.save(update_fields=["material_used_g"])

        messages = []
        if matched:
            messages.append(f"Successfully detected and assigned spools: {', '.join(map(describe_filament, matched))}.")
        if unmatched:
            messages.append(f"No spool in your inventory matches {', '.join(map(describe_filament, unmatched))}.")
        return Response({
            "status": "success" if matched else "error",
            "message": " ".join(messages),
            "job": self.get_serializer(print_job).data
        })

    @action(detail=True, methods=["post"])
    def manage_spools(self, request, pk=None):
        print_job = self.get_object()
        action_type = request.data.get("action")
        spool_id = request.data.get("spool_id")
        material_used_g = round_grams(float(request.data.get("material_used_g", 0)))
        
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
                item.source = PrintJobSpool.Source.MANUAL
                item.save()
        elif action_type == "sync":
            # The whole list as edited in the details dialog. Existing links come
            # with their item_id; one without a spool is filament still unassigned
            entries = request.data.get("spools", [])
            items = {item.id: item for item in print_job.spool_items.all()}
            spools = Spool.objects.in_bulk([entry["spool_id"] for entry in entries if entry.get("spool_id")])
            kept_ids = []
            for entry in entries:
                item = items.get(entry.get("item_id"))
                spool = spools.get(entry.get("spool_id"))
                if not item and not spool:
                    continue
                item = item or PrintJobSpool(print_job=print_job)
                if spool:
                    item.spool = spool
                item.source = PrintJobSpool.Source.MANUAL
                item.material_used_g = round_grams(float(entry.get("material_used_g", 0)))
                item.save()
                kept_ids.append(item.id)
            print_job.spool_items.exclude(id__in=kept_ids).delete()


        # Recalculate total material_used_g on PrintJob if spool items exist
        if print_job.spool_items.exists():
            print_job.material_used_g = print_job.filament_total()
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
