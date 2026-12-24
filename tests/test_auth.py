import base64
from dataclasses import replace
from datetime import timedelta
import html
import json
import os
from types import SimpleNamespace
import time
import unittest
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import httpx
from supabase_auth.errors import AuthApiError, AuthWeakPasswordError

from app import create_app, db, profiles, sessions
from app.auth import validate_login, validate_registration
from app.sessions import AuthSession, utcnow


PASSWORD = "correct-horse-42"
USER_ID = "11111111-1111-4111-8111-111111111111"


def supabase_session(access="access-1", refresh="refresh-1", expires_in=3600):
    return SimpleNamespace(
        access_token=access,
        refresh_token=refresh,
        expires_in=expires_in,
        expires_at=int(time.time()) + expires_in,
        user=SimpleNamespace(id=USER_ID, email="ada@example.test", identities=[{}]),
    )


def auth_response(session=None, identities=(object(),)):
    user = SimpleNamespace(id=USER_ID, email="ada@example.test", identities=list(identities))
    return SimpleNamespace(user=user, session=session)


class AuthTestCase(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {}, clear=True))
        self.app = create_app(
            {
                "TESTING": True,
                "SECRET_KEY": "test-secret",
                "SUPABASE_URL": "https://example.supabase.co",
                "SUPABASE_KEY": "sb_publishable_test",
            }
        )
        self.client = self.app.test_client()
        self.store = self.app.extensions["sidequest_sessions"]
        self.supabase = MagicMock()
        self.enterContext(patch("app.db.get_anon_client", return_value=self.supabase))
        self.enterContext(
            patch(
                "app.workspace.dates.get_profile_timezone",
                return_value=ZoneInfo("Asia/Manila"),
            )
        )
        self.enterContext(
            patch(
                "app.workspace.profiles.get_profile",
                return_value={**profiles.DEFAULTS, "display_name": "Ada Lovelace"},
            )
        )

    def csrf(self):
        """Return the browser session's CSRF token, as a rendered form would."""
        with self.client.session_transaction() as flask_session:
            return flask_session.setdefault("csrf_token", "test-csrf-token")

    def post(self, path, data):
        return self.client.post(path, data={"csrf_token": self.csrf(), **data})

    def sign_in(self, **record_overrides):
        """Put a signed-in session in the store and the cookie."""
        now = utcnow()
        record = AuthSession(
            user_id=USER_ID,
            email="ada@example.test",
            access_token="access-1",
            refresh_token="refresh-1",
            access_expires_at=now + timedelta(hours=1),
            created_at=now,
            last_seen_at=now,
            expires_at=now + timedelta(days=14),
        )
        record = replace(record, **record_overrides)
        self.store.save(sessions._hash("session-id"), record)
        with self.client.session_transaction() as flask_session:
            flask_session["sid"] = "session-id"
        return record

    def stored(self):
        with self.client.session_transaction() as flask_session:
            session_id = flask_session.get("sid")
        return self.store.get(sessions._hash(session_id)) if session_id else None


class ValidationTests(unittest.TestCase):
    def test_valid_registration_is_normalized(self):
        values, errors = validate_registration(
            {
                "username": "  Ada   Lovelace ",
                "email": " Ada@Example.TEST ",
                "password": PASSWORD,
                "confirm_password": PASSWORD,
            }
        )
        self.assertEqual(errors, {})
        self.assertEqual(values, {"username": "Ada Lovelace", "email": "ada@example.test"})

    def test_registration_reports_each_invalid_field(self):
        _, errors = validate_registration(
            {"username": "", "email": "not-an-email", "password": "short", "confirm_password": "other"}
        )
        self.assertEqual(set(errors), {"username", "email", "password", "confirm_password"})

    def test_registration_limits(self):
        cases = {
            "username": {"username": "x" * 51},
            "password": {"password": "x" * 73, "confirm_password": "x" * 73},
        }
        for field, overrides in cases.items():
            form = {
                "username": "Ada",
                "email": "ada@example.test",
                "password": PASSWORD,
                "confirm_password": PASSWORD,
                **overrides,
            }
            with self.subTest(field=field):
                self.assertIn(field, validate_registration(form)[1])

    def test_blank_password_is_rejected(self):
        spaces = " " * 10
        _, errors = validate_registration(
            {"username": "Ada", "email": "ada@example.test", "password": spaces, "confirm_password": spaces}
        )
        self.assertIn("password", errors)

    def test_login_requires_email_and_password(self):
        self.assertEqual(set(validate_login({})[1]), {"email", "password"})


