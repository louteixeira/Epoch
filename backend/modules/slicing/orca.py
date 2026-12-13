"""
Runs OrcaSlicer's command line on a model and reads back its estimate. Orca is a separate
program the user installs (AGPL-3.0, so it isn't bundled with Epoch); only its path is kept.

A slice gets its own temporary folder with the profiles, the model and Orca's output, and an
empty data folder so the user's own Orca settings never change the result. Nothing here
touches the database.
"""
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from portfolio.gcode_meta import parse_gcode_metadata, read_head_and_tail

from . import profiles

# A slice that takes longer is given up on; a large multi-plate project takes a minute or two
TIMEOUT_SECONDS = 600
VERSION_TIMEOUT_SECONDS = 30
FILAMENT_DIAMETER_MM = 1.75

# Where installers put Orca, tried when no path is set
KNOWN_PATHS = [
    r"C:\Program Files\OrcaSlicer\orca-slicer.exe",
    "/Applications/OrcaSlicer.app/Contents/MacOS/OrcaSlicer",
    "/usr/bin/orca-slicer",
    "/usr/local/bin/orca-slicer",
    "/opt/OrcaSlicer/bin/orca-slicer",
]

TOOL_CHANGE = re.compile(r"^T(\d+)\s*$", re.MULTILINE)


class SliceError(Exception):
    """The model couldn't be sliced; the message is shown to the user."""


def find_orca(path=""):
    """The Orca program to run: the path set in Settings, else one found where it's usually
    installed, else None."""
    if path.strip():
        candidate = Path(path.strip())
        # A macOS app bundle or an install folder rather than the program itself
        if candidate.is_dir():
            for inner in ("Contents/MacOS/OrcaSlicer", "orca-slicer.exe", "bin/orca-slicer", "AppRun"):
                if (candidate / inner).is_file():
                    return str(candidate / inner)
            return None
        return str(candidate) if candidate.is_file() else None
    for known in KNOWN_PATHS:
        if Path(known).is_file():
            return known
    return shutil.which("orca-slicer")


def orca_version(program):
    """Orca's version line (e.g. "OrcaSlicer-2.5.1"), or None when it doesn't run."""
    # In a folder of its own: Orca writes a result.json wherever it runs
    try:
        with tempfile.TemporaryDirectory(prefix="epoch-orca-") as work:
            result = subprocess.run([program, "--help"], capture_output=True, text=True, errors="replace",
                                    cwd=work, timeout=VERSION_TIMEOUT_SECONDS, **_hidden_window())
    except (OSError, subprocess.TimeoutExpired):
        return None
    match = re.search(r"OrcaSlicer-[\w.]+", result.stdout + result.stderr)
    return match[0] if match else None


def _hidden_window():
    """Keeps a console window from flashing up on Windows each time Orca runs."""
    if os.name == "nt":
        return {"creationflags": subprocess.CREATE_NO_WINDOW}
    return {}


