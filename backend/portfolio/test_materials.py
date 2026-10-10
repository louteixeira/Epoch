from django.contrib.auth.models import User
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from .materials import MATERIALS, density, mm_to_grams
from .models import Spool


class MaterialTests(SimpleTestCase):
    def test_density_by_material(self):
        self.assertEqual(density("PETG"), 1.27)
        self.assertEqual(density("petg"), 1.27)

    def test_unnamed_material_is_assumed_to_be_the_default(self):
        self.assertEqual(density(None), density("PLA"))

    def test_unknown_material_gets_the_generic_density(self):
        self.assertEqual(density("PLA-CF"), density("OTHER"))

    def test_length_to_weight(self):
        # 1 m of 1.75 mm PLA is about 3 g
        self.assertEqual(mm_to_grams(1000, "PLA"), 3)
        self.assertEqual(mm_to_grams(10000, "ABS"), 25)

    def test_spool_choices_come_from_the_table(self):
        choices = dict(Spool._meta.get_field("material").choices)
        self.assertEqual(choices, {code: label for code, (label, _) in MATERIALS.items()})


class MaterialsApiTests(APITestCase):
    def test_lists_materials_for_the_frontend(self):
        self.client.force_authenticate(User.objects.create_user("owner"))
        response = self.client.get("/api/materials/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0], {"code": "PLA", "label": "PLA", "density": 1.24})
        self.assertEqual([m["code"] for m in response.data], list(MATERIALS))
