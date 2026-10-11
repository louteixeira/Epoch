"""
What's loaded in a printer's filament slots, for printers that feed from a
multi-filament unit. Each system has its own reader (Creality's CFS is the only
one so far), and they all describe a slot the same way:

    {"code": "T1A", "material": "PETG", "color": "#FFFFFF"}

The code is whatever the printer calls the slot; an empty slot has neither
material nor colour.
"""
from . import creality_cfs

# Tried in order; a reader answers None for a printer that isn't its system
READERS = [creality_cfs.read_slots]


def read_slots(moonraker_url):
    """The slots a printer reports right now; None when it can't be reached or has none that can be read."""
    for reader in READERS:
        slots = reader(moonraker_url)
        if slots is not None:
            return slots
    return None
