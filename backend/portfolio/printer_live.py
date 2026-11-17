"""
What a printer is doing right now, read from the printer only while someone is looking.
Nothing here touches the database.
"""
import requests

LIVE_QUERY = "printer/objects/query?print_stats&display_status&virtual_sdcard"
PROBE_TIMEOUT = (0.5, 2)


def read_live(moonraker_url):
    """The print under way, or None when Moonraker can't be reached."""
    try:
        # A switched-off printer never answers, so connecting gives up quickly: this is polled
        response = requests.get(f"{moonraker_url}/{LIVE_QUERY}", timeout=PROBE_TIMEOUT)
        response.raise_for_status()
        status = response.json()["result"]["status"]
    except (requests.RequestException, ValueError, KeyError, TypeError):
        return None
    return parse_live(status)


def parse_live(status):
    stats = status.get("print_stats") or {}
    info = stats.get("info") or {}
    progress = (status.get("display_status") or {}).get("progress")
    if not progress:
        progress = (status.get("virtual_sdcard") or {}).get("progress") or 0
    elapsed = stats.get("print_duration") or 0
    # The slicer's estimate isn't reported, so time left follows the pace so far
    remaining = round(elapsed / progress - elapsed) if progress >= 0.01 and elapsed else None
    return {
        "state": stats.get("state") or "standby",
        "filename": stats.get("filename") or "",
        "progress": round(progress, 4),
        "layer": info.get("current_layer"),
        "total_layers": info.get("total_layer"),
        "elapsed_seconds": round(elapsed),
        "remaining_seconds": remaining,
    }
