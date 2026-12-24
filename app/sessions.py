"""Secure session lifecycle.

Assigned members: 5
GitHub issues: #14–#17

Manage session creation, rotation, expiry, and invalidation.

Integrate with auth.py and the factory. Configure secure cookies and keep session secrets server-side.

Implementation status: Server-side sessions, refresh, expiry, CSRF, and route protection ready (#15).

How it works
------------
* The signed Flask cookie holds only a random session id (``sid``) and the CSRF
  token. Supabase access and refresh tokens never reach the browser.
* The tokens live server-side in ``private.auth_sessions`` (Postgres, through
  SESSION_DATABASE_URL), keyed by a SHA-256 hash of the session id. Without
  SESSION_DATABASE_URL, development and tests use an in-memory store.
* Each request loads the session, refreshes the Supabase access token shortly
  before it expires, and hands the token to ``db.set_access_token()`` so
  ``db.get_db()`` acts as the signed-in user.
* Sessions end after SESSION_IDLE_TIMEOUT without activity or
  SESSION_ABSOLUTE_LIFETIME after sign-in, whichever comes first.

Contract for other modules
--------------------------
* Decorate pages that need a signed-in user with ``@login_required``.
* ``g.user`` is a ``CurrentUser`` (``id``, ``email``) or ``None``. Templates get
  the same value as ``current_user``.
* Every POST, PUT, PATCH, and DELETE must send the CSRF token: in forms as
  ``<input type="hidden" name="csrf_token" value="{{ csrf_token() }}">``, and in
  ``fetch`` calls as the ``X-CSRF-Token`` header.
"""

from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from functools import wraps
import hashlib
import hmac
import secrets
import threading
from urllib.parse import urlsplit

from flask import abort, current_app, flash, g, redirect, request, session, url_for

from app import db


SESSION_COOKIE_NAME = "sidequest_session"
DEFAULT_IDLE_TIMEOUT = timedelta(days=3)
DEFAULT_ABSOLUTE_LIFETIME = timedelta(days=14)
# Refresh the Supabase access token when it has less than this left.
REFRESH_MARGIN = timedelta(seconds=60)
# Record activity at most this often, to avoid a database write per request.
TOUCH_INTERVAL = timedelta(minutes=5)
UNSAFE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
EXPIRED_MESSAGE = "Your session has expired. Please sign in again."


class SessionConfigurationError(RuntimeError):
    """Raised when production session settings are missing."""


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str


@dataclass(frozen=True)
class AuthSession:
    user_id: str
    email: str
    access_token: str
    refresh_token: str
    access_expires_at: datetime
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime


def utcnow():
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Stores
# ---------------------------------------------------------------------------


class MemorySessionStore:
    """Process-local store for development and tests. Lost on restart."""

    def __init__(self):
        self._records = {}
        self._lock = threading.Lock()

    def get(self, id_hash):
        with self._lock:
            return self._records.get(id_hash)

    def save(self, id_hash, record):
        with self._lock:
            self._records[id_hash] = record

    def delete(self, id_hash):
        with self._lock:
            self._records.pop(id_hash, None)

    def purge_expired(self, now, idle_timeout):
        with self._lock:
            for id_hash, record in list(self._records.items()):
                if _is_expired(record, now, idle_timeout):
                    del self._records[id_hash]


class PostgresSessionStore:
    """Durable store in private.auth_sessions, reached through SESSION_DATABASE_URL."""

    _COLUMNS = (
        "user_id, email, access_token, refresh_token, access_expires_at, "
        "created_at, last_seen_at, expires_at"
    )

    def __init__(self, database_url):
        self._database_url = database_url

    def _connection(self):
        # One connection per request, closed in close_request_connection().
        connection = g.get("session_db_connection")
        if connection is None or connection.closed:
            import psycopg

            # prepare_threshold=None keeps statements compatible with poolers.
            connection = psycopg.connect(
                self._database_url, autocommit=True, prepare_threshold=None
            )
            g.session_db_connection = connection
        return connection

    def get(self, id_hash):
        row = (
            self._connection()
            .execute(
                f"select {self._COLUMNS} from private.auth_sessions where id_hash = %s",
                (id_hash,),
            )
            .fetchone()
        )
        if row is None:
            return None
        return AuthSession(str(row[0]), *row[1:])

    def save(self, id_hash, record):
        self._connection().execute(
            f"""
            insert into private.auth_sessions (id_hash, {self._COLUMNS})
            values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            on conflict (id_hash) do update set
                email = excluded.email,
                access_token = excluded.access_token,
                refresh_token = excluded.refresh_token,
                access_expires_at = excluded.access_expires_at,
                last_seen_at = excluded.last_seen_at
            """,
            (
                id_hash,
                record.user_id,
                record.email,
                record.access_token,
                record.refresh_token,
                record.access_expires_at,
                record.created_at,
                record.last_seen_at,
                record.expires_at,
            ),
        )

    def delete(self, id_hash):
        self._connection().execute(
            "delete from private.auth_sessions where id_hash = %s", (id_hash,)
        )

    def purge_expired(self, now, idle_timeout):
        self._connection().execute(
            "delete from private.auth_sessions where expires_at <= %s or last_seen_at <= %s",
            (now, now - idle_timeout),
        )


