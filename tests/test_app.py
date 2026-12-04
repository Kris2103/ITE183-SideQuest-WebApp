import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from flask import Flask

from app import create_app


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

    def test_root_confirms_application_is_running(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_data(as_text=True), "SideQuest is running.")

    def test_health_returns_success_json(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.is_json)
        self.assertEqual(response.get_json(), {"status": "ok"})
