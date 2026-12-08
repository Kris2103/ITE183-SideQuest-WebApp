"""Flask application factory.

Assigned members: 1 and 5
GitHub issues: #1–#4, #14–#17

Member 1 defines app creation, shared template and static paths, and feature registration. Member 5 wires environment configuration, database access, auth, and session services.

Agree on factory inputs and initialization order before overlap. Keep feature logic in its own module and supply secrets through the environment.

Implementation status: Foundation and Supabase configuration ready. Feature registration, auth, and sessions are pending.
"""

import os
from pathlib import Path

from dotenv import dotenv_values
from flask import Flask, render_template

from app import db


PROJECT_ROOT = Path(__file__).resolve().parent.parent


def create_app(test_config=None):
    """Create the SideQuest application with optional isolated test settings."""
    app = Flask(
        __name__,
        template_folder="templates",
        static_folder=PROJECT_ROOT / "public" / "static",
    )

    settings = {}
    # Keep isolated tests from reading the developer's local settings.
    if test_config is None:
        settings = dotenv_values(PROJECT_ROOT / ".env", interpolate=False)

    def setting(name, default=None):
        """Read a setting: process environment, then .env, then the default."""
        return os.environ.get(name) or settings.get(name) or default

    app.config.from_mapping(
        APP_ENV=setting("APP_ENV", "development"),
        APP_ORIGIN=setting("APP_ORIGIN", "http://127.0.0.1:5000"),
        SECRET_KEY=setting("FLASK_SECRET_KEY"),
        SUPABASE_URL=setting("SUPABASE_URL"),
        SUPABASE_KEY=setting("SUPABASE_KEY"),
        SESSION_DATABASE_URL=setting("SESSION_DATABASE_URL"),
    )
    if test_config is not None:
        app.config.from_mapping(test_config)

    db.init_app(app)

    # These routes let tests check that Flask is running.
    @app.get("/")
    def index():
        return "SideQuest is running."

    @app.get("/health")
    def health():
        return {"status": "ok"}

    # Member 5 adds form submission and session handling here.
    @app.get("/login")
    def login():
        return render_template("auth/login.html")

    @app.get("/register")
    def register():
        return render_template("auth/register.html")

    # Member 5 registers workspace routes after adding session checks.
    return app
