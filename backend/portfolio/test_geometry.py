import io
import json
import shutil
import struct
import tempfile
import zipfile

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from .geometry import SECONDS_PER_LAYER, estimate_from_shape
from .models import Printer, Spool

IDENTITY = "1 0 0 0 1 0 0 0 1 0 0 0"

# Unit cube with outward-facing triangles
CUBE_VERTS = [(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)]
CUBE_TRIS = [
    (0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (0, 1, 5), (0, 5, 4),
    (3, 7, 6), (3, 6, 2), (0, 4, 7), (0, 7, 3), (1, 2, 6), (1, 6, 5),
]


def box(w, d, h, x=0, y=0, z=0):
    return [(x + vx * w, y + vy * d, z + vz * h) for vx, vy, vz in CUBE_VERTS], CUBE_TRIS


def expected_grams(w, d, h, walls=2, infill=15, top=5, bottom=3, layer=0.2, line=0.42, density=1.24):
    """The estimate's model worked out by hand for an upright box."""
    side, flat, volume = 2 * (w + d) * h, w * d, w * d * h
    shell = min(volume, side * line * walls + flat * top * layer + flat * bottom * layer)
    return round((shell + (volume - shell) * infill / 100) * density / 1000, 2)


def mesh_xml(verts, tris, triangle_extra=""):
    return (
        "<mesh><vertices>\n"
        + "".join(f'     <vertex x="{x}" y="{y}" z="{z}"/>\n' for x, y, z in verts)
        + "</vertices><triangles>\n"
        + "".join(f'     <triangle v1="{a}" v2="{b}" v3="{c}"{triangle_extra}/>\n' for a, b, c in tris)
        + "</triangles></mesh>"
    )


MODEL_HEAD = (
    '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" '
    'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" '
    'xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">'
)


def make_project(objects, items, plates=None, settings=None, triangle_extra="", object_extra=""):
    """A Bambu/Orca style 3MF. objects: {root_id: {"parts": [(part_id, mesh, subtype, extras)],
    "settings": {...}}}; items: [(root_id, transform)]; plates: [[(root_id, instance)]].
    object_extra: attributes after an object's and part's id, as OrcaSlicer 2.5 writes them."""
    meshes = []
    roots = []
    config = ['<?xml version="1.0" encoding="UTF-8"?>\n<config>']
    for root_id, obj in objects.items():
        components = []
        config.append(f'  <object id="{root_id}"{object_extra}>')
        config += [f'    <metadata key="{k}" value="{v}"/>' for k, v in obj.get("settings", {}).items()]
        for part_id, (verts, tris), subtype, extras in obj["parts"]:
            meshes.append(f'<object id="{part_id}" type="model">{mesh_xml(verts, tris, triangle_extra)}</object>')
            components.append(
                f'<component p:path="/3D/Objects/object_1.model" objectid="{part_id}" transform="{IDENTITY}"/>'
            )
            config.append(f'    <part id="{part_id}" subtype="{subtype}"{object_extra}>')
            config += [f'      <metadata key="{k}" value="{v}"/>' for k, v in extras.items()]
            config.append("    </part>")
        config.append("  </object>")
        roots.append(f'<object id="{root_id}" type="model"><components>{"".join(components)}</components></object>')
    for index, instances in enumerate(plates or [], start=1):
        config.append(f'  <plate>\n    <metadata key="plater_id" value="{index}"/>')
        for root_id, instance in instances:
            config.append(
                f'    <model_instance>\n      <metadata key="object_id" value="{root_id}"/>\n'
                f'      <metadata key="instance_id" value="{instance}"/>\n    </model_instance>'
            )
        config.append("  </plate>")
    config.append("</config>")

    build = "".join(f'<item objectid="{root_id}" transform="{t}" printable="1"/>' for root_id, t in items)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("3D/3dmodel.model", f"{MODEL_HEAD}<resources>{''.join(roots)}</resources><build>{build}</build></model>")
        archive.writestr("3D/Objects/object_1.model", f"{MODEL_HEAD}<resources>{''.join(meshes)}</resources></model>")
        archive.writestr("Metadata/model_settings.config", "\n".join(config))
        archive.writestr("Metadata/project_settings.config", json.dumps(settings or {}))
    return buffer.getvalue()


def single_box_project(w, d, h, transform=IDENTITY, settings=None, object_settings=None):
    objects = {2: {"parts": [(1, box(w, d, h), "normal_part", {})], "settings": object_settings or {}}}
    return make_project(objects, [(2, transform)], plates=[[(2, 0)]], settings=settings)


def binary_stl(verts, tris):
    data = bytearray(b"\0" * 80 + struct.pack("<I", len(tris)))
    for tri in tris:
        data += struct.pack("<3f", 0, 0, 0)
        for i in tri:
            data += struct.pack("<3f", *verts[i])
        data += b"\0\0"
    return bytes(data)


def estimate(content, name="model.3mf"):
    return estimate_from_shape(io.BytesIO(content), name)


def grams(plate):
    return round(sum(f["grams"] for f in plate["filaments"]), 2)


class ShapeEstimateTests(SimpleTestCase):
    def test_binary_stl_uses_default_settings(self):
        plates, notes = estimate(binary_stl(*box(20, 20, 20)), "cube.stl")
        self.assertEqual(grams(plates[0]), expected_grams(20, 20, 20))
        self.assertEqual(notes, ["stl_defaults"])
        self.assertGreater(plates[0]["print_time_seconds"], 100 * SECONDS_PER_LAYER)

    def test_ascii_stl(self):
        verts, tris = box(20, 20, 20)
        text = "solid cube\n" + "".join(
            "facet normal 0 0 0\nouter loop\n" + "".join(f"vertex {x} {y} {z}\n" for x, y, z in (verts[i] for i in t))
            + "endloop\nendfacet\n" for t in tris
        ) + "endsolid cube\n"
        plates, _ = estimate(text.encode(), "cube.stl")
        self.assertEqual(grams(plates[0]), expected_grams(20, 20, 20))

    def test_project_settings_are_used(self):
        settings = {"wall_loops": "3", "sparse_infill_density": "40%", "layer_height": "0.16",
                    "top_shell_layers": "6", "bottom_shell_layers": "4", "filament_type": ["PETG"],
                    "filament_density": ["1.27"], "filament_colour": ["#FF0000"]}
        plates, _ = estimate(single_box_project(30, 20, 15, settings=settings))
        self.assertEqual(grams(plates[0]), expected_grams(
            30, 20, 15, walls=3, infill=40, top=6, bottom=4, layer=0.16, density=1.27))
        self.assertEqual(plates[0]["filaments"][0]["type"], "PETG")
        self.assertEqual(plates[0]["filaments"][0]["color"], "#FF0000")

    def test_object_overrides_win(self):
        plates, _ = estimate(single_box_project(10, 10, 10, object_settings={"sparse_infill_density": "100%"}))
        self.assertEqual(grams(plates[0]), round(1000 * 1.24 / 1000, 2))

    def test_placement_rotates_and_scales(self):
        # Lying 40x20x10 box stood on its side: 40 wide, 10 deep, 20 tall
        stood = "1 0 0 0 0 1 0 -1 0 0 0 0"
        plates, _ = estimate(single_box_project(40, 20, 10, transform=stood))
        self.assertEqual(grams(plates[0]), expected_grams(40, 10, 20))

        doubled = "2 0 0 0 2 0 0 0 2 0 0 0"
        plates, _ = estimate(single_box_project(10, 10, 10, transform=doubled))
        self.assertEqual(grams(plates[0]), expected_grams(20, 20, 20))

    def test_mirrored_placement(self):
        mirrored = "-1 0 0 0 1 0 0 0 1 50 0 0"
        plates, _ = estimate(single_box_project(30, 20, 10, transform=mirrored))
        self.assertEqual(grams(plates[0]), expected_grams(30, 20, 10))

    def test_negative_part_cuts_only_where_it_overlaps(self):
        # A 20mm cube with a cutter overlapping half of it and sticking out the side
        objects = {2: {
            "parts": [
                (1, box(20, 20, 20), "normal_part", {}),
                (3, box(20, 30, 30, x=10, y=-5, z=-5), "negative_part", {}),
            ],
            "settings": {"sparse_infill_density": "100%"},
        }}
        plates, notes = estimate(make_project(objects, [(2, IDENTITY)], plates=[[(2, 0)]]))
        self.assertAlmostEqual(grams(plates[0]), 10 * 20 * 20 * 1.24 / 1000, places=2)
        self.assertNotIn("cutouts", notes)

    def test_modifiers_are_not_printed(self):
        objects = {2: {"parts": [
            (1, box(20, 20, 20), "normal_part", {}),
            (3, box(5, 5, 5), "modifier_part", {}),
        ]}}
        plates, _ = estimate(make_project(objects, [(2, IDENTITY)], plates=[[(2, 0)]]))
        self.assertEqual(grams(plates[0]), expected_grams(20, 20, 20))

    def test_plates_and_instances(self):
        objects = {2: {"parts": [(1, box(10, 10, 10), "normal_part", {})]}}
        items = [(2, IDENTITY), (2, "1 0 0 0 1 0 0 0 1 0 0 0"), (2, "1 0 0 0 1 0 0 0 1 300 0 0")]
        plates, _ = estimate(make_project(objects, items, plates=[[(2, 0), (2, 1)], [(2, 2)]]))
        self.assertEqual([p["index"] for p in plates], [1, 2])
        self.assertAlmostEqual(grams(plates[0]), 2 * grams(plates[1]), places=1)

    def test_parts_on_other_extruders_get_their_slot(self):
        objects = {
            2: {"parts": [(1, box(10, 10, 10), "normal_part", {})], "settings": {"extruder": "1"}},
            4: {"parts": [(3, box(10, 10, 10), "normal_part", {"extruder": "2"})]},
        }
        settings = {"filament_type": ["PLA", "PETG"], "filament_colour": ["#FFFFFF", "#000000"]}
        plates, notes = estimate(make_project(objects, [(2, IDENTITY), (4, IDENTITY)],
                                              plates=[[(2, 0), (4, 0)]], settings=settings))
        self.assertEqual([(f["slot"], f["type"]) for f in plates[0]["filaments"]], [(1, "PLA"), (2, "PETG")])
        self.assertIn("purge", notes)

    def test_orca_2_5_object_attributes_keep_their_slots(self):
        # OrcaSlicer 2.5 writes <object id="2" auto_drop="1">; its extruder was lost
        objects = {
            2: {"parts": [(1, box(10, 10, 10), "normal_part", {})], "settings": {"extruder": "1"}},
            4: {"parts": [(3, box(10, 10, 10), "normal_part", {})], "settings": {"extruder": "2"}},
        }
        plates, _ = estimate(make_project(objects, [(2, IDENTITY), (4, IDENTITY)], plates=[[(2, 0), (4, 0)]],
                                          object_extra=' auto_drop="1"'))
        self.assertEqual([f["slot"] for f in plates[0]["filaments"]], [1, 2])

    def test_painted_triangles_still_parse(self):
        objects = {2: {"parts": [(1, box(20, 20, 20), "normal_part", {})]}}
        content = make_project(objects, [(2, IDENTITY)], plates=[[(2, 0)]], triangle_extra=' paint_color="4"')
        plates, notes = estimate(content)
        self.assertEqual(grams(plates[0]), expected_grams(20, 20, 20))
        self.assertIn("painted", notes)

    def test_supports_are_flagged(self):
        _, notes = estimate(single_box_project(10, 10, 10, settings={"enable_support": "1"}))
        self.assertIn("supports", notes)


class ShapeEstimateApiTests(APITestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        settings = override_settings(MEDIA_ROOT=media)
        settings.enable()
        self.addCleanup(settings.disable)
        self.client.force_authenticate(User.objects.create_user("owner"))

    def test_unsliced_3mf_gets_a_shape_estimate(self):
        white = Spool.objects.create(material="PLA", color_hex="#FFFFFF", color_name="White", price=20)
        printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi")
        content = single_box_project(20, 20, 20, settings={
            "filament_type": ["PLA"], "filament_colour": ["#FFFFFF"], "enable_support": "1"})

        response = self.client.post("/api/estimates/", {
            "file": SimpleUploadedFile("makerworld.3mf", content), "printer": printer.id,
        }, format="multipart")

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["source"], "GEOMETRY")
        self.assertEqual(response.data["notes"], ["supports"])
        self.assertEqual(response.data["assignments"], {"1": white.id})
        self.assertEqual(response.data["total"]["grams"], round(expected_grams(20, 20, 20), 1))

    def test_stl_falls_back_to_mounted_spool(self):
        spool = Spool.objects.create(material="PETG", color_hex="#000000", color_name="Black")
        printer = Printer.objects.create(name="Hi", brand="Creality", model="Hi", mounted_spool=spool)

        response = self.client.post("/api/estimates/", {
            "file": SimpleUploadedFile("cube.stl", binary_stl(*box(20, 20, 20))), "printer": printer.id,
        }, format="multipart")

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["source"], "GEOMETRY")
        self.assertEqual(response.data["assignments"], {"1": spool.id})
