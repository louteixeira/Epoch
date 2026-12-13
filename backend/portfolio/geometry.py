"""
Estimates filament and print time from a model's shape, for files that haven't
been sliced (most MakerWorld downloads, and STLs).

Each printed part is reduced to its volume and its surface split by facing
(sides, tops, bottoms). Walls and top/bottom skins are laid over the surface
and the rest is filled at the infill density, using the print settings saved
in the project (Bambu Studio, OrcaSlicer, Creality Print) where there are any.
Time comes from the resulting line lengths over the profile's speeds.

Supports, brims and colour-change purges aren't modelled; the estimate's notes
say so when the project uses them.
"""
import json
import math
import re
import struct
import zipfile
from enum import StrEnum

import numpy as np

from . import threemf
from .gcode_meta import EstimateError, filament_settings, nth
from .materials import density

# Fitted to Bambu Studio's estimates for six plates of two sliced MakerWorld
# projects (times within -5%..+12%). Real moves rarely reach the profile's top
# speed, hence the efficiency; the per-layer time covers travel and layer changes.
SPEED_EFFICIENCY = 0.55
SECONDS_PER_LAYER = 4.0

DEFAULTS = {
    "wall_loops": 2,
    "sparse_infill_density": 15.0,
    "layer_height": 0.2,
    "top_shell_layers": 5,
    "bottom_shell_layers": 3,
    "top_shell_thickness": 0.0,
    "bottom_shell_thickness": 0.0,
    "line_width": 0.42,
    "outer_wall_speed": 200.0,
    "inner_wall_speed": 300.0,
    "sparse_infill_speed": 270.0,
    "top_surface_speed": 200.0,
    "internal_solid_infill_speed": 250.0,
}

MAX_MODEL_BYTES = 1024 * 1024 * 1024
MAX_TRIANGLES = 30_000_000

# Part types in a project's model settings; modifiers and support blockers aren't printed
NORMAL_PART = "normal_part"
NEGATIVE_PART = "negative_part"
PRINTED = {NORMAL_PART: 1, NEGATIVE_PART: -1}

# A 3MF placement that moves nothing: 3x3 linear part over a translation row
IDENTITY = np.vstack([np.eye(3), np.zeros(3)])
IDENTITY.setflags(write=False)

# Binary STL: a text header, a uint32 triangle count, then fixed-size records
STL_HEADER_BYTES = 80
STL_COUNT = struct.Struct("<I")
STL_TRIANGLE = np.dtype([("normal", "<f4", 3), ("v", "<f4", (3, 3)), ("attr", "<u2")])


class Note(StrEnum):
    """What a shape estimate leaves out; the frontend explains each one."""

    SUPPORTS = "supports"
    PURGE = "purge"
    PAINTED = "painted"
    CUTOUTS = "cutouts"
    STL_DEFAULTS = "stl_defaults"


class GeometryError(EstimateError):
    """The shape can't be estimated; the message is shown to the user."""


def _unreadable_mesh():
    return GeometryError("This 3MF has a mesh that couldn't be read.")


def _check_detail(triangles):
    if triangles > MAX_TRIANGLES:
        raise GeometryError("This model is too detailed for a quick estimate.")


# ---- meshes -----------------------------------------------------------------

class Shape:
    """A mesh reduced to what the estimate needs: its signed volume, the
    area vector (normal * 2 * area) of every triangle, and its bounding box.
    `mesh` keeps the vertices and triangles only when a boolean needs them."""

    def __init__(self, verts, tris, keep_mesh=False):
        v0, v1, v2 = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
        cross = np.cross(v1 - v0, v2 - v0)
        self.volume = float(np.einsum("ij,ij->", v0, cross)) / 6.0
        self.area_vectors = cross.astype(np.float32)
        corners = np.array([verts.min(axis=0), verts.max(axis=0)]) if len(verts) else np.zeros((2, 3))
        self.corners = np.array([[x, y, z] for x in corners[:, 0] for y in corners[:, 1] for z in corners[:, 2]])
        self.mesh = (verts.astype(np.float32), tris.astype(np.uint32)) if keep_mesh else None

    def transformed(self, matrix):
        """Volume, area vectors and z range after a 3MF placement (row vectors: p' = p @ A + t)."""
        linear, offset = matrix[:3], matrix[3]
        det = float(np.linalg.det(linear))
        if abs(det) < 1e-12:
            return 0.0, self.area_vectors[:0], (0.0, 0.0)
        # Area vectors transform by the cofactor matrix; |det| keeps them facing out when mirrored
        cofactor = abs(det) * np.linalg.inv(linear).T
        z = (self.corners @ linear + offset)[:, 2]
        return abs(det * self.volume), self.area_vectors @ cofactor.astype(np.float32), (float(z.min()), float(z.max()))


