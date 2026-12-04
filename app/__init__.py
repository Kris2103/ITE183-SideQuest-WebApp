"""Flask application factory.

Assigned members: 1 and 5
GitHub issues: #1–#4, #14–#17

Member 1 defines app creation, shared template and static paths, and feature registration. Member 5 wires environment configuration, database access, auth, and session services.

Agree on factory inputs and initialization order before overlap. Keep feature logic in its own module and supply secrets through the environment.

Implementation status: Foundation ready. Feature registration and Member 5 integrations are pending.
"""

import os
from pathlib import Path

from dotenv import dotenv_values
from flask import Flask


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def create_app(test_config=None):
    """Create the SideQuest application with optional isolated test settings."""
    app = Flask(
        __name__,
        template_folder="templates",
        static_folder=PROJECT_ROOT / "public" / "static",
    )

    settings = {}
    if test_config is None:
        settings = dotenv_values(PROJECT_ROOT / ".env", interpolate=False)

    app.config.from_mapping(
        APP_ENV=os.environ.get("APP_ENV") or settings.get("APP_ENV") or "development",
        APP_ORIGIN=(
            os.environ.get("APP_ORIGIN")
            or settings.get("APP_ORIGIN")
            or "http://127.0.0.1:5000"
        ),
        SECRET_KEY=os.environ.get("FLASK_SECRET_KEY", settings.get("FLASK_SECRET_KEY")) or None,
    )
    if test_config is not None:
        app.config.from_mapping(test_config)

    @app.get("/")
    def index():
        return "SideQuest is running."

    @app.get("/health")
    def health():
        return {"status": "ok"}

    return app
