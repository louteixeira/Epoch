from django.contrib.auth.models import User
from rest_framework.test import APITestCase


class AuthRequiredTests(APITestCase):
    def test_data_endpoints_require_login(self):
        for url in ("/api/printers/", "/api/spools/", "/api/print-jobs/"):
            self.assertEqual(self.client.get(url).status_code, 401, url)

    def test_logged_in_user_can_read_data(self):
        user = User.objects.create_user("owner", password="a-long-Passphrase-42")
        self.client.force_authenticate(user)
        self.assertEqual(self.client.get("/api/printers/").status_code, 200)


class RegistrationTests(APITestCase):
    url = "/api/auth/register/"
    status_url = "/api/auth/registration-status/"

    def test_first_user_can_register(self):
        self.assertEqual(self.client.get(self.status_url).json(), {"first_run": True})
        response = self.client.post(self.url, {"username": "owner", "password": "a-long-Passphrase-42"})
        self.assertEqual(response.status_code, 201)

    def test_registration_closed_once_a_user_exists(self):
        User.objects.create_user("owner", password="a-long-Passphrase-42")
        self.assertEqual(self.client.get(self.status_url).json(), {"first_run": False})
        response = self.client.post(self.url, {"username": "intruder", "password": "a-long-Passphrase-42"})
        self.assertEqual(response.status_code, 403)
        self.assertFalse(User.objects.filter(username="intruder").exists())

    def test_stale_token_does_not_block_registration(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer not-a-real-token")
        response = self.client.post(self.url, {"username": "owner", "password": "a-long-Passphrase-42"})
        self.assertEqual(response.status_code, 201)

    def test_weak_passwords_rejected(self):
        for password in ("123", "password", "12345678901", "owner123"):
            response = self.client.post(self.url, {"username": "owner", "password": password})
            self.assertEqual(response.status_code, 400, password)
            self.assertIn("password", response.json())
        self.assertFalse(User.objects.exists())

    def test_first_user_becomes_admin(self):
        self.client.post(self.url, {"username": "owner", "password": "a-long-Passphrase-42"})
        self.assertTrue(User.objects.get(username="owner").is_staff)


class UserManagementTests(APITestCase):
    url = "/api/users/"

    def setUp(self):
        self.admin = User.objects.create_user("owner", password="a-long-Passphrase-42", is_staff=True)
        self.member = User.objects.create_user("member", password="a-long-Passphrase-42")

    def test_admin_can_list_and_add_users(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual([u["username"] for u in self.client.get(self.url).json()], ["owner", "member"])
        response = self.client.post(self.url, {"username": "guest", "password": "a-long-Passphrase-42"})
        self.assertEqual(response.status_code, 201)
        self.assertFalse(User.objects.get(username="guest").is_staff)

    def test_admin_added_users_get_password_checks(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post(self.url, {"username": "guest", "password": "123"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json())

    def test_non_admin_cannot_manage_users(self):
        self.client.force_authenticate(self.member)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        response = self.client.post(self.url, {"username": "guest", "password": "a-long-Passphrase-42"})
        self.assertEqual(response.status_code, 403)

    def test_current_user_reports_admin_flag(self):
        self.client.force_authenticate(self.admin)
        self.assertTrue(self.client.get("/api/auth/user/").json()["is_staff"])


class DiscoveryTests(APITestCase):
    def test_printer_discovery_requires_login(self):
        self.assertEqual(self.client.get("/api/discover-printers/").status_code, 401)