def _matrix(text):
    values = [float(v) for v in (text or "").split()]
    return np.array(values).reshape(4, 3) if len(values) == IDENTITY.size else IDENTITY


def _reference(attrs, default_path):
    """(path, object id, placement) from a <component> or build <item>."""
    return _attr(attrs, b"p:path") or default_path, _attr(attrs, b"objectid"), _matrix(_attr(attrs, b"transform"))


def _attr(attrs, name):
    match = re.search(rb'(?:^|\s)' + re.escape(name) + rb'="([^"]*)"', attrs)
    return match.group(1).decode() if match else None


def _parse_numbers(text, dtype, chunk_bytes=8 * 1024 * 1024):
    """Whitespace-separated numbers, parsed a chunk at a time so the
    intermediate tokens never hold a whole mesh in memory."""
    convert = float if dtype == np.float64 else int
    parts = []
    pos = 0
    while pos < len(text):
        end = text.find(b" ", min(pos + chunk_bytes, len(text)))
        end = len(text) if end == -1 else end
        parts.append(np.fromiter(map(convert, text[pos:end].split()), dtype=dtype))
        pos = end
    return np.concatenate(parts) if parts else np.zeros(0, dtype=dtype)


def _attribute_values(block, element, names, dtype):
    """The named attributes of every <element> in block, as an (n, len(names)) array.

    Meshes run to millions of elements, so the usual layout
    (<vertex x="1" y="2" z="3"/>) is turned into plain numbers with byte
    replaces and parsed in bulk; anything else goes through a regex.
    """
    count = block.count(b"<" + element + b" ")
    text = block[block.find(b">") + 1:]
    if b"<" + element + b" " + names[0] + b'="' in text:
        if text.count(b'="') != count * len(names):
            # Painted triangles and other extensions carry extra attributes
            text = re.sub(rb'\s(?!(?:' + b"|".join(names) + rb')=)[A-Za-z_][\w:]*="[^"]*"', b"", text)
        text = text.replace(b"<" + element + b" " + names[0] + b'="', b" ")
        for name in names[1:]:
            text = text.replace(b'" ' + name + b'="', b" ")
        text = text.replace(b'"/>', b" ")
        try:
            values = _parse_numbers(text, dtype)
        except ValueError:
            values = None
        if values is not None and values.size == count * len(names):
            return values.reshape(-1, len(names))
    pattern = rb"\s(?:" + b"|".join(names) + rb')="([^"]+)"'
    values = np.array(re.findall(pattern, block)).astype(dtype)
    if values.size != count * len(names):
        raise _unreadable_mesh()
    return values.reshape(-1, len(names))


def _parse_mesh(body):
    vblock = body[body.find(b"<vertices"):body.find(b"</vertices>")]
    tblock = body[body.find(b"<triangles"):body.find(b"</triangles>")]
    verts = _attribute_values(vblock, b"vertex", (b"x", b"y", b"z"), np.float64)
    tris = _attribute_values(tblock, b"triangle", (b"v1", b"v2", b"v3"), np.int64)
    if len(tris) and (tris.max() >= len(verts) or tris.min() < 0):
        raise _unreadable_mesh()
    return verts, tris


def _objects(data):
    """(attributes, body) of every <object> in a .model file."""
    pos = 0
    while (start := data.find(b"<object", pos)) != -1:
        head_end = data.find(b">", start)
        end = data.find(b"</object>", head_end)
        if head_end == -1 or end == -1:
            return
        if data[start + 7:start + 8] in (b" ", b">", b"\t", b"\n", b"\r"):
            yield data[start + 7:head_end], data[head_end + 1:end]
        pos = end + 9


class _ModelReader:
    """Collects every object in a 3MF's .model files as
    {(path, object_id): Shape or [(path, object_id, matrix)]}."""

    def __init__(self, archive):
        self.archive = archive
        self.objects = {}
        self.total_bytes = 0
        self.triangles = 0
        self.painted = False

    def read(self, name, keep_mesh_ids=frozenset()):
        info = self.archive.getinfo(name)
        self.total_bytes += info.file_size
        if self.total_bytes > MAX_MODEL_BYTES:
            raise GeometryError("This model is too large for a quick estimate.")
        path = "/" + name
        data = self.archive.read(info)
        self.painted = self.painted or b"paint_color=" in data or b"slic3rpe:mmu_segmentation=" in data
        for attrs, body in _objects(data):
            object_id = _attr(attrs, b"id")
            if b"<mesh" in body:
                verts, tris = _parse_mesh(body)
                self.triangles += len(tris)
                _check_detail(self.triangles)
                self.objects[(path, object_id)] = Shape(verts, tris, keep_mesh=(path, object_id) in keep_mesh_ids)
            else:
                self.objects[(path, object_id)] = [
                    _reference(c, path) for c in re.findall(rb"<component\b([^>]*?)/?>", body)
                ]


