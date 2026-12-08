"""Slices a To Print model or a checked file with the printer's profile and the chosen spools."""
import tempfile
import zipfile
from pathlib import Path

import requests
from django.core.files import File

from portfolio import threemf
from portfolio.estimation import create_estimate
from portfolio.gcode_meta import color_distance, filament_settings, parse_hex_color
from portfolio.materials import density
from portfolio.models import Estimate, Spool

from . import orca, profiles
from .models import SlicingProfile, SlicingSetup

# The end of a G-code holds the settings block; this much of it is read from the printer
SETTINGS_TAIL_BYTES = 256 * 1024
MODEL_SUFFIXES = (".stl", ".3mf")
# More filament slots than any multi-material unit has (Creality CFS: 16, Bambu AMS: 16)
MAX_SLOTS = 32


def latest_print(printer):
    """(filename, size) of the printer's newest print whose G-code is still on it."""
    url = f"{printer.moonraker_url}/server/history/list"
    try:
        jobs = requests.get(url, params={"limit": 20, "order": "desc"}, timeout=5).json()["result"]["jobs"]
    except (requests.RequestException, ValueError, KeyError, TypeError):
        raise profiles.ProfileError(f"{printer.name} didn't answer. Is it switched on?")
    for job in jobs:
        size = (job.get("metadata") or {}).get("size")
        if job.get("exists", True) and job.get("filename") and size:
            return job["filename"], size
    raise profiles.ProfileError(f"{printer.name} has no recent print whose G-code is still on it.")


def learn_profile(printer):
    """Keeps the settings of the printer's newest print as how it slices."""
    from portfolio.views import fetch_gcode

    filename, size = latest_print(printer)
    tail = fetch_gcode(printer, filename, max(0, size - SETTINGS_TAIL_BYTES), size)
    if not tail:
        raise profiles.ProfileError(f"Couldn't read {filename} from {printer.name}.")
    settings = profiles.read_settings(tail)
    return SlicingProfile.objects.update_or_create(
        printer=printer, defaults={"settings": settings, "source_filename": filename})[0]


def model_path(estimate):
    """The model an estimate was made from, while its upload is kept (a week)."""
    if not estimate.file or not estimate.file.name.lower().endswith(MODEL_SUFFIXES):
        raise orca.SliceError("Drop the model (STL or 3MF) on the card first; Epoch slices that.")
    path = Path(estimate.file.path)
    if not path.is_file():
        raise orca.SliceError("The model's file is no longer kept. Drop it on the card again.")
    return path


def print_slot(spool, settings):
    """The print's 0-based slot whose filament is most like a spool (same type, nearest
    colour), so its temperatures, speeds and purge volumes are the ones used."""
    types, colours, _ = filament_settings(settings)
    if not spool or not types:
        return 0
    same_type = [i for i, t in enumerate(types) if t.upper() == spool.material.upper()] or list(range(len(types)))
    target = parse_hex_color(spool.color_hex)
    if not target:
        return same_type[0]

    def distance(i):
        rgb = parse_hex_color(colours[i]) if i < len(colours) and colours[i] else None
        return color_distance(rgb, target) if rgb else float("inf")

    return min(same_type, key=distance)


def orca_filaments(estimate, settings):
    """Orca's filaments, one per model slot from 1 to the highest the model uses, so a model
    whose objects ask for slots 1 and 3 gets filament 3 too: for each, the print slot to take
    settings from and the assigned spool's colour, type and density in place of the slicer's.
    A slot the model doesn't use takes the print's first filament."""
    ids = [i for i in estimate.assignments.values() if i]
    spools = {s.id: s for s in Spool.objects.filter(id__in=ids)}
    used = {s["slot"]: s for s in estimate.slots}
    if max(used, default=1) > MAX_SLOTS:
        raise orca.SliceError(f"This model asks for filament {max(used)}; Epoch slices up to {MAX_SLOTS} filaments.")
    filaments = []
    for number in range(1, max(used, default=1) + 1):
        slot = used.get(number, {})
        spool = spools.get(estimate.assignments.get(str(number)))
        if spool:
            values = {"filament_colour": spool.color_hex, "filament_type": spool.material,
                      "filament_density": str(density(spool.material))}
        else:
            values = {"filament_colour": slot["color"]} if slot.get("color") else {}
        filaments.append((print_slot(spool, settings), values))
    return filaments


def model_only(path, work):
    """A project 3MF reduced to its model and object layout: with the project's own printer and
    process settings left in, Orca would slice with those instead of the user's."""
    if path.suffix.lower() != ".3mf":
        return path
    with zipfile.ZipFile(path) as archive:
        keep = [n for n in archive.namelist() if not n.startswith("Metadata/") or n == threemf.MODEL_SETTINGS]
        copy = work / path.name
        with zipfile.ZipFile(copy, "w", zipfile.ZIP_DEFLATED) as out:
            for name in keep:
                out.writestr(name, archive.read(name))
    return copy


def slice_estimate(estimate, printer):
    """A new estimate for the same model, sliced by Orca with the printer's profile and the
    estimate's spools. Raises SliceError or ProfileError with a reason to show."""
    if not printer:
        raise profiles.ProfileError("Choose a printer first: Epoch slices with its settings.")
    program = orca.find_orca(SlicingSetup.get().orca_path)
    if not program:
        raise orca.SliceError("Epoch couldn't find OrcaSlicer. Install it, or set its path in Settings → Modules.")
    profile = SlicingProfile.objects.filter(printer=printer).first()
    if not profile:
        raise profiles.ProfileError("Epoch doesn't know how this printer slices yet. Read it in Settings → Modules.")
    path = model_path(estimate)
    with tempfile.TemporaryDirectory(prefix="epoch-model-", ignore_cleanup_errors=True) as work:
        plates = orca.slice_model(program, profile.settings, model_only(path, Path(work)),
                                  orca_filaments(estimate, profile.settings))

    # Orca's filament n is the model's slot n, so the chosen spools stay with their filaments
    types = {s["slot"]: s.get("type") for s in estimate.slots}
    for plate in plates:
        for f in plate["filaments"]:
            f["type"] = f.get("type") or types.get(f["slot"])
    # Its own copy of the model, so it can be sliced again and either estimate deleted alone.
    # Being new, it's kept for another week from now.
    with open(path, "rb") as model:
        sliced = create_estimate(plates, estimate.original_name, printer, Estimate.Source.SLICED,
                                 file=File(model, name=Path(estimate.file.name).name))
    kept = {str(s["slot"]) for s in sliced.slots}
    sliced.assignments = {k: v for k, v in estimate.assignments.items() if k in kept}
    sliced.save(update_fields=["assignments"])
    return sliced