def close_request_connection(_exception=None):
    connection = g.pop("session_db_connection", None)
    if connection is not None:
        connection.close()


# ---------------------------------------------------------------------------
# Setup
# ---------------------------------------------------------------------------


def init_app(app):
    """Configure cookies, the session store, CSRF checks, and per-request loading."""
    production = app.config.get("APP_ENV") == "production"

    if not app.config.get("SECRET_KEY"):
        if production:
            raise SessionConfigurationError("Set FLASK_SECRET_KEY in production.")
        if not app.testing:
            # Sessions reset on every restart until a key is configured.
            app.config["SECRET_KEY"] = secrets.token_hex(32)
            app.logger.warning("FLASK_SECRET_KEY is not set. Using a temporary key.")

    app.config.setdefault("SESSION_IDLE_TIMEOUT", DEFAULT_IDLE_TIMEOUT)
    app.config.setdefault("SESSION_ABSOLUTE_LIFETIME", DEFAULT_ABSOLUTE_LIFETIME)
    app.config.setdefault("CSRF_ENABLED", True)
    app.config.update(
        SESSION_COOKIE_NAME=SESSION_COOKIE_NAME,
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=str(app.config.get("APP_ORIGIN", "")).startswith("https://"),
        PERMANENT_SESSION_LIFETIME=app.config["SESSION_ABSOLUTE_LIFETIME"],
    )

    store = app.config.get("SESSION_STORE")
    if store is None:
        database_url = app.config.get("SESSION_DATABASE_URL")
        if database_url:
            store = PostgresSessionStore(database_url)
        elif production:
            raise SessionConfigurationError("Set SESSION_DATABASE_URL in production.")
        else:
            store = MemorySessionStore()
    app.extensions["sidequest_sessions"] = store

    app.before_request(protect_from_csrf)
    app.before_request(load_current_user)
    app.after_request(prevent_caching_private_pages)
    app.teardown_appcontext(close_request_connection)
    app.context_processor(
        lambda: {"current_user": g.get("user"), "csrf_token": csrf_token}
    )


def _store():
    return current_app.extensions["sidequest_sessions"]


def _hash(session_id):
    return hashlib.sha256(session_id.encode()).hexdigest()


def _is_expired(record, now, idle_timeout):
    return record.expires_at <= now or record.last_seen_at + idle_timeout <= now


def _token_expiry(auth_session):
    if auth_session.expires_at:
        return datetime.fromtimestamp(auth_session.expires_at, timezone.utc)
    return utcnow() + timedelta(seconds=auth_session.expires_in)


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------


def start_session(auth_session):
    """Sign the user in with a fresh session id, replacing any previous session."""
    end_session()
    session.clear()

    now = utcnow()
    session_id = secrets.token_urlsafe(32)
    record = AuthSession(
        user_id=str(auth_session.user.id),
        email=auth_session.user.email or "",
        access_token=auth_session.access_token,
        refresh_token=auth_session.refresh_token,
        access_expires_at=_token_expiry(auth_session),
        created_at=now,
        last_seen_at=now,
        expires_at=now + current_app.config["SESSION_ABSOLUTE_LIFETIME"],
    )
    store = _store()
    store.purge_expired(now, current_app.config["SESSION_IDLE_TIMEOUT"])
    store.save(_hash(session_id), record)

    session["sid"] = session_id
    session.permanent = True
    _set_current_user(record)
    return record


def end_session():
    """Delete the server-side session and return its access token, if any."""
    session_id = session.pop("sid", None)
    g.user = None
    if not session_id:
        return None
    store = _store()
    record = store.get(_hash(session_id))
    store.delete(_hash(session_id))
    return record.access_token if record else None


