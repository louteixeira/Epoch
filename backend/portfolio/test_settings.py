import os
import runpy
import tempfile
import warnings
from datetime import timedelta
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

from rest_framework.test import APITestCase

from epoch_project.secret_key import load_secret_key


def load_settings(**env):
    """The settings module's values under the given environment (None unsets a variable),
    without touching the live settings."""
    with patch.dict(os.environ), warnings.catch_warnings():
        for name, value in env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value
        # runpy warns that the module is already imported; this copy is separate on purpose
        warnings.simplefilter("ignore", RuntimeWarning)
        return runpy.run_module("epoch_project.settings")


class SecretKeyTests(TestCase):
    def test_created_once_then_reused(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = Path(tmp) / "data"
            first = load_secret_key(data_dir)
            self.assertGreaterEqual(len(first), 50)
            self.assertEqual(load_secret_key(data_dir), first)

    def test_env_key_wins_over_the_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = load_settings(SECRET_KEY="from-env", DATA_DIR=tmp)
            self.assertEqual(settings["SECRET_KEY"], "from-env")
            self.assertFalse((Path(tmp) / "secret_key").exists())

    def test_file_used_without_env_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = load_settings(SECRET_KEY="", DATA_DIR=tmp)
            self.assertEqual(settings["SECRET_KEY"], (Path(tmp) / "secret_key").read_text())


class EnvOverrideTests(TestCase):
    def test_paths_and_refresh_lifetime(self):
        with tempfile.TemporaryDirectory() as tmp:
            settings = load_settings(STATIC_ROOT=f"{tmp}/static", FRONTEND_DIST=f"{tmp}/ui", JWT_REFRESH_DAYS="30")
        self.assertEqual(settings["STATIC_ROOT"], Path(tmp) / "static")
        self.assertEqual(settings["FRONTEND_DIST"], Path(tmp) / "ui")
        self.assertEqual(settings["SIMPLE_JWT"]["REFRESH_TOKEN_LIFETIME"], timedelta(days=30))

    def test_defaults(self):
        settings = load_settings(STATIC_ROOT=None, FRONTEND_DIST=None, JWT_REFRESH_DAYS=None)
        self.assertEqual(settings["STATIC_ROOT"], settings["BASE_DIR"] / "staticfiles")
        self.assertEqual(settings["FRONTEND_DIST"], settings["BASE_DIR"].parent / "frontend" / "dist")
        self.assertEqual(settings["SIMPLE_JWT"]["REFRESH_TOKEN_LIFETIME"], timedelta(days=1))


class HealthTests(APITestCase):
    def test_answers_without_login(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"ok": True})