class RegistrationTests(AuthTestCase):
    form = {
        "username": "Ada Lovelace",
        "email": "Ada@Example.test",
        "password": PASSWORD,
        "confirm_password": PASSWORD,
    }

    def test_registration_signs_in_and_creates_profile_metadata(self):
        self.supabase.auth.sign_up.return_value = auth_response(supabase_session())

        response = self.post("/register", self.form)

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/overview")
        credentials = self.supabase.auth.sign_up.call_args.args[0]
        self.assertEqual(credentials["email"], "ada@example.test")
        self.assertEqual(credentials["options"]["data"], {"display_name": "Ada Lovelace"})
        self.assertEqual(self.stored().access_token, "access-1")
        self.assertEqual(self.client.get("/overview").status_code, 200)

    def test_registration_with_email_confirmation_sends_user_to_login(self):
        self.supabase.auth.sign_up.return_value = auth_response(session=None)

        response = self.post("/register", self.form)

        self.assertEqual(response.headers["Location"], "/login")
        self.assertIsNone(self.stored())
        page = self.client.get("/login").get_data(as_text=True)
        self.assertIn("Check your email", page)

    def test_invalid_registration_is_not_sent_and_password_is_not_echoed(self):
        response = self.post("/register", {**self.form, "confirm_password": "different-99"})

        self.assertEqual(response.status_code, 400)
        self.supabase.auth.sign_up.assert_not_called()
        page = response.get_data(as_text=True)
        self.assertIn("The passwords don&#39;t match.", page)
        self.assertIn('value="ada@example.test"', page)
        self.assertNotIn(PASSWORD, page)

    def test_duplicate_account_error(self):
        self.supabase.auth.sign_up.side_effect = AuthApiError(
            "User already registered", 422, "user_already_exists"
        )
        response = self.post("/register", self.form)
        self.assertEqual(response.status_code, 409)
        self.assertIn("already exists", response.get_data(as_text=True))

    def test_duplicate_account_hidden_by_email_confirmation(self):
        self.supabase.auth.sign_up.return_value = auth_response(session=None, identities=())
        response = self.post("/register", self.form)
        self.assertEqual(response.status_code, 400)
        self.assertIn("already exists", response.get_data(as_text=True))

    def test_weak_password_error(self):
        self.supabase.auth.sign_up.side_effect = AuthWeakPasswordError(
            "Password is known to be weak", 422, ["pwned"]
        )
        response = self.post("/register", self.form)
        self.assertEqual(response.status_code, 400)
        self.assertIn("stronger password", response.get_data(as_text=True))

    def test_rate_limit_error(self):
        self.supabase.auth.sign_up.side_effect = AuthApiError(
            "Too many requests", 429, "over_email_send_rate_limit"
        )
        response = self.post("/register", self.form)
        self.assertEqual(response.status_code, 429)


