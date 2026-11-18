from django.contrib.auth.models import User
from rest_framework.test import APITestCase


class ModulesApiTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user("lou", password="x", is_staff=True)
        self.member = User.objects.create_user("sam", password="x")

    def camera(self, response):
        return next(m for m in response.json() if m["id"] == "camera")

    def test_camera_on_by_default(self):
        self.client.force_authenticate(self.member)
        camera = self.camera(self.client.get("/api/modules/"))
        self.assertEqual((camera["name"], camera["enabled"]), ("Live camera", True))

    def test_admin_switches_a_module_off_and_on(self):
        self.client.force_authenticate(self.admin)
        self.assertFalse(self.camera(self.client.patch("/api/modules/", {"id": "camera", "enabled": False}, format="json"))["enabled"])
        self.assertFalse(self.camera(self.client.get("/api/modules/"))["enabled"])
        self.assertTrue(self.camera(self.client.patch("/api/modules/", {"id": "camera", "enabled": True}, format="json"))["enabled"])

    def test_only_admins_switch_modules(self):
        self.client.force_authenticate(self.member)
        response = self.client.patch("/api/modules/", {"id": "camera", "enabled": False}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_unknown_module_refused(self):
        self.client.force_authenticate(self.admin)
        response = self.client.patch("/api/modules/", {"id": "pricing", "enabled": True}, format="json")
        self.assertEqual(response.status_code, 400)
        response = self.client.patch("/api/modules/", {"id": {}, "enabled": True}, format="json")
        self.assertEqual(response.status_code, 400)
