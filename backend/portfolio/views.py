import re
import threading
import requests
from datetime import datetime, timezone as dt_timezone
from django.core.files.base import ContentFile
from urllib.parse import unquote, urlsplit

from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db.models import Count, F, Max, Min, Q, Sum
from django.utils import timezone
from rest_framework import mixins, viewsets, status
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from . import makerworld
from .failures import failure_stats
from .filament_slots import read_slots
from .printer_live import creality_answer, creality_signal_url, find_camera, read_live
from .discovery import candidate_subnets, find_by_mdns, scan_subnets
from .estimation import analyze_upload, create_estimate, purge_old_files
from .grouping import PrintSuggester, gallery_cards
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
from .models import (
    Estimate, PlannedPrint, Printer, PrinterSlot, Print, PrintCategory, PrintJob, PrintJobArtifact, Spool, PrintJobSpool,
    SpoolLoad,
)
from .serializers import (
    EstimateSerializer,
    PlannedPrintSerializer,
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


# Share of a spool's weight left at which Epoch asks whether it was swapped
RAN_OUT_SHARE = 0.05


def observe_slots(printer):
    """What the printer reports in its slots right now (None when it can't say),
    recorded on its slots so links the report contradicts are ended."""
    reported = read_slots(printer.moonraker_url) if printer.moonraker_host else None
    for slot in reported or []:
        PrinterSlot.objects.get_or_create(printer=printer, code=slot["code"])[0].observe(slot["material"], slot["color"])
    return reported


def detect_spool_from_gcode(printer, filename, file_size, measured_mm=None, started_at=None):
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
            "spool": Spool.objects.best_match(filament["type"], filament["color"], printer=printer, at=started_at),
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



# Jobs asked of Moonraker's history per request
HISTORY_PAGE = 100
SYNC_LOCK = threading.Lock()


class PrinterViewSet(viewsets.ModelViewSet):
    queryset = Printer.objects.all().order_by("name")
    serializer_class = PrinterSerializer

    @action(detail=True)
    def live(self, request, pk=None):
        """What the printer is doing now: state, file, progress, layer and time left."""
        printer = self.get_object()
        status_now = read_live(printer.moonraker_url) if printer.moonraker_host else None
        return Response({"connected": status_now is not None, **(status_now or {})})

    @action(detail=True)
    def camera(self, request, pk=None):
        """Where and how to watch the printer's camera; kind is null when it has none."""
        printer = self.get_object()
        if not printer.moonraker_host and not printer.camera_url:
            return Response({"kind": None, "url": None, "source": None})
        return Response(find_camera(printer.moonraker_url, printer.camera_url))

    @action(detail=True, methods=["post"], url_path="camera/offer")
    def camera_offer(self, request, pk=None):
        """Passes the page's WebRTC offer to a Creality camera and returns its answer."""
        printer = self.get_object()
        url = request.data.get("url", "")
        offer = request.data.get("sdp", "")
        # Only this printer's camera address, so the endpoint can't post elsewhere
        if not offer or url != creality_signal_url(printer.moonraker_url, printer.camera_url):
            return Response({"detail": "Not this printer's camera."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            return Response({"sdp": creality_answer(url, offer)})
        except (requests.RequestException, ValueError, KeyError, TypeError):
            return Response({"detail": "The camera didn't answer."}, status=status.HTTP_502_BAD_GATEWAY)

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
        and the spool each is linked to. PUT {code, spool} links or unlinks one.
        A link the printer's report contradicts is ended on the way."""
        printer = self.get_object()
        reported = observe_slots(printer)
        slots = {slot["code"]: slot for slot in reported or []}
        links = {slot.code: slot.spool_id for slot in printer.slots.exclude(spool=None)}

        if request.method == "PUT":
            code, spool_id = request.data.get("code"), request.data.get("spool")
            spool = Spool.objects.active().filter(id=spool_id).first() if spool_id else None
            # Only slots the printer has, or ones linked while it had them
            if (code not in slots and code not in links) or (spool_id and not spool):
                return Response({"detail": "Unknown slot or spool."}, status=status.HTTP_400_BAD_REQUEST)
            PrinterSlot.objects.get_or_create(printer=printer, code=code)[0].link(spool)
            links[code] = spool.id if spool else None
        return self._slots_response(printer, reported, slots, links)

    @action(detail=True, methods=["post"])
    def swap_spool(self, request, pk=None):
        """
        POST {code, spool, ran_out, since_job?}: the spool in a slot was swapped
        for another. Without since_job it happened just now; with it, just before
        that print, and the filament Epoch gave the old spool since then moves to
        the new one. ran_out takes the old spool out of the inventory. From a
        print, {old_spool, since_job} can stand for the slot: the one that held it then.
        """
        printer = self.get_object()
        new = Spool.objects.active().filter(id=request.data.get("spool")).first()
        job = printer.print_jobs.filter(id=request.data["since_job"]).first() if request.data.get("since_job") else None
        at = job.started_at if job else timezone.now()
        loads = SpoolLoad.objects.filter(slot__printer=printer, loaded_at__lte=at).filter(Q(unloaded_at=None) | Q(unloaded_at__gt=at))
        if request.data.get("code"):
            loads = loads.filter(slot__code=request.data["code"])
        elif request.data.get("old_spool"):
            loads = loads.filter(spool=request.data["old_spool"])
        else:
            loads = loads.none()
        old = loads.first()
        if not new or (request.data.get("since_job") and not job):
            return Response({"detail": "Unknown spool or print."}, status=status.HTTP_400_BAD_REQUEST)
        if not old or old.spool_id == new.id:
            return Response({"detail": "No other spool was in that slot then."}, status=status.HTTP_400_BAD_REQUEST)
        old.slot.swap(old.spool, new, at, ran_out=bool(request.data.get("ran_out")))
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _slots_response(self, printer, reported, slots, links):
        # Linked slots the printer doesn't report stay listed, so they can be unlinked
        for code, spool_id in links.items():
            if spool_id:
                slots.setdefault(code, {"code": code, "material": None, "color": None})

        spools = {spool.id: spool for spool in Spool.objects.filter(id__in=links.values()).prefetch_related("print_job_items")}
        for slot in slots.values():
            linked = spools.get(links.get(slot["code"]))
            # For an empty slot: the spool to link; for a linked one: the spool it was likely swapped for
            suggestion = Spool.objects.exclude(id=getattr(linked, "id", None)).best_match(
                slot["material"] or getattr(linked, "material", None), slot["color"] or getattr(linked, "color_hex", None)
            )
            slot["spool"] = linked.id if linked else None
            slot["suggested_spool"] = suggestion.id if suggestion else None
            # Weight is only an estimate, so a spool this close to empty may already have been replaced
            slot["probably_ran_out"] = bool(linked) and linked.remaining_weight_grams <= RAN_OUT_SHARE * linked.initial_weight_grams
        return Response({"connected": reported is not None, "slots": sorted(slots.values(), key=lambda s: s["code"])})

    @action(detail=True, methods=["post"])
    def sync_history(self, request, pk=None):
        return self.sync_printer_history(self.get_object())

    @staticmethod
    def sync_printer_history(printer):
        """Imports the printer's history; also run by printer_watch when a print ends.
        One sync at a time, so two can't import the same job twice."""
        with SYNC_LOCK:
            return PrinterViewSet._sync_printer_history(printer)

    @staticmethod
    def _sync_printer_history(printer):
        if not printer.moonraker_host:
            return Response(
                {"status": "error", "message": "Moonraker host not configured for this printer."},
                status=status.HTTP_400_BAD_REQUEST
            )
            
        url = f"{printer.moonraker_url}/server/history/list"
        # Before matching, so a spool the printer reports gone is no longer taken for new prints
        observe_slots(printer)

        try:
            # The whole history, a page at a time (Moonraker sends at most this many per request)
            jobs = []
            while True:
                params = {"limit": HISTORY_PAGE, "start": len(jobs)}
                response = requests.get(url, params=params, timeout=10)
                if response.status_code != 200:
                    return Response({
                        "status": "error",
                        "message": f"Server returned error code {response.status_code}: {response.text}"
                    }, status=status.HTTP_400_BAD_REQUEST)
                page = response.json().get("result", {}).get("jobs", [])
                known = {job.get("job_id") for job in jobs}
                # A short page is the last; one with nothing new means the printer ignores `start`
                if not page or all(job.get("job_id") in known for job in page):
                    break
                jobs += page
                if len(page) < HISTORY_PAGE:
                    break

            imported_count = 0
            updated_count = 0
            unfinished = [job for job in jobs if job.get("status") == "in_progress"]
            current = read_live(printer.moonraker_url) if unfinished else None
            printing = current["filename"] if current and current["state"] in ("printing", "paused") else None

            for job in jobs:
                job_id = job.get("job_id")
                if not job_id:
                    continue

                # A job still marked in progress is either printing now (the sync after it ends
                # records how it went) or was cut off by a power-off Moonraker never recorded.
                # Cut off before any filament was measured, it cost nothing and isn't a failure:
                # one an earlier sync imported as a failure is taken back.
                if job.get("status") == "in_progress":
                    if job.get("filename") == printing:
                        continue
                    if not job.get("filament_used"):
                        PrintJob.objects.filter(printer=printer, moonraker_job_id=job_id).delete()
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

                existing_job = PrintJob.objects.filter(printer=printer, moonraker_job_id=job_id).first()
                is_new = existing_job is None

                # Try auto-detecting the spool from Gcode comments first. That reads the file on the
                # printer, so a job already imported is only read again while it can still change:
                # its filament is still being measured, some of it has no spool yet, or its file
                # couldn't be read last time (it then fell back to the mounted spool, which has no
                # slicer material)
                file_size = job.get("metadata", {}).get("size")
                settled = (
                    not is_new
                    and existing_job.filament_used_mm == filament_used_mm
                    and not existing_job.needs_spool
                    and not existing_job.spool_items.filter(source=PrintJobSpool.Source.AUTO, slicer_material="").exists()
                )
                detected_items = [] if settled else detect_spool_from_gcode(printer, filename, file_size, filament_used_mm, started_at)

                status_str = job.get("status", "completed")
                if status_str == "completed":
                    outcome = "SUCCESS"
                elif status_str == "cancelled":
                    outcome = "ABORTED"
                else:
                    # error, klippy_shutdown, klippy_disconnect, interrupted, server_exit, or an
                    # in_progress one cut off after using filament: the print stopped unfinished
                    outcome = "FAILURE"

                # Prevent duplicates, but correct dates/details if they differ (self-correction)
                if is_new:
                    existing_job = PrintJob.objects.create(
                        title=title,
                        filename=filename,
                        moonraker_job_id=job_id,
                        printer=printer,
                    )
                    imported_count += 1

                if not existing_job.thumbnail and not settled:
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
            message = f"Successfully synced history! Imported {imported_count} new job(s) and updated {updated_count} existing job(s)."
            if unassigned_count:
                message += f" {unassigned_count} job(s) have filament without a spool."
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


def move_jobs(jobs, print_obj):
    """Puts jobs in a print (or none), and drops the prints they leave empty.
    A job taken out of a print isn't suggested for one again."""
    jobs = list(jobs)
    left = {job.print_id for job in jobs} - {print_obj.id if print_obj else None}
    PrintJob.objects.filter(id__in=[job.id for job in jobs]).update(
        print=print_obj, print_suggestion_dismissed=print_obj is None
    )
    for emptied in Print.objects.without_jobs().filter(id__in=left):
        emptied.image.delete(save=False)
        emptied.delete()


class PrintViewSet(viewsets.ModelViewSet):
    """Prints made of print jobs, the most recently printed first. Deleting a
    print ungroups it: its jobs stay, on their own."""

    queryset = (
        Print.objects.annotate(last_started=Max("jobs__started_at"))
        .prefetch_related("jobs__spool_items__spool", "jobs__printer")
        .order_by(F("last_started").desc(nulls_last=True), "name")
    )
    serializer_class = PrintSerializer

    def job_list(self, request, field="job_ids"):
        ids = request.data.get(field)
        if not isinstance(ids, list) or not ids:
            return None
        jobs = list(PrintJob.objects.filter(id__in=ids))
        return jobs if len(jobs) == len(set(ids)) else None

    def merged_jobs(self, request):
        """The jobs to add: those named, and every job of the prints named, which merge in."""
        jobs = self.job_list(request) if request.data.get("job_ids") else []
        print_ids = request.data.get("print_ids") or []
        if jobs is None or not isinstance(print_ids, list):
            return None
        if Print.objects.filter(id__in=print_ids).count() != len(set(print_ids)):
            return None
        jobs += PrintJob.objects.filter(print__in=print_ids)
        return jobs or None

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        jobs = serializer.validated_data.pop("job_ids")
        # Named after its first job unless given a name
        if not serializer.validated_data.get("name"):
            serializer.validated_data["name"] = min(jobs, key=lambda job: job.started_at).title
        print_obj = serializer.save()
        move_jobs(jobs, print_obj)
        return Response(self.get_serializer(self.get_queryset().get(pk=print_obj.pk)).data, status=status.HTTP_201_CREATED)

    def get_serializer(self, *args, **kwargs):
        # The name is optional only when a print is made from its jobs
        serializer = super().get_serializer(*args, **kwargs)
        if self.action == "create":
            serializer.fields["name"].required = False
        return serializer

    def perform_destroy(self, instance):
        # Jobs that were ungrouped aren't suggested to go back together
        instance.jobs.update(print_suggestion_dismissed=True)
        instance.image.delete(save=False)
        instance.delete()

    @action(detail=True, methods=["post"])
    def add_jobs(self, request, pk=None):
        """Adds jobs, and the jobs of other prints, which are merged into this one."""
        print_obj = self.get_object()
        jobs = self.merged_jobs(request)
        if jobs is None:
            return Response({"detail": "Choose existing jobs or prints to add."}, status=status.HTTP_400_BAD_REQUEST)
        move_jobs(jobs, print_obj)
        return Response(self.get_serializer(self.get_queryset().get(pk=print_obj.pk)).data)

    @action(detail=True, methods=["post"])
    def remove_jobs(self, request, pk=None):
        """Takes jobs out of the print; taking the last one out ungroups it."""
        print_obj = self.get_object()
        jobs = self.job_list(request)
        if jobs is None or any(job.print_id != print_obj.id for job in jobs):
            return Response({"detail": "Choose jobs that are part of this print."}, status=status.HTTP_400_BAD_REQUEST)
        move_jobs(jobs, None)
        remaining = self.get_queryset().filter(pk=print_obj.pk).first()
        return Response(self.get_serializer(remaining).data if remaining else None)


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
        # A list comes already in order: the gallery's cards
        if hasattr(queryset, "order_by"):
            queryset = queryset.order_by("-started_at", "-id")
        return super().paginate_queryset(queryset, request, view)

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
    queryset = PrintJob.objects.select_related("print", "printer").order_by("ended_at")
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
        # The tray asks how these went
        if self.request.query_params.get("needs_verdict"):
            queryset = queryset.needing_verdict()
        # The jobs that make one print
        if (print_id := self.request.query_params.get("print", "")).isdecimal():
            queryset = queryset.filter(print=print_id).order_by("-started_at", "-id")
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
            # The gallery's cards, and those with filament missing a spool
            "gallery_cards": len(gallery_cards(successes)),
            "gallery_cards_needing_spool": len(gallery_cards(successes.needing_spool())),
            "successes": list(successes.values("started_at", "material_used_g")),
        })

    @action(detail=False, methods=["get"])
    def failures(self, request):
        """What failed prints cost per month, and how often each material and printer fails."""
        return Response(failure_stats())

    @action(detail=False, methods=["get"])
    def gallery(self, request):
        """The Creations gallery: a card for each print and for each job in no
        print, the most recently printed first. A print is shown when one of its
        jobs worked; ?needs_spool=1 keeps the cards with filament missing a spool,
        and ?search= those whose name has the words given."""
        jobs = PrintJob.objects.filter(outcome="SUCCESS")
        if request.query_params.get("needs_spool"):
            jobs = jobs.needing_spool()
        # A print matches by its own name or by one of its jobs'
        for word in request.query_params.get("search", "").split():
            jobs = jobs.filter(Q(title__icontains=word) | Q(print__name__icontains=word))
        cards = gallery_cards(jobs)
        page = self.paginate_queryset(cards)
        shown = cards if page is None else page

        job_ids = [card_id for kind, card_id in shown if kind == "job"]
        print_ids = [card_id for kind, card_id in shown if kind == "print"]
        found_jobs = self.get_queryset().in_bulk(job_ids)
        found_prints = PrintViewSet.queryset.in_bulk(print_ids)
        context = self.get_serializer_context()
        results = [
            {"type": "job", "job": PrintJobSerializer(found_jobs[card_id], context=context).data}
            if kind == "job" else
            {"type": "print", "print": PrintSerializer(found_prints[card_id], context=context).data}
            for kind, card_id in shown
        ]
        return self.get_paginated_response(results) if page is not None else Response(results)

    def perform_create(self, serializer):
        print_job = serializer.save()
        # The creation form names one spool for the whole print
        if spool := Spool.objects.filter(id=self.request.data.get("spool")).first():
            PrintJobSpool.objects.create(print_job=print_job, spool=spool, material_used_g=print_job.material_used_g)

    def perform_destroy(self, instance):
        move_jobs([instance], None)
        instance.thumbnail.delete(save=False)
        instance.delete()

    @action(detail=True, methods=["post"])
    def accept_print_suggestion(self, request, pk=None):
        """Groups the job as suggested: into a print, or into a new one with the jobs it looks related to."""
        print_job = self.get_object()
        suggestion = PrintSuggester.load().for_job(print_job.id)
        if not suggestion:
            return Response({"detail": "There's no print to suggest for this job."}, status=status.HTTP_400_BAD_REQUEST)
        if suggestion.print_id:
            move_jobs([print_job], Print.objects.get(pk=suggestion.print_id))
        else:
            move_jobs([print_job, *PrintJob.objects.filter(id__in=suggestion.job_ids)], Print.objects.create(name=suggestion.name))
        return Response(self.get_serializer(self.get_queryset().get(pk=print_job.pk)).data)

    @action(detail=True, methods=["post"])
    def dismiss_print_suggestion(self, request, pk=None):
        print_job = self.get_object()
        print_job.print_suggestion_dismissed = True
        print_job.save(update_fields=["print_suggestion_dismissed"])
        return Response(self.get_serializer(print_job).data)

    @action(detail=True, methods=["post"])
    def detect_spool(self, request, pk=None):
        print_job = self.get_object()
        if not print_job.printer:
            return Response(
                {"status": "error", "message": "No printer associated with this job."},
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
            
        detected_items = detect_spool_from_gcode(printer, print_job.filename, file_size, print_job.filament_used_mm, print_job.started_at)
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
        grams = [material_used_g] + [float(entry.get("material_used_g", 0)) for entry in request.data.get("spools", [])]
        if any(g < 0 for g in grams):
            return Response({"status": "error", "message": "Filament used can't be negative."}, status=status.HTTP_400_BAD_REQUEST)

        if action_type == "add":
            spool = Spool.objects.filter(id=spool_id).first()
            if not spool:
                return Response({"status": "error", "message": "Invalid spool ID."}, status=status.HTTP_400_BAD_REQUEST)
            if print_job.spool_items.filter(spool=spool).exists():
                return Response({"status": "error", "message": "This spool is already assigned to this job."}, status=status.HTTP_400_BAD_REQUEST)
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

    def get_queryset(self):
        # Planned prints' estimates are shown in To Print, not among recent uploads
        queryset = super().get_queryset()
        return queryset.filter(planned_print=None) if self.action == "list" else queryset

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

        upload.seek(0)
        estimate = create_estimate(parsed, upload.name, printer, source, notes, file=upload)
        purge_old_files()
        return Response(self.get_serializer(estimate).data, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        instance.file.delete(save=False)
        instance.delete()


def title_from_url(url):
    """A name for a link until the user gives one: its last path part, made readable.
    'https://www.printables.com/model/12-cable-clip' -> 'Cable clip'."""
    parts = urlsplit(url)
    last = unquote(parts.path.rstrip("/").rsplit("/", 1)[-1])
    words = re.sub(r"^\d+-", "", last).replace("-", " ")
    return title_from_filename(words) if words else parts.netloc or url


def is_web_link(text):
    try:
        URLValidator(schemes=["http", "https"])(text)
    except ValidationError:
        return False
    return True


def job_id(request, field="job"):
    """The id a request names in a field, or None."""
    value = request.data.get(field)
    return value if isinstance(value, int) else None


def delete_estimate(estimate):
    if estimate:
        estimate.file.delete(save=False)
        estimate.delete()


class PlannedPrintViewSet(viewsets.ModelViewSet):
    """The models the user means to print. Create takes a link (a MakerWorld one
    is read for its name, picture and estimate) or just a name; a file dropped
    on one later replaces its estimate with the slicer's own."""

    queryset = PlannedPrint.objects.select_related("estimate__printer").order_by("position", "-created_at")
    serializer_class = PlannedPrintSerializer
    parser_classes = (MultiPartParser, JSONParser)
    pagination_class = None

    def get_queryset(self):
        queryset = super().get_queryset()
        if self.action != "list":
            return queryset
        if self.request.query_params.get("printed"):
            return queryset.exclude(printed_at=None).order_by("-printed_at")
        return queryset.queued()

    def list(self, request):
        planned = list(self.get_queryset())
        context = self.get_serializer_context()
        queued = [p for p in planned if not p.printed_at]
        if queued:
            oldest = min(p.suggest_after for p in queued)
            context["recent_jobs"] = list(
                # A job already recorded as some model printed isn't suggested again
                PrintJob.objects.filter(outcome="SUCCESS", started_at__gt=oldest, planned_prints=None).order_by("-started_at")
            )
        return Response(self.get_serializer_class()(planned, many=True, context=context).data)

    def default_printer(self, request):
        """The printer an estimate is for: the one asked for, or the first."""
        printer_id = request.data.get("printer")
        return Printer.objects.filter(id=printer_id).first() if printer_id else Printer.objects.order_by("id").first()

    def next_position(self):
        return (PlannedPrint.objects.queued().aggregate(Max("position"))["position__max"] or 0) + 1

    def create(self, request):
        # A file's estimate, checked first, added to the list
        if "estimate" in request.data:
            estimate = Estimate.objects.filter(id=job_id(request, "estimate"), planned_print=None).first()
            if not estimate:
                return Response({"detail": "That estimate is gone or already on the list."}, status=status.HTTP_400_BAD_REQUEST)
            planned = PlannedPrint.objects.create(
                name=title_from_filename(estimate.original_name)[:255], estimate=estimate, position=self.next_position()
            )
            return Response(self.get_serializer(planned).data, status=status.HTTP_201_CREATED)

        text = (request.data.get("url") or request.data.get("name") or "").strip()
        if not text:
            return Response({"detail": "Paste a link or type a name."}, status=status.HTTP_400_BAD_REQUEST)
        is_link = text.lower().startswith(("http://", "https://")) and is_web_link(text)
        planned = PlannedPrint(
            name=(title_from_url(text) if is_link else text)[:255],
            url=text[:500] if is_link else "",
            position=self.next_position(),
        )
        warning = None
        if is_link and makerworld.model_id(text):
            try:
                model = makerworld.fetch_model(text)
            except makerworld.MakerWorldError as e:
                warning = f"Saved the link, but couldn't read its details from MakerWorld. {e}"
            else:
                planned.name = model["name"][:255]
                planned.designer = model["designer"]
                if model["plates"]:
                    planned.estimate = create_estimate(
                        model["plates"], planned.name, self.default_printer(request), Estimate.Source.MAKERWORLD
                    )
                if cover := makerworld.fetch_cover(model["cover_url"]):
                    planned.image.save(f"makerworld-{makerworld.model_id(text)}.jpg", ContentFile(cover), save=False)
        planned.save()
        data = self.get_serializer(planned).data
        return Response({**data, "warning": warning}, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        instance.image.delete(save=False)
        delete_estimate(instance.estimate)
        instance.delete()

    def respond(self, planned):
        return Response(self.get_serializer(self.get_queryset().get(pk=planned.pk)).data)

    @action(detail=True, methods=["post"])
    def move_to_top(self, request, pk=None):
        planned = self.get_object()
        top = PlannedPrint.objects.queued().aggregate(Min("position"))["position__min"] or 0
        planned.position = top - 1
        planned.save(update_fields=["position"])
        return self.respond(planned)

    @action(detail=True, methods=["post"])
    def mark_printed(self, request, pk=None):
        """Takes it off the list; with job, as that synced job (the suggestion accepted)."""
        planned = self.get_object()
        planned.printed_job = PrintJob.objects.filter(id=job_id(request)).first()
        planned.printed_at = timezone.now()
        planned.save(update_fields=["printed_job", "printed_at"])
        return self.respond(planned)

    @action(detail=True, methods=["post"])
    def requeue(self, request, pk=None):
        """Puts a printed one back on the list, at the bottom, to print again."""
        planned = self.get_object()
        planned.printed_at = None
        planned.printed_job = None
        planned.suggest_after = timezone.now()
        planned.position = self.next_position()
        planned.save(update_fields=["printed_at", "printed_job", "suggest_after", "position"])
        return self.respond(planned)

    @action(detail=True, methods=["post"])
    def dismiss_printed_suggestion(self, request, pk=None):
        """Not that job: only suggest jobs started after it."""
        planned = self.get_object()
        job = PrintJob.objects.filter(id=job_id(request)).first()
        if job and job.started_at > planned.suggest_after:
            planned.suggest_after = job.started_at
            planned.save(update_fields=["suggest_after"])
        return self.respond(planned)

    @action(detail=True, methods=["post"])
    def estimate(self, request, pk=None):
        """Replaces its estimate with one read from a sliced file or model."""
        planned = self.get_object()
        upload = request.FILES.get("file")
        if not upload:
            return Response({"detail": "Choose a file to upload."}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > EstimateViewSet.MAX_UPLOAD_MB * 1024 * 1024:
            return Response(
                {"detail": f"Files up to {EstimateViewSet.MAX_UPLOAD_MB} MB are supported."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            parsed, source, notes = analyze_upload(upload, upload.name)
        except EstimateError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        printer = planned.estimate.printer if planned.estimate else self.default_printer(request)
        upload.seek(0)
        old = planned.estimate
        planned.estimate = create_estimate(parsed, upload.name, printer, source, notes, file=upload)
        planned.save(update_fields=["estimate"])
        delete_estimate(old)
        purge_old_files()
        return self.respond(planned)