class LoginTests(AuthTestCase):
    form = {"email": "ada@example.test", "password": PASSWORD}

    def test_login_creates_server_side_session(self):
        self.supabase.auth.sign_in_with_password.return_value = auth_response(supabase_session())

        response = self.post("/login", self.form)

        self.assertEqual(response.headers["Location"], "/overview")
        with self.client.session_transaction() as flask_session:
            self.assertNotIn("access-1", str(dict(flask_session)))
            self.assertNotIn("refresh-1", str(dict(flask_session)))
        self.assertEqual(self.stored().refresh_token, "refresh-1")

    def test_login_rotates_session_id_and_csrf_token(self):
        self.sign_in()
        with self.client.session_transaction() as flask_session:
            flask_session["sid"] = "stale"
        old_token = self.csrf()
        self.supabase.auth.sign_in_with_password.return_value = auth_response(supabase_session())

        self.client.post("/login", data={"csrf_token": old_token, **self.form})

        with self.client.session_transaction() as flask_session:
            self.assertNotEqual(flask_session["sid"], "stale")
            self.assertNotEqual(flask_session.get("csrf_token"), old_token)

    def test_login_follows_safe_next_url_only(self):
        self.supabase.auth.sign_in_with_password.return_value = auth_response(supabase_session())
        cases = {
            "/calendar?month=2026-12": "/calendar?month=2026-12",
            "//evil.example": "/overview",
            "https://evil.example/": "/overview",
            "/\\evil.example": "/overview",
        }
        for next_url, expected in cases.items():
            with self.subTest(next_url=next_url):
                self.client.post("/logout", data={"csrf_token": self.csrf()})
                response = self.post("/login", {**self.form, "next": next_url})
                self.assertEqual(response.headers["Location"], expected)

    def test_invalid_credentials_use_one_message(self):
        self.supabase.auth.sign_in_with_password.side_effect = AuthApiError(
            "Invalid login credentials", 400, "invalid_credentials"
        )
        response = self.post("/login", self.form)
        self.assertEqual(response.status_code, 401)
        page = response.get_data(as_text=True)
        self.assertIn("Incorrect email or password.", page)
        self.assertNotIn(PASSWORD, page)
        self.assertIsNone(self.stored())

    def test_unconfirmed_email(self):
        self.supabase.auth.sign_in_with_password.side_effect = AuthApiError(
            "Email not confirmed", 400, "email_not_confirmed"
        )
        response = self.post("/login", self.form)
        self.assertEqual(response.status_code, 403)
        self.assertIn("Confirm your email", response.get_data(as_text=True))

    def test_supabase_outage(self):
        self.supabase.auth.sign_in_with_password.side_effect = httpx.ConnectError("down")
        response = self.post("/login", self.form)
        self.assertEqual(response.status_code, 503)
        self.assertIn("couldn&#39;t reach", response.get_data(as_text=True))

    def test_signed_in_user_skips_login_page(self):
        self.sign_in()
        self.assertEqual(self.client.get("/login").headers["Location"], "/overview")
        self.assertEqual(self.client.get("/register").headers["Location"], "/overview")


class LogoutTests(AuthTestCase):
    def test_logout_ends_session_everywhere(self):
        self.sign_in()

        response = self.post("/logout", {})

        self.assertEqual(response.headers["Location"], "/login")
        self.assertIsNone(self.store.get(sessions._hash("session-id")))
        self.supabase.auth.admin.sign_out.assert_called_once_with("access-1", "local")
        self.assertEqual(self.client.get("/overview").status_code, 302)

    def test_logout_still_succeeds_when_supabase_is_down(self):
        self.sign_in()
        self.supabase.auth.admin.sign_out.side_effect = httpx.ConnectError("down")
        response = self.post("/logout", {})
        self.assertEqual(response.headers["Location"], "/login")
        self.assertIsNone(self.store.get(sessions._hash("session-id")))

    def test_logout_requires_post(self):
        self.assertEqual(self.client.get("/logout").status_code, 405)


