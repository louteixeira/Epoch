"""
Reads the print estimates slicers write into their output files: the
`; key = value` G-code comments of Creality Print (shared by OrcaSlicer and
PrusaSlicer, which it descends from) and the slice info inside sliced 3MF
projects. The G-code comments and preview pictures are read by Prusa's
gcode-metadata library. Only formats checked against real files are read; other
slicers' G-code is turned away rather than guessed at. Nothing here touches the
database.

A parsed file is a list of plates:
    {"index": 1, "print_time_seconds": 3046,
     "filaments": [{"slot": 1, "type": "PLA", "color": "#FFFFFF", "grams": 13.37}]}
Slots are the slicer's 1-based filament numbers, shared by every plate of a project.
Filaments read from G-code also carry their length in "mm".
"""
import base64
import re
import zipfile
import xml.etree.ElementTree as ET

from gcode_metadata import FDMMetaData, estimated_to_seconds, get_preview
from gcode_metadata.metadata import MMUAttribute, get_mmu_name, same_or_nothing

from . import threemf

# What the estimator accepts: sliced output, and models to estimate from their shape
GCODE_EXTENSIONS = (".gcode", ".gco", ".g")
MODEL_EXTENSIONS = (".3mf", ".stl")
UPLOAD_EXTENSIONS = MODEL_EXTENSIONS + GCODE_EXTENSIONS

# Slicers put the estimates in a header at the top and the config block at the
# end; everything in between is moves, so G-code is only read at both ends
GCODE_HEAD_BYTES = 512 * 1024
GCODE_TAIL_BYTES = 1024 * 1024

# Caps for reading zip members, which can claim any size
MAX_CONFIG_BYTES = 10 * 1024 * 1024
MAX_PLATE_GCODE_BYTES = 1024 * 1024 * 1024


class EstimateError(Exception):
    """The file can't be estimated; the message is shown to the user."""


class NotSlicedError(EstimateError):
    """The file is a model with no slicer output; estimate it from its shape instead."""


def parse_hex_color(hex_str):
    try:
        hex_str = hex_str.strip().lstrip('#')
        if len(hex_str) == 6:
            r = int(hex_str[0:2], 16)
            g = int(hex_str[2:4], 16)
            b = int(hex_str[4:6], 16)
            return r, g, b
    except Exception:
        pass
    return None


def color_distance(rgb1, rgb2):
    return (rgb1[0] - rgb2[0])**2 + (rgb1[1] - rgb2[1])**2 + (rgb1[2] - rgb2[2])**2


def normalize_color(value):
    """'#ffffffff' (RGBA, as Bambu writes it) -> '#FFFFFF'."""
    value = (value or "").strip().strip('\'"').lstrip("#")
    if len(value) == 8:
        value = value[:6]
    return f"#{value.upper()}" if parse_hex_color(value) else None


def _split(value):
    """A slicer's per-filament list: 'PLA;PETG' in G-code comments, a JSON list in project settings."""
    if not value:
        return []
    if isinstance(value, list):
        return [str(part).strip() for part in value]
    return [part.strip().strip('\'"[]') for part in re.split(r"[;,]", value.strip('\'"[]'))]


def _floats(value):
    numbers = []
    for part in _split(value):
        try:
            numbers.append(float(re.sub(r"[^\d.]", "", part)))
        except ValueError:
            numbers.append(0.0)
    return numbers


def nth(values, i):
    """The i-th per-filament value, or None when the slicer didn't give one."""
    return values[i] if 0 <= i < len(values) and values[i] else None


FILAMENT_TYPE = "filament_type"
FILAMENT_COLOUR = "filament_colour"


def filament_settings(config):
    """(types, colours, densities) for each filament slot of a project's settings."""
    return (
        _split(config.get(FILAMENT_TYPE)),
        [normalize_color(c) for c in _split(config.get(FILAMENT_COLOUR))],
        _floats(config.get("filament_density")),
    )


class SlicerComments(FDMMetaData):
    """The library's reader for a G-code's comments and preview pictures, taught
    the one key it leaves out: each filament's colour."""

    MMUAttrs = {**FDMMetaData.MMUAttrs, FILAMENT_COLOUR: MMUAttribute(";", str, same_or_nothing)}
    Attrs = {**FDMMetaData.Attrs, FILAMENT_COLOUR: str, get_mmu_name(FILAMENT_COLOUR): list}

    def __init__(self, text):
        super().__init__("")
        data = text.replace("\r\n", "\n").encode()
        try:
            self.load_from_chunk(data, len(data))
        except AssertionError:
            # Raised for a preview that isn't the length it declares; what was read up to there is kept
            pass

    def per_filament(self, key):
        """A key's values, one per filament. The library files several values
        under their own name and a lone one under the key itself."""
        return self.data.get(get_mmu_name(key)) or ([self.data[key]] if key in self.data else [])


def parse_gcode_metadata(text):
    """Reads one plate's estimate from G-code comments. Fields the slicer
    didn't write come back as None (time) or are left out (filaments)."""
    comments = SlicerComments(text)
    types = comments.per_filament(FILAMENT_TYPE)
    colors = [normalize_color(color) for color in comments.per_filament(FILAMENT_COLOUR)]

    lengths = comments.per_filament("filament used [mm]")

    # Projects list every loaded filament, including ones this plate never uses
    filaments = [
        {"slot": i + 1, "type": nth(types, i), "color": nth(colors, i), "grams": round(g, 2), "mm": nth(lengths, i) or 0}
        for i, g in enumerate(comments.per_filament("filament used [g]")) if g > 0
    ]
    seconds = estimated_to_seconds(comments.data.get("estimated printing time (normal mode)", ""))
    return {"print_time_seconds": seconds, "filaments": filaments}


