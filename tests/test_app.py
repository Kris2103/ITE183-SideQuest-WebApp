import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from flask import Flask

from app import ProductionConfigurationError, create_app


class FlaskSmokeTests(unittest.TestCase):
    def setUp(self):
        # Start each test with an isolated Flask app.
        self.enterContext(patch.dict(os.environ, {}, clear=True))
        self.app = create_app({"TESTING": True, "APP_ENV": "testing"})
        self.client = self.app.test_client()

    def test_factory_initializes_flask_and_project_paths(self):
        root = Path(__file__).resolve().parent.parent
        self.assertIsInstance(self.app, Flask)
        self.assertEqual(
            self.app.jinja_loader.searchpath, [str(root / "app" / "templates")]
        )
        self.assertEqual(Path(self.app.static_folder), root / "public" / "static")

    def test_factory_applies_testing_configuration(self):
        self.assertTrue(self.app.testing)
        self.assertEqual(self.app.config["APP_ENV"], "testing")
        self.assertIsNone(self.app.config["SECRET_KEY"])

    def test_development_prefers_process_settings_over_project_dotenv(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".env").write_text(
                "APP_ENV=development\nAPP_ORIGIN=http://localhost:5000\n",
                encoding="utf-8",
            )
            with patch("app.PROJECT_ROOT", root), patch.dict(
                os.environ, {"APP_ORIGIN": "http://localhost:5001"}
            ):
                application = create_app()

        self.assertEqual(application.config["APP_ENV"], "development")
        self.assertEqual(application.config["APP_ORIGIN"], "http://localhost:5001")

    def test_root_sends_visitors_to_sign_in(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.location, "/login")

    def test_health_returns_success_json(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.is_json)
        self.assertEqual(response.get_json(), {"status": "ok"})


class ProductionConfigurationTests(unittest.TestCase):
    SETTINGS = {
        "APP_ENV": "production",
        "APP_ORIGIN": "https://sidequest.example",
        "FLASK_SECRET_KEY": "test-secret",
        "SUPABASE_URL": "https://project.supabase.co",
        "SUPABASE_KEY": "sb_publishable_test",
        "SESSION_DATABASE_URL": "postgresql://db",
    }

    def create(self, **changes):
        """Build the app from process settings only, as Vercel does."""
        settings = {**self.SETTINGS, **changes}
        environment = {key: value for key, value in settings.items() if value is not None}
        with TemporaryDirectory() as directory, patch(
            "app.PROJECT_ROOT", Path(directory)
        ), patch.dict(os.environ, environment, clear=True):
            return create_app()

    def test_complete_settings_start_with_secure_cookies(self):
        app = self.create()
        self.assertTrue(app.config["SESSION_COOKIE_SECURE"])
        self.assertFalse(app.debug)

    def test_missing_or_insecure_settings_stop_startup(self):
        for name, value in (
            ("APP_ORIGIN", None),
            ("APP_ORIGIN", "http://sidequest.example"),
            ("SUPABASE_URL", None),
            ("SUPABASE_KEY", None),
        ):
            with self.subTest(name=name, value=value), self.assertRaisesRegex(
                ProductionConfigurationError, name
            ):
                self.create(**{name: value})

    def test_vercel_without_app_env_is_treated_as_production(self):
        app = self.create(APP_ENV=None, VERCEL="1")
        self.assertEqual(app.config["APP_ENV"], "production")
        with self.assertRaises(ProductionConfigurationError):
            self.create(APP_ENV=None, VERCEL="1", APP_ORIGIN=None)


class RepositorySecretTests(unittest.TestCase):
    def test_tracked_files_contain_no_database_password_or_secret_key(self):
        root = Path(__file__).resolve().parent.parent
        listing = subprocess.run(
            ["git", "ls-files", "-z"], cwd=root, capture_output=True
        )
        if listing.returncode:
            self.skipTest("Not a Git checkout.")
        secret = re.compile(
            rb"sb_secret_[A-Za-z0-9_-]{16,}"
            rb"|postgres(?:ql)?://[^\s:/@]+:[^\s@]+@[^\s/]*supabase\.com"
        )
        for name in listing.stdout.decode().split("\0"):
            path = root / name
            if name and path.is_file():
                # Report the file only, so a failure never prints the secret.
                self.assertFalse(secret.search(path.read_bytes()), f"Secret in {name}")
