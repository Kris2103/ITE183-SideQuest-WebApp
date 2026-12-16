import base64
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

from app import create_app, db


SUPABASE_SETTINGS = {
    "TESTING": True,
    "SUPABASE_URL": "https://zwohxxiavcbwmvbuadch.supabase.co",
    "SUPABASE_KEY": "sb_publishable_IQG_qD907a4dihSzM5SAEQ_7LmqLuML",
}


def fake_jwt(role):
    # Build a test token with only the role needed by key validation.
    payload = base64.urlsafe_b64encode(json.dumps({"role": role}).encode()).decode()
    return f"header.{payload.rstrip('=')}.signature"


class DatabaseConfigurationTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {}, clear=True))

    def test_supabase_settings_load_from_environment(self):
        with patch.dict(
            os.environ,
            {
                "SUPABASE_URL": "https://zwohxxiavcbwmvbuadch.supabase.co",
                "SUPABASE_KEY": "sb_publishable_IQG_qD907a4dihSzM5SAEQ_7LmqLuML",
                "SESSION_DATABASE_URL": "postgresql://postgres.zwohxxiavcbwmvbuadch:JGdk8QNLyXb7Rmin@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres",
            },
        ):
            app = create_app({"TESTING": True})

        self.assertEqual(app.config["SUPABASE_URL"], "https://zwohxxiavcbwmvbuadch.supabase.co")
        self.assertEqual(app.config["SUPABASE_KEY"], "sb_publishable_IQG_qD907a4dihSzM5SAEQ_7LmqLuML")
        self.assertEqual(app.config["SESSION_DATABASE_URL"], "postgresql://postgres.zwohxxiavcbwmvbuadch:JGdk8QNLyXb7Rmin@aws-0-ap-northeast-2.pooler.supabase.com:5432/postgres")
        self.assertTrue(app.extensions["sidequest_db"]["configured"])

    def test_app_starts_without_supabase_settings(self):
        app = create_app({"TESTING": True})
        self.assertFalse(app.extensions["sidequest_db"]["configured"])
        with app.app_context(), self.assertRaises(db.DatabaseConfigurationError):
            db.get_anon_client()

    def test_secret_keys_are_refused(self):
        for key in ("sb_secret_abc", fake_jwt("service_role")):
            with self.subTest(key=key[:12]), self.assertRaises(
                db.DatabaseConfigurationError
            ):
                create_app({**SUPABASE_SETTINGS, "SUPABASE_KEY": key})

    def test_publishable_and_legacy_anon_keys_are_accepted(self):
        for key in ("sb_publishable_abc", fake_jwt("anon"), "not.a-valid.jwt"):
            with self.subTest(key=key[:12]):
                create_app({**SUPABASE_SETTINGS, "SUPABASE_KEY": key})


class DatabaseClientTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {}, clear=True))
        self.app = create_app(SUPABASE_SETTINGS)
        # Inspect client setup without connecting to Supabase.
        self.create_client = self.enterContext(patch("app.db.create_client"))

    def test_get_db_requires_signed_in_user(self):
        with self.app.test_request_context(), self.assertRaises(
            db.NotAuthenticatedError
        ):
            db.get_db()
        self.create_client.assert_not_called()

    def test_get_db_sends_user_token_and_reuses_client(self):
        with self.app.test_request_context():
            db.set_access_token("user-token")
            client = db.get_db()
            self.assertIs(db.get_db(), client)

        self.create_client.assert_called_once()
        url, key = self.create_client.call_args.args
        options = self.create_client.call_args.kwargs["options"]
        self.assertEqual(url, "https://zwohxxiavcbwmvbuadch.supabase.co")
        self.assertEqual(key, "sb_publishable_IQG_qD907a4dihSzM5SAEQ_7LmqLuML")
        self.assertEqual(options.headers["Authorization"], "Bearer user-token")
        self.assertFalse(options.persist_session)
        self.assertFalse(options.auto_refresh_token)

    def test_new_token_creates_new_client(self):
        with self.app.test_request_context():
            db.set_access_token("first")
            db.get_db()
            db.set_access_token("second")
            db.get_db()

        self.assertEqual(self.create_client.call_count, 2)
        last_options = self.create_client.call_args.kwargs["options"]
        self.assertEqual(last_options.headers["Authorization"], "Bearer second")

    def test_anon_client_has_no_user_token(self):
        with self.app.test_request_context():
            db.get_anon_client()

        options = self.create_client.call_args.kwargs["options"]
        self.assertNotIn("Authorization", options.headers)

    def test_clients_do_not_leak_between_requests(self):
        with self.app.test_request_context():
            db.set_access_token("user-token")
            db.get_db()
        with self.app.test_request_context(), self.assertRaises(
            db.NotAuthenticatedError
        ):
            db.get_db()


class SchemaConstantTests(unittest.TestCase):
    def test_constants_match_migration_constraints(self):
        root = Path(__file__).resolve().parent.parent
        schema = root / "supabase" / "migrations" / "20261204000100_initial_schema.sql"
        sql = schema.read_text(encoding="utf-8")

        for values in (
            db.ACTIVITY_CATEGORIES,
            db.ACTIVITY_STATUSES,
            db.ACTIVE_STATUSES,
            db.ACTIVITY_DIFFICULTIES,
            db.APPEARANCES,
        ):
            quoted = ", ".join(f"'{value}'" for value in values)
            self.assertIn(f"in ({quoted})", sql)
        self.assertIn(f"default {db.DEFAULT_MONTHLY_TARGET}", sql)
        self.assertIn(f"default '{db.DEFAULT_TIMEZONE}'", sql)


if __name__ == "__main__":
    unittest.main()
