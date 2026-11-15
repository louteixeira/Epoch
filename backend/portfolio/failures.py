"""What failed prints cost: the numbers the home page leads with.

A job failed when the printer stopped it (FAILURE, ABORTED) or when the user
gave a 👎 to one the printer called done. What it lost is the filament it used
(what the printer measured, so partial for a print stopped halfway) and what
that filament and the printer's electricity cost.
"""

from collections import defaultdict

from django.utils import timezone

from .materials import round_grams
from .models import PrintJob

# Months shown in the chart, this one included
MONTHS = 12
# Failures listed under the chart
RECENT_FAILURES = 5


def is_failed(job):
    return job.outcome in ("FAILURE", "ABORTED") or job.rating == PrintJob.THUMBS_DOWN


def job_materials(job):
    """The materials a job printed with: its spools', or the slicer's names for filament without one."""
    return sorted({
        (item.spool.material if item.spool else item.slicer_material).upper()
        for item in job.spool_items.all()
        if item.spool or item.slicer_material
    })


def month_keys(now):
    """'2025-12' … '2026-11': the last MONTHS months, oldest first."""
    year, month = now.year, now.month
    keys = []
    for _ in range(MONTHS):
        keys.append(f"{year}-{month:02}")
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return keys[::-1]


def rates(counts, describe):
    """Jobs and failures per group, the busiest first, then by name."""
    groups = [{**describe(key), "jobs": jobs, "failed": failed} for key, (jobs, failed) in counts.items()]
    return sorted(groups, key=lambda group: (-group["jobs"], group["name"]))


def failure_stats():
    jobs = PrintJob.objects.select_related("printer").prefetch_related("spool_items__spool").order_by("-started_at")
    months = {key: {"month": key, "jobs": 0, "failed": 0, "lost_cost": 0.0, "lost_g": 0.0} for key in month_keys(timezone.localtime())}
    by_material = defaultdict(lambda: [0, 0])
    by_printer = defaultdict(lambda: [0, 0])
    printers = {}
    totals = {"jobs": 0, "failed": 0, "lost_cost": 0.0, "lost_g": 0.0, "print_time_seconds": 0, "material_used_g": 0.0}
    recent = []

    for job in jobs:
        failed = is_failed(job)
        lost_cost = job.cost()["total_cost"] if failed else 0.0
        lost_g = job.material_used_g if failed else 0.0
        for counts in (totals, months.get(timezone.localtime(job.started_at).strftime("%Y-%m"))):
            if counts is not None:
                counts["jobs"] += 1
                counts["failed"] += failed
                counts["lost_cost"] += lost_cost
                counts["lost_g"] += lost_g
        totals["print_time_seconds"] += job.print_time_seconds
        totals["material_used_g"] += job.material_used_g
        for material in job_materials(job):
            by_material[material][0] += 1
            by_material[material][1] += failed
        if job.printer:
            printers[job.printer_id] = {"id": job.printer_id, "name": job.printer.name}
            by_printer[job.printer_id][0] += 1
            by_printer[job.printer_id][1] += failed
        if failed and len(recent) < RECENT_FAILURES:
            recent.append({
                "id": job.id,
                "title": job.title,
                "started_at": job.started_at,
                "outcome": job.outcome,
                "rating": job.rating,
                "notes": job.notes,
                "printer_name": job.printer.name if job.printer else None,
                "lost_cost": lost_cost,
                "lost_g": round_grams(lost_g),
            })

    for counts in (totals, *months.values()):
        counts["lost_cost"] = round(counts["lost_cost"], 2)
        counts["lost_g"] = round_grams(counts["lost_g"])
    totals["material_used_g"] = round_grams(totals["material_used_g"])
    return {
        "totals": totals,
        "months": list(months.values()),
        "by_material": rates(by_material, lambda material: {"name": material}),
        "by_printer": rates(by_printer, printers.get),
        "recent_failures": recent,
    }