def read_stl(data):
    records_start = STL_HEADER_BYTES + STL_COUNT.size
    if len(data) >= records_start:
        count = STL_COUNT.unpack_from(data, STL_HEADER_BYTES)[0]
        if records_start + count * STL_TRIANGLE.itemsize == len(data):
            _check_detail(count)
            records = np.frombuffer(data, dtype=STL_TRIANGLE, count=count, offset=records_start)
            verts = records["v"].reshape(-1, 3).astype(np.float64)
            return verts, np.arange(len(verts)).reshape(-1, 3)
    coords = re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", data)
    if not coords or len(coords) % 3:
        raise GeometryError("This STL couldn't be read.")
    verts = np.array(coords).astype(np.float64).reshape(-1, 3)
    return verts, np.arange(len(verts)).reshape(-1, 3)


# ---- project settings ---------------------------------------------------------

def _number(value, default):
    if isinstance(value, list):
        value = value[0] if value else None
    try:
        return float(str(value).strip().rstrip("%"))
    except (TypeError, ValueError):
        return default


class Settings:
    def __init__(self, values):
        self.values = values

    def overridden(self, overrides):
        return Settings({**self.values, **overrides}) if overrides else self

    def get(self, key):
        return _number(self.values.get(key), DEFAULTS[key])

    def line_width(self, key):
        # 0 means "auto" and percentages are relative to the nozzle; both land near 0.42
        width = _number(self.values.get(key), 0.0)
        if width <= 0 or str(self.values.get(key, "")).strip().endswith("%"):
            width = _number(self.values.get("line_width"), DEFAULTS["line_width"])
        return width if 0.1 < width < 2 else DEFAULTS["line_width"]


def _read_settings(archive):
    try:
        return json.loads(archive.read(threemf.PROJECT_SETTINGS))
    except (KeyError, ValueError):
        return {}


def _read_model_settings(archive):
    """Objects' parts, extruders and setting overrides, and which object
    instances sit on which plate."""
    try:
        text = archive.read(threemf.MODEL_SETTINGS).decode("utf-8", "replace")
    except KeyError:
        return {}, []

    def metadata(block):
        return dict(re.findall(r'<metadata key="([^"]+)" value="([^"]*)"', block))

    objects = {}
    # OrcaSlicer 2.5 adds attributes after the id (auto_drop="1")
    for match in re.finditer(r'<object id="(\d+)"[^>]*>(.*?)</object>', text, re.S):
        object_id, body = match.groups()
        parts = {}
        for part in re.finditer(r'<part id="(\d+)" subtype="([^"]+)"[^>]*>(.*?)</part>', body, re.S):
            parts[part.group(1)] = {"subtype": part.group(2), "settings": metadata(part.group(3))}
        object_body = re.sub(r"<part .*?</part>", "", body, flags=re.S)
        objects[object_id] = {"settings": metadata(object_body), "parts": parts}

    plates = []
    for position, plate in enumerate(re.findall(r"<plate>(.*?)</plate>", text, re.S), start=1):
        meta = metadata(re.sub(r"<model_instance>.*?</model_instance>", "", plate, flags=re.S))
        instances = [
            (m.get("object_id"), int(m.get("instance_id") or 0))
            for m in map(metadata, re.findall(r"<model_instance>(.*?)</model_instance>", plate, re.S))
        ]
        plates.append({"index": int(meta.get("plater_id") or position), "instances": instances})
    return objects, plates


# ---- estimate ---------------------------------------------------------------

