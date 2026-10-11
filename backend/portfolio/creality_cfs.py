"""
Reads what's loaded in a Creality CFS from Klipper's `box` object, as the
Creality Hi reports it through Moonraker (checked against one live printer):

    "T1": {"state": "connect", "color_value": ["0FFFFFF", "", "0BA552A", ""], ...}
    "same_material": [["000003", "0FFFFFF", ["T1A"], "PETG"], ["", "", ["T1B", "T1D"], ""], ...]

Units are T1 to T4, each with slots A to D. Nothing here touches the database.
"""
import requests

from .gcode_meta import normalize_color

UNITS = "1234"
SLOT_LETTERS = "ABCD"

BOX_QUERY = "printer/objects/query?box"


def parse_box(box):
    """[{code, material, color}] for every slot of the connected units; an
    empty slot has neither material nor colour."""
    # The readable material name only appears in the groups of matching slots
    materials = {
        code: name or None
        for _, _, codes, name in box.get("same_material", [])
        for code in codes
    }
    slots = []
    for unit in UNITS:
        state = box.get(f"T{unit}", {})
        if state.get("state") != "connect":
            continue
        for letter, color in zip(SLOT_LETTERS, state.get("color_value", [])):
            code = f"T{unit}{letter}"
            # Colours carry one leading character before the RGB hex
            slots.append({"code": code, "material": materials.get(code), "color": normalize_color(str(color)[-6:])})
    return slots


def read_slots(moonraker_url):
    """The slots a printer reports right now; None when it can't be reached or has no CFS."""
    try:
        response = requests.get(f"{moonraker_url}/{BOX_QUERY}", timeout=5)
        return parse_box(response.json()["result"]["status"]["box"])
    except Exception:
        # Offline, no `box` object, or a firmware that shapes it differently
        return None
