"""
The filament materials Epoch knows about. Their names and densities are defined
here and nowhere else: spool choices, weight conversions, estimates and the
frontend (through /api/materials/) all read this table.
"""
import math
import re

# code: (label, density in g/cm3)
MATERIALS = {
    "PLA": ("PLA", 1.24),
    "PLA+": ("PLA+", 1.24),
    "PETG": ("PETG", 1.27),
    "ABS": ("ABS", 1.04),
    "ASA": ("ASA", 1.07),
    "TPU": ("TPU", 1.21),
    "NYLON": ("Nylon", 1.08),
    "OTHER": ("Other", 1.20),
}

# Assumed when a file or printer doesn't say what was printed
DEFAULT_MATERIAL = "PLA"
# Stands in for materials a slicer names that aren't in the table
UNKNOWN_MATERIAL = "OTHER"

MATERIAL_CHOICES = [(code, label) for code, (label, _) in MATERIALS.items()]

FILAMENT_DIAMETER_MM = 1.75


def material_code(name):
    """The material a slicer's filament type is a variant of: 'PETG-HF', 'PET-G'
    and 'Hyper PETG' are PETG. A name without a known material is kept as it is."""
    name = (name or "").strip().upper()
    squashed = re.sub(r"[^A-Z0-9+]", "", name)
    known = [code for code in MATERIALS if code != UNKNOWN_MATERIAL and code in squashed]
    return max(known, key=len) if known else name


def density(material=None):
    """g/cm3 for a spool's material or a slicer's filament type."""
    if not material:
        material = DEFAULT_MATERIAL
    return MATERIALS.get(material.upper(), MATERIALS[UNKNOWN_MATERIAL])[1]


# Weights are kept to a tenth of a gram
GRAM_DECIMALS = 1


def round_grams(grams):
    return round(grams, GRAM_DECIMALS)


def mm_to_grams(length_mm, material=None):
    """Filament length in millimeters to grams."""
    volume_cm3 = math.pi * (FILAMENT_DIAMETER_MM / 2.0) ** 2 * length_mm / 1000.0
    return round_grams(volume_cm3 * density(material))
