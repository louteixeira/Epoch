from django.contrib.auth.models import User
from rest_framework.test import APITestCase


class SiteSettingsApiTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user("lou", password="x", is_staff=True)
        self.member = User.objects.create_user("sam", password="x")

    def test_currency_defaults_to_euros(self):
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get("/api/settings/").json(), {"currency": "EUR"})

    def test_admin_changes_the_currency_for_everyone(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch("/api/settings/", {"currency": "USD"}, format="json").json(), {"currency": "USD"})
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get("/api/settings/").json(), {"currency": "USD"})

    def test_only_admins_change_settings(self):
        self.client.force_authenticate(self.member)
        response = self.client.patch("/api/settings/", {"currency": "USD"}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_currency_must_be_a_code(self):
        self.client.force_authenticate(self.admin)
        response = self.client.patch("/api/settings/", {"currency": "euros"}, format="json")
        self.assertEqual(response.status_code, 400)
