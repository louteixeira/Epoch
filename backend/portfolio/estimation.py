"""Turns parsed slicer plates into a cost estimate against the user's spools and printer."""
from datetime import timedelta

from django.utils import timezone

from .costs import compute_cost
from .gcode_meta import NotSlicedError, read_print_file
from .geometry import estimate_from_shape
from .models import Estimate, Spool

FILE_RETENTION = timedelta(days=7)


def analyze_upload(upload, filename):
    """(plates, source, notes) for an uploaded file: the slicer's own estimate
    when it has one, otherwise one worked out from the model's shape.
    Raises EstimateError with a user-facing message."""
    try:
        return read_print_file(upload, filename), Estimate.Source.METADATA, []
    except NotSlicedError:
        plates, notes = estimate_from_shape(upload, filename)
        return plates, Estimate.Source.GEOMETRY, notes


def create_estimate(parsed_plates, original_name, printer, source, notes=(), file=None):
    """Saves parsed plates as an estimate, with spools matched to its filaments."""
    slots, plates = split_slots(parsed_plates)
    return Estimate.objects.create(
        file=file or "",
        original_name=original_name[:255],
        printer=printer,
        source=source,
        notes=list(notes),
        slots=slots,
        plates=plates,
        assignments=auto_assign(slots, printer),
    )


def split_slots(parsed_plates):
    """Separates the filament slots (type, colour) from each plate's usage,
    since a project's slots are shared by all of its plates."""
    slots = {}
    plates = []
    for plate in parsed_plates:
        for f in plate["filaments"]:
            slots.setdefault(f["slot"], {"slot": f["slot"], "type": f["type"], "color": f["color"]})
        plates.append({
            "index": plate["index"],
            "print_time_seconds": plate["print_time_seconds"],
            "filaments": [{"slot": f["slot"], "grams": f["grams"]} for f in plate["filaments"]],
        })
    return sorted(slots.values(), key=lambda s: s["slot"]), plates


def auto_assign(slots, printer):
    """Matches each slot to a spool, preferring the ones loaded in the printer;
    a single unmatched filament falls back to whatever is mounted on it."""
    assignments = {}
    for slot in slots:
        spool = Spool.objects.best_match(slot["type"], slot["color"], printer=printer)
        if spool:
            assignments[str(slot["slot"])] = spool.id
    if len(slots) == 1 and not assignments and printer and printer.mounted_spool_id:
        assignments[str(slots[0]["slot"])] = printer.mounted_spool_id
    return assignments


def _shortages(filaments, spool_for):
    needed = {}
    for f in filaments:
        spool = spool_for(f["slot"])
        if spool:
            needed[spool] = needed.get(spool, 0) + f["grams"]
    return [
        {
            "spool": spool.id,
            "spool_name": f"{spool.color_name} {spool.material}",
            "needed_g": round(grams, 1),
            "remaining_g": spool.remaining_weight_grams,
        }
        for spool, grams in needed.items()
        if grams > spool.remaining_weight_grams
    ]


def _usage_summary(printer, filaments, seconds, spool_for):
    return {
        "print_time_seconds": seconds,
        "grams": round(sum(f["grams"] for f in filaments), 1),
        "cost": compute_cost(printer, [(spool_for(f["slot"]), f["grams"]) for f in filaments], seconds),
        "shortages": _shortages(filaments, spool_for),
    }


def summarize(estimate):
    """Slots with their spools, plus time, grams, cost and spool shortages for
    each plate and for printing every plate."""
    spool_ids = [i for i in estimate.assignments.values() if i]
    spools = {s.id: s for s in Spool.objects.filter(id__in=spool_ids)}

    def spool_for(slot):
        return spools.get(estimate.assignments.get(str(slot)))

    slots = []
    for slot in estimate.slots:
        spool = spool_for(slot["slot"])
        slots.append({
            **slot,
            "spool": spool.id if spool else None,
            "spool_name": spool.color_name if spool else None,
            "spool_material": spool.material if spool else None,
            "spool_color_hex": spool.color_hex if spool else None,
            "spool_remaining_g": spool.remaining_weight_grams if spool else None,
            "spool_has_price": bool(spool and spool.price),
        })

    plates = [
        {"index": p["index"], "filaments": p["filaments"],
         **_usage_summary(estimate.printer, p["filaments"], p["print_time_seconds"], spool_for)}
        for p in estimate.plates
    ]

    # Every plate printed once
    combined = {}
    for p in estimate.plates:
        for f in p["filaments"]:
            combined[f["slot"]] = combined.get(f["slot"], 0) + f["grams"]
    total_seconds = sum(p["print_time_seconds"] or 0 for p in estimate.plates) or None
    total = _usage_summary(
        estimate.printer,
        [{"slot": s, "grams": g} for s, g in combined.items()],
        total_seconds,
        spool_for,
    )

    return {"slots": slots, "plates": plates, "total": total}


def purge_old_files():
    """Drops uploads past retention. A quick cost check that wasn't added to To Print
    goes too; a planned print's estimate stays, without its file."""
    cutoff = timezone.now() - FILE_RETENTION
    old = Estimate.objects.filter(created_at__lt=cutoff)
    for estimate in old.filter(planned_print=None):
        estimate.file.delete(save=False)
        estimate.delete()
    for estimate in old.exclude(file=""):
        estimate.file.delete(save=True)
