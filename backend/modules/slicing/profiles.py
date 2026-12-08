"""
OrcaSlicer profiles made from a sliced G-code's settings, so Epoch slices the way the user's
own slicer last did. Creality Print, OrcaSlicer and Bambu Studio write every setting at the
end of their G-code (`; key = value` between CONFIG_BLOCK_START and CONFIG_BLOCK_END); those
are split into the printer, process and per-slot filament profiles Orca's command line takes.
Nothing here touches the database.
"""
import re

from .orca_keys import FILAMENT_KEYS, MACHINE_KEYS

CONFIG_LINE = re.compile(r"^; ([a-z0-9_]+) = (.*)$")

# Left out, so Orca uses its own defaults: post-processing scripts (Epoch never runs them).
# Empty values are left out too: Orca aborts on some ("Assigning from an empty vector").
DROPPED = {"post_process"}

# Purge settings live in the process; Orca sizes them by the filaments loaded, so they are cut
# to the slots a slice uses (see process_for)
FLUSH_MATRIX = "flush_volumes_matrix"
FLUSH_VECTOR = "flush_volumes_vector"

# mm³ purged changing between two filaments the print doesn't give a volume for (both taken
# from the same print slot, as when the printer's newest print was one colour): Creality
# Print's usual volume between two different colours on the Hi
DEFAULT_FLUSH_MM3 = 280


class ProfileError(Exception):
    """The G-code has no settings to slice with; the message is shown to the user."""


def read_settings(text):
    """The settings block of a sliced G-code (its end is enough), as {key: raw value}."""
    settings = {}
    inside = False
    for line in text.splitlines():
        if "CONFIG_BLOCK_START" in line:
            inside = True
        elif "CONFIG_BLOCK_END" in line:
            break
        elif inside and (match := CONFIG_LINE.match(line)):
            settings[match[1]] = match[2]
    if "printer_settings_id" not in settings or "filament_colour" not in settings:
        raise ProfileError("This print's G-code has no slicer settings Epoch can slice with.")
    return settings


def describe(settings):
    """What the settings are, for Settings: the slicer's printer, process and filament names."""

    def first(key):
        return settings.get(key, "").split(";")[0].strip('"') or None

    return {
        "printer_profile": first("printer_settings_id"),
        "process": first("print_settings_id"),
        "filament": first("filament_settings_id"),
    }


def split(settings):
    """(machine, process, filament) dicts of raw values, by which profile Orca reads each from."""
    machine, process, filament = {}, {}, {}
    for key, value in settings.items():
        if key in DROPPED or value.strip() in ("", '""'):
            continue
        (machine if key in MACHINE_KEYS else filament if key in FILAMENT_KEYS else process)[key] = value
    return machine, process, filament


def slot_count(settings):
    return len(settings["filament_colour"].split(";"))


def _per_slot(value, count):
    """A filament setting's values, one per slot, or None when it has one value for all."""
    for separator in (";", ","):
        parts = value.split(separator)
        if len(parts) == count and count > 1:
            return parts
    return None


def filament_for(filament, count, slot, overrides):
    """The filament profile for one 0-based slot of the print, with a spool's own values
    (colour, type, density) in place of the slicer's."""
    profile = {}
    for key, value in filament.items():
        parts = _per_slot(value, count)
        value = parts[slot] if parts else value
        # ";;;;;" (nothing for any slot) leaves one empty value, which Orca aborts on
        if value.strip(' "'):
            profile[key] = value
    profile.update(overrides)
    return profile


def flush_matrix(process, slots):
    """The purge volumes between the slice's filaments, row = from, column = to, for these
    0-based print slots in Orca's filament order. Two filaments taken from the same print slot
    get DEFAULT_FLUSH_MM3 between them rather than 0. None when the print has no purge table."""
    try:
        values = [float(v) for v in process[FLUSH_MATRIX].split(",")]
    except (KeyError, ValueError):
        return None
    size = round(len(values) ** 0.5)
    if size * size != len(values) or any(s >= size for s in slots):
        return None
    return [
        [0.0 if i == j else values[a * size + b] if a != b else float(DEFAULT_FLUSH_MM3)
         for j, b in enumerate(slots)]
        for i, a in enumerate(slots)
    ]


def process_for(process, slots):
    """The process profile for a slice whose filaments come from these 0-based print slots, in
    Orca's filament order: the purge table rebuilt for them, since Orca refuses one sized for
    other filaments."""
    profile = dict(process)
    matrix = flush_matrix(process, slots)
    profile.pop(FLUSH_MATRIX, None)
    if matrix:
        profile[FLUSH_MATRIX] = ",".join(f"{v:g}" for row in matrix for v in row)
    if FLUSH_VECTOR in profile:
        # Two values (unload, load) per filament, in the print's slot order
        values = profile[FLUSH_VECTOR].split(",")
        pairs = [values[2 * s: 2 * s + 2] for s in slots]
        if all(len(pair) == 2 for pair in pairs):
            profile[FLUSH_VECTOR] = ",".join(v for pair in pairs for v in pair)
        else:
            del profile[FLUSH_VECTOR]
    return profile


def as_orca(values, kind, name):
    """A profile file's contents: the raw values, plus what Orca needs to load it on its own."""
    return {**values, "type": kind, "name": name, "from": "User"}
