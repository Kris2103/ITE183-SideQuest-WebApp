"""Shared database access.

Assigned members: 5
GitHub issues: #14–#17

Configure the group Supabase client and document the access contract used by persistence modules.

Coordinate schema and identity requirements with Members 3 and 4. Keep elevated credentials server-side and preserve RLS for user operations.

Implementation status: Client configuration, access contract, and session token wiring ready.

Access contract
---------------
* ``get_db()`` returns a Supabase client that acts as the signed-in user. Every
  table and storage call made through it is filtered by row-level security, so
  callers never need to add ``user_id`` filters for safety, and inserts may omit
  ``user_id`` because the column defaults to ``auth.uid()``.
* ``get_anon_client()`` is for Supabase Auth calls that happen before sign-in
  (registration, login). It cannot read any application table.
* ``sessions.py`` (#15) stores the user's access token server-side and calls
  ``set_access_token()`` at the start of each request.
* ``SUPABASE_KEY`` must be the project's publishable (anon) key. Secret and
  service-role keys bypass RLS and are refused.
* Stored values are lowercase slugs. Use the constants below instead of string
  literals so the application matches the database check constraints.
"""

import base64
import binascii
import json

from flask import current_app, g
from supabase import Client, ClientOptions, create_client


# Values allowed by the check constraints in supabase/migrations.
ACTIVITY_CATEGORIES = ("academics", "extracurriculars", "sidequests")
ACTIVITY_STATUSES = ("scheduled", "in_progress", "completed")
ACTIVE_STATUSES = ("scheduled", "in_progress")
ACTIVITY_DIFFICULTIES = ("easy", "medium", "hard")
APPEARANCES = ("light", "dark", "cozy", "system")
AVATAR_PRESETS = ("sprout", "flower", "moon", "star", "leaf", "sun")
AVATAR_COLORS = ("forest", "blush", "lavender", "amber", "peach")

DEFAULT_MONTHLY_TARGET = 20
DEFAULT_TIMEZONE = "Asia/Manila"

# Match the upload limits of the private avatar bucket.
AVATAR_BUCKET = "avatars"
AVATAR_MAX_BYTES = 2 * 1024 * 1024
AVATAR_CONTENT_TYPES = ("image/jpeg", "image/png", "image/webp")


class DatabaseConfigurationError(RuntimeError):
    """Raised when Supabase settings are missing or unsafe."""


class NotAuthenticatedError(RuntimeError):
    """Raised when user data is requested without a signed-in user."""


def init_app(app):
    """Validate Supabase settings when they are present."""
    key = app.config.get("SUPABASE_KEY")
    if key and _is_privileged_key(key):
        raise DatabaseConfigurationError(
            "SUPABASE_KEY must be the publishable (anon) key. "
            "Secret and service-role keys bypass row-level security."
        )
    app.extensions["sidequest_db"] = {"configured": is_configured(app)}


def is_configured(app=None):
    """Return whether both SUPABASE_URL and SUPABASE_KEY are set."""
    config = (app or current_app).config
    return bool(config.get("SUPABASE_URL") and config.get("SUPABASE_KEY"))


def set_access_token(access_token):
    """Record the signed-in user's access token for the current request."""
    g.supabase_access_token = access_token
    g.pop("supabase_user_client", None)


def get_db() -> Client:
    """Return the current request's client, acting as the signed-in user."""
    token = g.get("supabase_access_token")
    if not token:
        raise NotAuthenticatedError("A signed-in user is required for this operation.")
    if "supabase_user_client" not in g:
        g.supabase_user_client = _create(access_token=token)
    return g.supabase_user_client


def get_anon_client() -> Client:
    """Return a client with only the publishable key, for Supabase Auth calls."""
    if "supabase_anon_client" not in g:
        g.supabase_anon_client = _create()
    return g.supabase_anon_client


def _create(access_token=None) -> Client:
    if not is_configured():
        raise DatabaseConfigurationError(
            "Set SUPABASE_URL and SUPABASE_KEY in .env or the environment."
        )
    # Keep each database client from storing or refreshing an auth session.
    options = ClientOptions(auto_refresh_token=False, persist_session=False)
    if access_token:
        options.headers["Authorization"] = f"Bearer {access_token}"
    return create_client(
        current_app.config["SUPABASE_URL"],
        current_app.config["SUPABASE_KEY"],
        options=options,
    )


def _is_privileged_key(key):
    """Detect secret keys and legacy service-role JWTs."""
    if key.startswith("sb_secret_"):
        return True
    parts = key.split(".")
    if len(parts) != 3:
        return False
    try:
        payload = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload))
    except (binascii.Error, ValueError):
        return False
    return isinstance(claims, dict) and claims.get("role") == "service_role"