class PasswordRecoveryTests(AuthTestCase):
    new_password = {"password": "new-horse-43", "confirm_password": "new-horse-43"}

    def start_recovery(self, access="access-1"):
        """Follow a valid reset link and confirm it."""
        self.supabase.auth.verify_otp.return_value = auth_response(supabase_session(access))
        return self.post("/auth/recovery", {"token_hash": "one-time-token"})

    def page(self, response):
        return html.unescape(response.get_data(as_text=True))

    def test_request_sends_link_and_hides_whether_account_exists(self):
        self.assertIn('href="/forgot-password"', self.page(self.client.get("/login")))
        pages = []
        for failure in (None, AuthApiError("User not found", 404, "user_not_found")):
            self.supabase.auth.reset_password_for_email.side_effect = failure
            response = self.post("/forgot-password", {"email": " Ada@Example.test "})
            self.assertEqual(response.headers["Location"], "/forgot-password")
            pages.append(self.page(self.client.get("/forgot-password")))
        self.assertIn("If an account exists", pages[0])
        self.assertEqual(pages[0], pages[1])
        self.supabase.auth.reset_password_for_email.assert_called_with(
            "ada@example.test", {"redirect_to": "http://127.0.0.1:5000/auth/recovery"}
        )

    def test_request_rejects_invalid_email(self):
        response = self.post("/forgot-password", {"email": "not-an-email"})
        self.assertEqual(response.status_code, 400)
        self.supabase.auth.reset_password_for_email.assert_not_called()

    def test_opening_the_link_does_not_use_the_token(self):
        response = self.client.get("/auth/recovery?type=recovery&token_hash=one-time-token")
        self.assertEqual(response.status_code, 200)
        self.assertIn('value="one-time-token"', self.page(response))
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(response.headers["Referrer-Policy"], "no-referrer")
        self.supabase.auth.verify_otp.assert_not_called()

    def test_confirming_the_link_opens_the_new_password_page(self):
        self.assertEqual(self.start_recovery().headers["Location"], "/reset-password")
        self.supabase.auth.verify_otp.assert_called_once_with(
            {"token_hash": "one-time-token", "type": "recovery"}
        )
        self.assertEqual(self.client.get("/reset-password").status_code, 200)

    def test_invalid_or_expired_links_are_rejected(self):
        for query in ("", "?type=recovery", "?type=signup&token_hash=token"):
            with self.subTest(query=query):
                response = self.client.get("/auth/recovery" + query)
                self.assertEqual(response.headers["Location"], "/forgot-password")
        self.supabase.auth.verify_otp.side_effect = AuthApiError("Expired", 403, "otp_expired")
        response = self.post("/auth/recovery", {"token_hash": "expired"})
        self.assertEqual(response.headers["Location"], "/forgot-password")
        self.assertIsNone(self.stored())

    def test_new_password_page_needs_a_recovery_link(self):
        self.assertEqual(
            self.client.get("/reset-password").headers["Location"], "/forgot-password"
        )
        # An ordinary sign-in is not enough to change the password here.
        self.sign_in()
        response = self.post("/reset-password", self.new_password)
        self.assertEqual(response.headers["Location"], "/forgot-password")
        self.supabase.auth.update_user.assert_not_called()

    def test_new_password_is_validated(self):
        self.start_recovery()
        for password, confirm, message in (
            ("short", "short", "Use at least 8 characters."),
            (" " * 8, " " * 8, "can't be only spaces"),
            ("new-horse-43", "other-horse", "The passwords don't match."),
        ):
            with self.subTest(password=password):
                response = self.post(
                    "/reset-password", {"password": password, "confirm_password": confirm}
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn(message, self.page(response))
        self.supabase.auth.update_user.assert_not_called()

    def test_new_password_reaches_supabase_and_ends_the_session(self):
        # Uses the real Supabase client. A mocked one would accept the update
        # even when the client has no signed-in session.
        def encode(value):
            return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")

        claims = {"sub": USER_ID, "exp": int(time.time()) + 3600}
        token = f"{encode({'alg': 'HS256', 'typ': 'JWT'})}.{encode(claims)}.c2lnbmF0dXJl"
        self.start_recovery(token)
        requests = []

        def send(_client, request, **_kwargs):
            requests.append(request)
            user = {
                "id": USER_ID,
                "aud": "authenticated",
                "email": "ada@example.test",
                "app_metadata": {},
                "user_metadata": {},
                "created_at": "2026-12-01T00:00:00Z",
            }
            return httpx.Response(200, json=user, request=request)

        with self.app.app_context():
            real_client = db._create()
        with patch("app.db.get_anon_client", return_value=real_client), patch(
            "httpx.Client.send", send
        ):
            response = self.post("/reset-password", self.new_password)

        self.assertEqual(response.headers["Location"], "/login")
        update = requests[-1]
        self.assertEqual((update.method, update.url.path), ("PUT", "/auth/v1/user"))
        self.assertEqual(json.loads(update.content), {"password": "new-horse-43"})
        self.assertEqual(update.headers["Authorization"], f"Bearer {token}")
        self.assertIsNone(self.stored())
        self.assertIn("Your password has been updated", self.page(self.client.get("/login")))

    def test_rejected_passwords_show_a_reason_and_can_be_retried(self):
        self.start_recovery()
        for error, status, message in (
            (AuthWeakPasswordError("Weak", 422, ["length"]), 400, "Choose a stronger password."),
            (AuthApiError("Same", 422, "same_password"), 400, "different from your current one"),
            (httpx.ConnectError("down"), 503, "We couldn't update your password."),
        ):
            with self.subTest(error=type(error).__name__, status=status):
                self.supabase.auth.update_user.side_effect = error
                response = self.post("/reset-password", self.new_password)
                self.assertEqual(response.status_code, status)
                self.assertIn(message, self.page(response))
                self.assertNotIn("new-horse-43", self.page(response))
                self.assertIsNotNone(self.stored())


class CsrfTests(AuthTestCase):
    def test_posts_without_valid_token_are_rejected(self):
        self.csrf()
        for data in ({}, {"csrf_token": "forged"}):
            with self.subTest(data=data):
                response = self.client.post("/login", data={**data, "email": "a@b.co"})
                self.assertEqual(response.status_code, 400)
        self.supabase.auth.sign_in_with_password.assert_not_called()

    def test_header_token_is_accepted(self):
        self.sign_in()
        token = self.csrf()
        response = self.client.post("/logout", headers={"X-CSRF-Token": token})
        self.assertEqual(response.status_code, 302)


class ProtectedRouteTests(AuthTestCase):
    pages = ("/overview", "/calendar", "/activities", "/adventure", "/settings")

    def test_pages_redirect_signed_out_visitors_to_login(self):
        for page in self.pages:
            with self.subTest(page=page):
                response = self.client.get(page)
                self.assertEqual(response.status_code, 302)
                self.assertEqual(response.headers["Location"], f"/login?next={page}")

    def test_pages_render_for_signed_in_user_without_caching(self):
        self.sign_in()
        for page in self.pages:
            with self.subTest(page=page):
                response = self.client.get(page)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_signed_in_requests_use_the_user_token(self):
        self.sign_in()
        with patch("app.sessions.db.set_access_token") as set_access_token:
            self.client.get("/overview")
        set_access_token.assert_called_once_with("access-1")


class SessionExpiryTests(AuthTestCase):
    def assert_expired(self):
        response = self.client.get("/overview")
        self.assertEqual(response.headers["Location"], "/login?next=/overview")
        self.assertIsNone(self.store.get(sessions._hash("session-id")))
        page = self.client.get("/login").get_data(as_text=True)
        self.assertIn("Your session has expired", page)

    def test_absolute_lifetime(self):
        self.sign_in(expires_at=utcnow() - timedelta(seconds=1))
        self.assert_expired()

    def test_idle_timeout(self):
        self.sign_in(last_seen_at=utcnow() - timedelta(days=4))
        self.assert_expired()

    def test_unknown_session_id(self):
        with self.client.session_transaction() as flask_session:
            flask_session["sid"] = "session-id"
        self.assert_expired()

    def test_expiring_access_token_is_refreshed(self):
        self.sign_in(access_expires_at=utcnow() + timedelta(seconds=30))
        self.supabase.auth.refresh_session.return_value = SimpleNamespace(
            session=supabase_session(access="access-2", refresh="refresh-2")
        )

        self.assertEqual(self.client.get("/overview").status_code, 200)

        self.supabase.auth.refresh_session.assert_called_once_with("refresh-1")
        record = self.store.get(sessions._hash("session-id"))
        self.assertEqual((record.access_token, record.refresh_token), ("access-2", "refresh-2"))

    def test_revoked_refresh_token_signs_out(self):
        self.sign_in(access_expires_at=utcnow() - timedelta(seconds=1))
        self.supabase.auth.refresh_session.side_effect = AuthApiError(
            "Invalid Refresh Token", 400, "refresh_token_not_found"
        )
        self.assert_expired()

    def test_outage_keeps_session_while_token_is_valid(self):
        self.sign_in(access_expires_at=utcnow() + timedelta(seconds=30))
        self.supabase.auth.refresh_session.side_effect = httpx.ConnectError("down")
        self.assertEqual(self.client.get("/overview").status_code, 200)
        self.assertIsNotNone(self.store.get(sessions._hash("session-id")))

    def test_outage_with_expired_token_is_unavailable(self):
        self.sign_in(access_expires_at=utcnow() - timedelta(seconds=1))
        self.supabase.auth.refresh_session.side_effect = httpx.ConnectError("down")
        self.assertEqual(self.client.get("/overview").status_code, 503)
        self.assertIsNotNone(self.store.get(sessions._hash("session-id")))

    def test_activity_is_recorded_at_most_every_few_minutes(self):
        seen = utcnow() - timedelta(minutes=10)
        self.sign_in(last_seen_at=seen)
        self.client.get("/overview")
        first = self.store.get(sessions._hash("session-id")).last_seen_at
        self.assertGreater(first, seen)
        self.client.get("/overview")
        self.assertEqual(self.store.get(sessions._hash("session-id")).last_seen_at, first)


PRODUCTION_SETTINGS = {
    "APP_ENV": "production",
    "APP_ORIGIN": "https://sidequest.example",
    "SECRET_KEY": "x",
    "SUPABASE_URL": "https://project.supabase.co",
    "SUPABASE_KEY": "sb_publishable_test",
    "SESSION_DATABASE_URL": "postgresql://db",
}


class SessionConfigurationTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {}, clear=True))

    def test_cookie_is_http_only_and_same_site(self):
        app = create_app({"TESTING": True, "SECRET_KEY": "x"})
        self.assertTrue(app.config["SESSION_COOKIE_HTTPONLY"])
        self.assertEqual(app.config["SESSION_COOKIE_SAMESITE"], "Lax")
        self.assertFalse(app.config["SESSION_COOKIE_SECURE"])

    def test_https_origin_uses_secure_cookie(self):
        app = create_app({"TESTING": True, "SECRET_KEY": "x", "APP_ORIGIN": "https://sidequest.example"})
        self.assertTrue(app.config["SESSION_COOKIE_SECURE"])

    def test_production_requires_secret_key_and_session_database(self):
        base = PRODUCTION_SETTINGS
        for missing in ("SECRET_KEY", "SESSION_DATABASE_URL"):
            with self.subTest(missing=missing), self.assertRaises(
                sessions.SessionConfigurationError
            ):
                create_app({**base, missing: None})

    def test_production_uses_postgres_store(self):
        app = create_app(PRODUCTION_SETTINGS)
        self.assertIsInstance(
            app.extensions["sidequest_sessions"], sessions.PostgresSessionStore
        )

    def test_development_without_secret_uses_temporary_key(self):
        with self.assertLogs(level="WARNING"):
            app = create_app({"APP_ENV": "development", "SECRET_KEY": None})
        self.assertEqual(len(app.config["SECRET_KEY"]), 64)

    def test_safe_next_url(self):
        self.assertEqual(sessions.safe_next_url("/activities?q=1"), "/activities?q=1")
        for unsafe in (None, "", "overview", "//evil", "https://evil", "/\\evil"):
            with self.subTest(unsafe=unsafe):
                self.assertIsNone(sessions.safe_next_url(unsafe))


if __name__ == "__main__":
    unittest.main()
