"""Flask application factory.

Assigned members: 1 and 5
GitHub issues: #1–#4, #14–#17

Member 1 defines app creation, shared template and static paths, and feature registration. Member 5 wires environment configuration, database access, auth, and session services.

Agree on factory inputs and initialization order before overlap. Keep feature logic in its own module and supply secrets through the environment.

Implementation status: Foundation, Supabase configuration, auth, sessions, protected workspace routes, profiles, notifications, and production checks ready.
"""

import os
from pathlib import Path

from dotenv import dotenv_values
from flask import Flask, g, redirect, url_for

from app import (
    activities,
    activity_insights,
    analytics,
    auth,
    db,
    notifications,
    plant_collection,
    profiles,
    sessions,
    workspace,
)


PROJECT_ROOT = Path(__file__).resolve().parent.parent


class ProductionConfigurationError(RuntimeError):
    """Raised when a production setting is missing or unsafe."""


def _check_production_settings(config):
    """Stop a production deployment that could not work or would be insecure."""
    if config.get("APP_ENV") != "production":
        return
    # Secure cookies and email links are derived from this address.
    if not str(config.get("APP_ORIGIN") or "").startswith("https://"):
        raise ProductionConfigurationError(
            "Set APP_ORIGIN to the public https:// address in production."
        )
    for name in ("SUPABASE_URL", "SUPABASE_KEY"):
        if not config.get(name):
            raise ProductionConfigurationError(f"Set {name} in production.")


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

    # A Vercel deployment that forgets APP_ENV must not fall back to
    # development, which would allow in-memory sessions and insecure cookies.
    default_env = "production" if os.environ.get("VERCEL") else "development"
    app.config.from_mapping(
        APP_ENV=setting("APP_ENV", default_env),
        APP_ORIGIN=setting("APP_ORIGIN", "http://127.0.0.1:5000"),
        SECRET_KEY=setting("FLASK_SECRET_KEY"),
        SUPABASE_URL=setting("SUPABASE_URL"),
        SUPABASE_KEY=setting("SUPABASE_KEY"),
        SESSION_DATABASE_URL=setting("SESSION_DATABASE_URL"),
        # Leaves room for form overhead around the largest profile photo.
        MAX_CONTENT_LENGTH=db.AVATAR_MAX_BYTES + 1024 * 1024,
    )
    if test_config is not None:
        app.config.from_mapping(test_config)

    _check_production_settings(app.config)
    db.init_app(app)
    sessions.init_app(app)

    @app.get("/")
    def index():
        """Send visitors to their Overview, or to sign-in."""
        return redirect(url_for("workspace.overview" if g.user else "auth.login"))

    # Reports only that Flask is running. It does not check the database.
    @app.get("/health")
    def health():
        return {"status": "ok"}

    app.register_blueprint(auth.bp)
    app.register_blueprint(activities.bp)
    app.register_blueprint(analytics.bp)
    app.register_blueprint(activity_insights.bp)
    app.register_blueprint(profiles.bp)
    app.register_blueprint(notifications.bp)
    app.register_blueprint(plant_collection.bp)
    app.register_blueprint(workspace.bp)
    return app