def _usage(volume, area_vectors, settings):
    """Extruded volume (mm3) and print time (s) for one part."""
    lengths = np.linalg.norm(area_vectors, axis=1)
    nz = np.divide(area_vectors[:, 2], lengths, out=np.zeros_like(lengths), where=lengths > 0)
    area = lengths / 2.0
    side = float(np.sum(area * np.sqrt(np.clip(1 - nz ** 2, 0, 1))))
    top = float(np.sum(area * np.clip(nz, 0, None)))
    bottom = float(np.sum(area * np.clip(-nz, 0, None)))

    layer = settings.get("layer_height")
    outer_w = settings.line_width("outer_wall_line_width")
    inner_w = settings.line_width("inner_wall_line_width")
    walls = max(1, round(settings.get("wall_loops")))
    top_t = max(settings.get("top_shell_layers") * layer, settings.get("top_shell_thickness"))
    bottom_t = max(settings.get("bottom_shell_layers") * layer, settings.get("bottom_shell_thickness"))

    outer = side * outer_w
    inner = side * inner_w * (walls - 1)
    skin = top * top_t + bottom * bottom_t
    shell = outer + inner + skin
    if shell > volume:  # thin parts are solid
        scale = volume / shell if shell else 0
        outer, inner, skin, shell = outer * scale, inner * scale, skin * scale, volume
    infill = (volume - shell) * settings.get("sparse_infill_density") / 100.0

    def seconds(feature_volume, width, speed_key):
        return feature_volume / (width * layer) / (settings.get(speed_key) * SPEED_EFFICIENCY)

    time = (
        seconds(outer, outer_w, "outer_wall_speed")
        + seconds(inner, inner_w, "inner_wall_speed")
        + seconds(skin, settings.line_width("top_surface_line_width"), "top_surface_speed")
        + seconds(infill, settings.line_width("sparse_infill_line_width"), "sparse_infill_speed")
    )
    return shell + infill, time


def _difference(positives, negatives):
    """Volume and area vectors of the positive parts minus the negative ones,
    or None when the meshes aren't closed enough for a boolean."""
    import manifold3d

    def solid(shape, matrix):
        verts, tris = shape.mesh
        placed = (verts @ matrix[:3].astype(np.float32) + matrix[3].astype(np.float32))
        if np.linalg.det(matrix[:3]) < 0:
            tris = tris[:, ::-1]
        mesh = manifold3d.Mesh(vert_properties=np.ascontiguousarray(placed), tri_verts=np.ascontiguousarray(tris))
        mesh.merge()
        result = manifold3d.Manifold(mesh)
        return result if result.status() == manifold3d.Error.NoError else None

    pos = [solid(s, m) for s, m in positives]
    neg = [solid(s, m) for s, m in negatives]
    if not all(pos) or not all(neg):
        return None
    result = manifold3d.Manifold.batch_boolean(pos, manifold3d.OpType.Add) - \
        manifold3d.Manifold.batch_boolean(neg, manifold3d.OpType.Add)
    mesh = result.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
    return Shape(verts, np.asarray(mesh.tri_verts, dtype=np.int64))


def _uses_supports(values):
    return bool(_number(values.get("enable_support"), 0))


def _extruder(values):
    """The filament slot an object or part asks for; 0 when it doesn't say."""
    return int(_number(values.get("extruder"), 0))