def parse_thumbnail(text):
    """The largest PNG preview picture in a G-code header, as bytes; None without one."""
    previews = {size: image for size, image in SlicerComments(text).thumbnails.items() if size.endswith("_PNG")}
    largest = get_preview(previews)
    try:
        return base64.b64decode(previews[largest.to_thumbnail_info()]) if largest else None
    except ValueError:
        return None


# Creality Print names its output <model file>_<material>_<print time>.gcode,
# and the parts of a project obj_<n>_<part>
PRINT_SUFFIX = re.compile(r"_[^_]+_(?:\d+[dhms])+$")
PART_PREFIX = re.compile(r"^obj_\d+_")
MODEL_EXTENSION = re.compile(r"\.(?:stl|step|stp|3mf|obj)(?=$|[._])", re.IGNORECASE)


def title_from_filename(filename):
    """'Ditto+Body+-+violet.stl_PLA_2h32m32s.gcode' -> 'Ditto Body - violet'."""
    name = filename.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    name = PART_PREFIX.sub("", PRINT_SUFFIX.sub("", name))
    name = re.sub(r"[+_\s]+", " ", MODEL_EXTENSION.sub("", name)).strip()
    return name[:1].upper() + name[1:] if name else filename


def has_estimate(plate):
    return bool(plate["print_time_seconds"]) or any(f["grams"] > 0 for f in plate["filaments"])


def read_head_and_tail(stream):
    """Reads the start and end of a G-code stream without holding the moves.
    Works on non-seekable streams such as zip members."""
    head = stream.read(GCODE_HEAD_BYTES)
    tail = b""
    read = len(head)
    while chunk := stream.read(GCODE_TAIL_BYTES):
        read += len(chunk)
        if read > MAX_PLATE_GCODE_BYTES:
            raise EstimateError("This G-code is too large to read.")
        tail = (tail + chunk)[-GCODE_TAIL_BYTES:]
    return (head + b"\n" + tail).decode("utf-8", errors="replace")


def parse_slice_info(xml_bytes):
    """Plates from a sliced 3MF's slice info (Bambu Studio, Orca)."""
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return []
    plates = []
    for position, plate in enumerate(root.iter("plate"), start=1):
        meta = {m.get("key"): m.get("value") for m in plate.findall("metadata")}
        filaments = []
        for f in plate.findall("filament"):
            try:
                grams = float(f.get("used_g") or 0)
            except ValueError:
                grams = 0.0
            filaments.append({
                "slot": int(f.get("id") or len(filaments) + 1),
                "type": f.get("type") or None,
                "color": normalize_color(f.get("color")),
                "grams": round(grams, 2),
            })
        try:
            seconds = int(float(meta.get("prediction") or 0)) or None
        except ValueError:
            seconds = None
        plates.append({
            "index": int(meta.get("index") or position),
            "print_time_seconds": seconds,
            "filaments": [f for f in filaments if f["grams"] > 0] or filaments,
        })
    return plates


def _read_3mf(archive):
    names = archive.namelist()
    plates = []
    if threemf.SLICE_INFO in names:
        info = archive.getinfo(threemf.SLICE_INFO)
        if info.file_size <= MAX_CONFIG_BYTES:
            plates = [p for p in parse_slice_info(archive.read(info)) if has_estimate(p)]
    if not plates:
        # Fall back to the G-code embedded per plate
        plate_gcodes = sorted(
            (int(match.group(1)), name)
            for name in names if (match := threemf.PLATE_GCODE.fullmatch(name))
        )
        for index, name in plate_gcodes:
            with archive.open(name) as member:
                plate = parse_gcode_metadata(read_head_and_tail(member))
            if has_estimate(plate):
                plates.append({"index": index, **plate})
    if not plates:
        raise NotSlicedError("This 3MF hasn't been sliced.")
    return plates


def read_print_file(upload, filename):
    """Parses an uploaded G-code or 3MF into plates. Raises NotSlicedError for
    models without slicer output, and EstimateError with a user-facing message
    when the file can't be used at all."""
    lower = filename.lower()
    upload.seek(0)
    magic = upload.read(4)
    upload.seek(0)

    if magic == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(upload) as archive:
                return _read_3mf(archive)
        except zipfile.BadZipFile:
            raise EstimateError("This file looks like a 3MF but couldn't be opened.")
    if lower.endswith(".stl"):
        raise NotSlicedError("STL files only contain the shape.")
    if lower.endswith(".bgcode") or magic == b"GCDE":
        raise EstimateError(
            "Binary G-code isn't supported. Turn off binary G-code in your slicer's printer settings and export again."
        )
    if not lower.endswith(GCODE_EXTENSIONS):
        raise EstimateError(f"Upload one of these file types: {', '.join(UPLOAD_EXTENSIONS)}.")

    plate = parse_gcode_metadata(read_head_and_tail(upload))
    if not has_estimate(plate):
        raise EstimateError(
            "No estimate was found in this G-code. "
            "G-code from Creality Print, OrcaSlicer and PrusaSlicer is supported."
        )
    return [{"index": 1, **plate}]