def get_auth_client():
    """Return a Supabase client signed in as the current user, for account changes.

    ``db.get_db()`` only adds the access token to data requests. Supabase Auth
    calls such as ``auth.update_user()`` need the full session instead.
    """
    session_id = session.get("sid")
    record = _store().get(_hash(session_id)) if session_id else None
    if record is None:
        raise db.NotAuthenticatedError("A signed-in user is required for this operation.")
    client = db.get_anon_client()
    client.auth.set_session(record.access_token, record.refresh_token)
    return client


def load_current_user():
    """Load g.user from the session cookie, refreshing the access token if needed."""
    g.user = None
    g.session_expired = False
    session_id = session.get("sid")
    if not session_id:
        return

    store = _store()
    id_hash = _hash(session_id)
    record = store.get(id_hash)
    now = utcnow()
    idle_timeout = current_app.config["SESSION_IDLE_TIMEOUT"]

    if record is None or _is_expired(record, now, idle_timeout):
        if record is not None:
            store.delete(id_hash)
        session.pop("sid", None)
        g.session_expired = True
        return

    changed = False
    if record.access_expires_at - now <= REFRESH_MARGIN:
        record = _refresh(record, now)
        if record is None:
            store.delete(id_hash)
            session.pop("sid", None)
            g.session_expired = True
            return
        changed = True

    if now - record.last_seen_at >= TOUCH_INTERVAL:
        record = replace(record, last_seen_at=now)
        changed = True

    if changed:
        store.save(id_hash, record)
    _set_current_user(record)


def _refresh(record, now):
    """Return the record with new tokens, or None when Supabase ended the session."""
    import httpx
    from supabase_auth.errors import AuthApiError, AuthError

    try:
        response = db.get_anon_client().auth.refresh_session(record.refresh_token)
    except AuthApiError as error:
        if error.status and 400 <= error.status < 500:
            current_app.logger.info("Supabase refresh rejected: %s", error.code)
            return None
        return _keep_or_fail(record, now)
    except (AuthError, httpx.HTTPError, OSError) as error:
        current_app.logger.warning("Supabase refresh failed: %s", type(error).__name__)
        return _keep_or_fail(record, now)

    refreshed = response.session
    return replace(
        record,
        access_token=refreshed.access_token,
        refresh_token=refreshed.refresh_token,
        access_expires_at=_token_expiry(refreshed),
    )


def _keep_or_fail(record, now):
    # A temporary outage should not sign the user out while the token still works.
    if record.access_expires_at > now:
        return record
    abort(503)


def _set_current_user(record):
    g.user = CurrentUser(id=record.user_id, email=record.email)
    db.set_access_token(record.access_token)


def login_required(view):
    """Redirect to the sign-in page when no user is signed in."""

    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.get("user") is None:
            if g.get("session_expired"):
                flash(EXPIRED_MESSAGE, "info")
            else:
                flash("Please sign in to continue.", "info")
            return redirect(url_for("auth.login", next=_current_path()))
        return view(*args, **kwargs)

    return wrapped


def _current_path():
    query = request.query_string.decode()
    return request.path + (f"?{query}" if query else "")


def safe_next_url(target):
    """Return target if it is a same-site path, otherwise None."""
    if not target or not target.startswith("/") or target.startswith("//"):
        return None
    if "\\" in target:
        return None
    parts = urlsplit(target)
    if parts.scheme or parts.netloc:
        return None
    return target


def prevent_caching_private_pages(response):
    # Keep signed-in pages out of shared and back-button caches after sign-out.
    if g.get("user") is not None:
        response.headers["Cache-Control"] = "no-store"
    return response


# ---------------------------------------------------------------------------
# CSRF
# ---------------------------------------------------------------------------


def csrf_token():
    """Return the CSRF token for this browser session, creating it if needed."""
    token = session.get("csrf_token")
    if not token:
        token = secrets.token_urlsafe(32)
        session["csrf_token"] = token
    return token


def protect_from_csrf():
    if request.method not in UNSAFE_METHODS or not current_app.config["CSRF_ENABLED"]:
        return
    expected = session.get("csrf_token")
    sent = request.form.get("csrf_token") or request.headers.get("X-CSRF-Token")
    if not expected or not sent or not hmac.compare_digest(expected, sent):
        abort(400, description="The form expired. Reload the page and try again.")