def estimate_3mf(archive):
    project = _read_settings(archive)
    base = Settings(project)
    object_meta, plates = _read_model_settings(archive)
    types, colours, densities = filament_settings(project)

    reader = _ModelReader(archive)
    reader.read(threemf.ROOT_MODEL)
    root = archive.read(threemf.ROOT_MODEL)
    items = [_reference(a, "/" + threemf.ROOT_MODEL) for a in re.findall(rb"<item\b([^>]*?)/?>", root)]
    del root

    # Full meshes are only kept for the parts of objects that have pieces cut out
    cut_objects = {
        object_id for object_id, meta in object_meta.items()
        if any(p["subtype"] == NEGATIVE_PART for p in meta["parts"].values())
    }
    keep = {
        (child_path, child_id)
        for (path, object_id), entry in reader.objects.items()
        if object_id in cut_objects and isinstance(entry, list)
        for child_path, child_id, _ in entry
    }
    for name in archive.namelist():
        if name.lower().endswith(".model") and name != threemf.ROOT_MODEL:
            reader.read(name, keep)
    objects = reader.objects

    instances = {}
    for path, object_id, matrix in items:
        instances.setdefault(object_id, []).append((path, matrix))

    if not plates:
        plates = [{"index": 1, "instances": [(oid, i) for oid, placed in instances.items() for i in range(len(placed))]}]

    notes = set()
    results = []
    for plate in plates:
        grams_by_slot = {}
        seconds = 0.0
        z_top = 0.0
        layer_height = base.get("layer_height")
        for object_id, instance_id in plate["instances"]:
            placed = instances.get(object_id, [])
            if instance_id >= len(placed):
                continue
            path, item_matrix = placed[instance_id]
            meta = object_meta.get(object_id, {"settings": {}, "parts": {}})
            object_settings = base.overridden(meta["settings"])
            if _uses_supports(object_settings.values):
                notes.add(Note.SUPPORTS)
            object_slot = _extruder(meta["settings"]) or 1

            parts = _parts(objects, path, object_id, item_matrix)
            positives, negatives = [], []
            for part_id, shape, matrix in parts:
                part_meta = meta["parts"].get(part_id, {"subtype": NORMAL_PART, "settings": {}})
                sign = PRINTED.get(part_meta["subtype"], 0)
                if sign > 0:
                    positives.append((part_id, shape, matrix, part_meta))
                elif sign < 0:
                    negatives.append((shape, matrix))

            if negatives:
                combined = None
                if all(s.mesh is not None for _, s, _, _ in positives) and all(s.mesh is not None for s, _ in negatives):
                    combined = _difference([(s, m) for _, s, m, _ in positives], negatives)
                if combined is None:
                    notes.add(Note.CUTOUTS)
                else:
                    # One solid now; it takes the first part's slot and settings
                    first = positives[0][3] if positives else {"settings": {}}
                    positives = [(None, combined, IDENTITY, first)]

            for _, shape, matrix, part_meta in positives:
                volume, area_vectors, (z_min, z_max) = shape.transformed(matrix)
                settings = object_settings.overridden(part_meta["settings"])
                extruded, part_seconds = _usage(volume, area_vectors, settings)
                slot = _extruder(part_meta["settings"]) or object_slot
                # The project's own filament density when it has one, else the material's
                slot_density = nth(densities, slot - 1) or density(nth(types, slot - 1))
                grams_by_slot[slot] = grams_by_slot.get(slot, 0.0) + extruded * slot_density / 1000.0
                seconds += part_seconds
                z_top = max(z_top, z_max)
                layer_height = settings.get("layer_height")

        if not grams_by_slot:
            continue
        if len(grams_by_slot) > 1:
            notes.add(Note.PURGE)
        seconds += math.ceil(z_top / layer_height) * SECONDS_PER_LAYER if layer_height else 0
        results.append({
            "index": plate["index"],
            "print_time_seconds": int(round(seconds)),
            "filaments": [
                {
                    "slot": slot,
                    "type": nth(types, slot - 1),
                    "color": nth(colours, slot - 1),
                    "grams": round(grams, 2),
                }
                for slot, grams in sorted(grams_by_slot.items())
            ],
        })

    if _uses_supports(project):
        notes.add(Note.SUPPORTS)
    if reader.painted:
        notes.add(Note.PAINTED)
    if not results:
        raise GeometryError("This 3MF doesn't have any printable objects on its plates.")
    return results, sorted(notes)


def _parts(objects, path, object_id, matrix):
    """(part_id, Shape, matrix) for every mesh under an object, placed on the plate."""
    entry = objects.get((path, object_id))
    if entry is None:
        return []
    if isinstance(entry, Shape):
        return [(None, entry, matrix)]
    parts = []
    for child_path, child_id, child_matrix in entry:
        placed = np.vstack([child_matrix[:3] @ matrix[:3], child_matrix[3] @ matrix[:3] + matrix[3]])
        child = objects.get((child_path, child_id))
        if isinstance(child, Shape):
            parts.append((child_id, child, placed))
        else:
            parts.extend((child_id, shape, m) for _, shape, m in _parts(objects, child_path, child_id, placed))
    return parts


def estimate_stl(data):
    verts, tris = read_stl(data)
    shape = Shape(verts, tris)
    settings = Settings({})
    volume, area_vectors, (_, z_max) = shape.transformed(IDENTITY)
    extruded, seconds = _usage(volume, area_vectors, settings)
    z_min = float(verts[:, 2].min()) if len(verts) else 0.0
    seconds += math.ceil((z_max - z_min) / settings.get("layer_height")) * SECONDS_PER_LAYER
    plate = {
        "index": 1,
        "print_time_seconds": int(round(seconds)),
        "filaments": [{"slot": 1, "type": None, "color": None, "grams": round(extruded * density() / 1000.0, 2)}],
    }
    return [plate], [Note.STL_DEFAULTS]


def estimate_from_shape(upload, filename):
    """Plates and notes for an unsliced 3MF or an STL."""
    upload.seek(0)
    if zipfile.is_zipfile(upload):
        upload.seek(0)
        with zipfile.ZipFile(upload) as archive:
            if threemf.ROOT_MODEL not in archive.namelist():
                raise GeometryError("This 3MF has no 3D model in it.")
            return estimate_3mf(archive)
    upload.seek(0)
    return estimate_stl(upload.read())