def slice_model(program, settings, model_path, filaments):
    """Slices a model with the settings of a print the user made.

    filaments: one per Orca filament, in order, so filament n is the model's slot n: the
    print's 0-based slot to take settings from and the spool values to put in it,
    [(slot, {"filament_colour": "#FFFFFF", ...})].
    Returns plates in portfolio.gcode_meta's format (slot n = filament n), with the purge Orca
    leaves out added.
    """
    machine, process, filament = profiles.split(settings)
    count = profiles.slot_count(settings)
    slots = [slot for slot, _ in filaments]
    if any(not 0 <= slot < count for slot in slots):
        raise SliceError("A filament slot isn't in the print Epoch slices like.")
    process = profiles.process_for(process, slots)
    purge = profiles.flush_matrix(process, list(range(len(slots))))
    try:
        multiplier = float(process.get("flush_multiplier", "1").split(",")[0])
    except ValueError:
        multiplier = 1.0

    # Antivirus or a killed Orca can keep files open on Windows; a leftover folder is harmless
    with tempfile.TemporaryDirectory(prefix="epoch-slice-", ignore_cleanup_errors=True) as work:
        work = Path(work)
        files = {
            "machine.json": profiles.as_orca(machine, "machine", "Epoch printer"),
            "process.json": profiles.as_orca(process, "process", "Epoch process"),
        }
        for n, (slot, overrides) in enumerate(filaments, start=1):
            files[f"filament{n}.json"] = profiles.as_orca(
                profiles.filament_for(filament, count, slot, overrides), "filament", f"Epoch filament {n}")
        for name, content in files.items():
            (work / name).write_text(json.dumps(content))
        (work / "data").mkdir()
        (work / "out").mkdir()

        filament_files = ";".join(str(work / f"filament{n}.json") for n in range(1, len(filaments) + 1))
        command = [
            program, "--datadir", str(work / "data"), "--slice", "0",
            "--load-settings", f"{work / 'machine.json'};{work / 'process.json'}",
            "--load-filaments", filament_files,
            "--outputdir", str(work / "out"),
        ]
        if model_path.suffix.lower() == ".stl":
            command += ["--arrange", "1", "--orient", "1"]
        command.append(str(model_path))
        try:
            result = subprocess.run(command, capture_output=True, text=True, errors="replace", cwd=work,
                                    timeout=TIMEOUT_SECONDS, **_hidden_window())
        except subprocess.TimeoutExpired:
            raise SliceError("Slicing took too long. Try a simpler model.")
        except OSError:
            raise SliceError("OrcaSlicer couldn't be started. Check its path in Settings \u2192 Modules.")

        gcodes = sorted(work.glob("out/plate_*.gcode"), key=lambda p: int(re.sub(r"\D", "", p.stem) or 0))
        if result.returncode != 0 or not gcodes:
            raise SliceError(_failure(work / "out" / "result.json", result))
        return [_read_plate(path, purge, multiplier) for path in gcodes]


def _failure(result_file, result):
    """Orca's own reason (result.json on Linux, else its last output line)."""
    try:
        reason = json.loads(result_file.read_text()).get("error_string")
    except (OSError, ValueError):
        reason = None
    if not reason:
        lines = [line for line in (result.stderr + result.stdout).splitlines() if line.strip() and "orientation" not in line]
        reason = lines[-1] if lines else f"OrcaSlicer stopped (code {result.returncode})."
    return f"OrcaSlicer couldn't slice this: {reason.strip()}"


def _read_plate(path, purge, multiplier=1.0):
    """One plate's estimate from Orca's G-code, plus the filament a multi-colour print purges
    at each change, which Orca leaves out. Its time already counts each change: the printer's
    machine_load_filament_time and the prime tower. purge: mm³ per change, row = from, scaled
    by the print's flush multiplier."""
    with open(path, "rb") as stream:
        text = read_head_and_tail(stream)
    plate = {"index": int(re.sub(r"\D", "", path.stem) or 1), **parse_gcode_metadata(text)}
    if purge and len(purge) > 1:
        purged = _purge_grams(_changes(path), purge, multiplier, plate["filaments"])
        for f in plate["filaments"]:
            f["grams"] = round(f["grams"] + purged.get(f["slot"], 0), 2)
    return plate


def _changes(path):
    """How many times the print switches from one filament to another: {(from, to): count},
    1-based like the estimate's slots."""
    changes = {}
    previous = None
    with open(path, errors="replace") as gcode:
        for line in gcode:
            if line.startswith("T") and (match := TOOL_CHANGE.match(line)):
                tool = int(match[1]) + 1
                if previous is not None and tool != previous:
                    changes[(previous, tool)] = changes.get((previous, tool), 0) + 1
                previous = tool
    return changes


def _purge_grams(changes, purge, multiplier, plate_filaments):
    """Grams purged into each filament as it's loaded: the purge volume for that change times
    the flush multiplier, as Creality Print counts it."""
    densities = {f["slot"]: f["grams"] / _volume_cm3(f["mm"]) for f in plate_filaments if f.get("mm")}
    purged = {}
    for (source, target), count in changes.items():
        if source <= len(purge) and target <= len(purge) and target in densities:
            mm3 = purge[source - 1][target - 1] * multiplier * count
            purged[target] = purged.get(target, 0) + mm3 / 1000 * densities[target]
    return purged


def _volume_cm3(length_mm):
    return math.pi * (FILAMENT_DIAMETER_MM / 2) ** 2 * length_mm / 1000

