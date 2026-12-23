from datetime import datetime, timedelta
from io import BytesIO
from unittest.mock import patch
from zoneinfo import ZoneInfo

from flask import g

from app import db, notifications, profiles
from app.profiles import ProfileValidationError, initials, validate_changes
from tests.fake_supabase import FakeClient, FakeDatabase
from tests.test_auth import USER_ID, AuthTestCase


OTHER_ID = "22222222-2222-4222-8222-222222222222"
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 20
JPEG = b"\xff\xd8\xff" + b"\0" * 20
WEBP = b"RIFF\0\0\0\0WEBP" + b"\0" * 20
# 10:00 on 22 December 2026 in Manila.
NOW = datetime(2026, 12, 22, 10, 0, tzinfo=ZoneInfo("Asia/Manila"))


class PersistenceTestCase(AuthTestCase):
    def setUp(self):
        # Pages read the stored profile here instead of AuthTestCase's fixed one.
        real_get_profile = profiles.get_profile
        super().setUp()
        self.enterContext(patch("app.workspace.profiles.get_profile", real_get_profile))
        self.database = FakeDatabase()
        self.database.add_profile(USER_ID, "Ada Lovelace")
        self.database.add_profile(OTHER_ID, "Ben")
        self.enterContext(
            patch("app.db.get_db", lambda: FakeClient(self.database, g.user.id))
        )
        self.enterContext(patch("app.dates.utc_now", lambda: NOW))
        self.sign_in()

    def profile_row(self, user_id=USER_ID):
        return next(r for r in self.database.tables["profiles"] if r["id"] == user_id)

    def send(self, method, path, **kwargs):
        return self.client.open(
            path, method=method, headers={"X-CSRF-Token": self.csrf()}, **kwargs
        )

    def upload(self, content, name="photo.png"):
        return self.send("POST", "/api/profile/photo", data={"photo": (BytesIO(content), name)})


class ProfileTests(PersistenceTestCase):
    def test_profile_changes_persist_across_sessions(self):
        response = self.send(
            "PATCH",
            "/api/profile",
            json={
                "display_name": "  Grace   Hopper ",
                "bio": "Compilers",
                "appearance": "cozy",
                "reduce_motion": True,
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["profile"]["display_name"], "Grace Hopper")

        self.client = self.app.test_client()
        self.sign_in()
        overview = self.client.get("/overview").get_data(as_text=True)
        self.assertIn('data-display-name="Grace Hopper">Welcome, Grace Hopper.', overview)
        self.assertIn('data-account-theme="cozy" data-reduce-motion="true"', overview)
        self.assertIn('<span aria-hidden="true">GH</span>', overview)
        settings = self.client.get("/settings").get_data(as_text=True)
        self.assertIn('data-bio="Compilers"', settings)
        self.assertIn("ada@example.test", settings)

    def test_another_users_profile_is_untouched(self):
        self.send("PATCH", "/api/profile", json={"display_name": "Mallory"})
        self.assertEqual(self.profile_row(OTHER_ID)["display_name"], "Ben")
        response = self.send("PATCH", "/api/profile", json={"id": OTHER_ID, "bio": "Hi"})
        self.assertEqual(response.status_code, 400)

    def test_display_name_is_escaped_in_pages(self):
        self.send("PATCH", "/api/profile", json={"display_name": '"><script>x'})
        self.assertNotIn(b"<script>x", self.client.get("/overview").data)

    def test_invalid_changes_are_rejected(self):
        for payload in (
            None,
            {},
            [],
            {"display_name": "  "},
            {"display_name": "x" * 51},
            {"display_name": 5},
            {"bio": "x" * 141},
            {"appearance": "neon"},
            {"avatar_preset": "dragon"},
            {"avatar_preset": None},
            {"avatar_color": []},
            {"goal_reminders": "yes"},
            {"avatar_path": f"{OTHER_ID}/photo.png"},
        ):
            with self.subTest(payload=payload), self.assertRaises(ProfileValidationError):
                validate_changes(payload)

    def test_initials(self):
        for name, expected in (("Ada", "AD"), ("ada b lovelace", "AL"), ("x", "X")):
            self.assertEqual(initials(name), expected)

    def test_requests_need_sign_in_and_csrf(self):
        self.assertEqual(
            self.client.patch("/api/profile", json={"bio": "x"}).status_code, 400
        )
        anonymous = self.app.test_client()
        for path in ("/api/profile", "/api/profile/photo", "/api/notifications"):
            self.assertEqual(anonymous.get(path).status_code, 302)

    def test_outage_keeps_pages_open_but_not_settings(self):
        self.database.fail.add("profiles")
        with self.assertLogs(self.app.logger, "WARNING"):
            self.assertEqual(self.client.get("/overview").status_code, 200)
            self.assertEqual(self.client.get("/settings").status_code, 503)
        self.assertEqual(
            self.send("PATCH", "/api/profile", json={"bio": "x"}).status_code, 500
        )


class PhotoTests(PersistenceTestCase):
    def test_upload_replace_and_remove(self):
        for content, content_type in (
            (PNG, "image/png"), (JPEG, "image/jpeg"), (WEBP, "image/webp"),
        ):
            # The file name does not decide the type.
            response = self.upload(content, "photo.txt")
            self.assertEqual(response.status_code, 200)
            path = self.profile_row()["avatar_path"]
            self.assertTrue(path.startswith(f"{USER_ID}/"))
            # Replacing a photo leaves only the new object.
            self.assertEqual(self.database.objects, {path: (content, content_type)})

        url = response.get_json()["profile"]["avatar_url"]
        self.assertIn(f'<img src="{url}"', self.client.get("/overview").get_data(as_text=True))
        photo = self.client.get(url)
        self.assertEqual(photo.status_code, 302)
        self.assertIn(path, photo.headers["Location"])
        self.assertEqual(photo.headers["Cache-Control"], "no-store")

        self.assertEqual(self.send("DELETE", "/api/profile/photo").status_code, 200)
        self.assertEqual(self.database.objects, {})
        self.assertIsNone(self.profile_row()["avatar_path"])
        self.assertEqual(self.client.get("/api/profile/photo").status_code, 404)

    def test_invalid_files_are_rejected(self):
        for content in (b"", b"<svg></svg>", b"GIF89a", PNG + b"\0" * db.AVATAR_MAX_BYTES):
            with self.subTest(size=len(content)):
                response = self.upload(content)
                self.assertEqual(response.status_code, 400)
                self.assertTrue(response.get_json()["error"])
        self.assertEqual(self.send("POST", "/api/profile/photo").status_code, 400)
        self.assertEqual(self.upload(b"\0" * 4 * 1024 * 1024).status_code, 413)
        self.assertEqual(self.database.objects, {})

    def test_preset_and_photo_replace_each_other(self):
        self.upload(PNG)
        self.send("PATCH", "/api/profile", json={"avatar_preset": "moon"})
        self.assertEqual(self.database.objects, {})
        self.assertIsNone(self.profile_row()["avatar_path"])
        self.upload(PNG)
        self.assertIsNone(self.profile_row()["avatar_preset"])

    def test_failed_profile_save_removes_new_photo_and_keeps_old(self):
        self.upload(PNG)
        before = dict(self.database.objects)
        self.database.fail.add(("profiles", "update"))
        self.assertEqual(self.upload(JPEG).status_code, 500)
        self.assertEqual(self.database.objects, before)

    def test_storage_failures(self):
        self.upload(PNG)
        self.database.fail.add("storage")
        self.assertEqual(self.upload(JPEG).status_code, 500)
        with self.assertLogs(self.app.logger, "WARNING"):
            self.assertEqual(self.send("DELETE", "/api/profile/photo").status_code, 200)
        self.assertIsNone(self.profile_row()["avatar_path"])


class NotificationTests(PersistenceTestCase):
    def load(self):
        response = self.client.get("/api/notifications")
        self.assertEqual(response.status_code, 200)
        return response.get_json()

    def read(self, *ids):
        return self.send("POST", "/api/notifications/read", json={"ids": list(ids)})

    def test_reminders_follow_due_dates(self):
        for title, day, values in (
            ("Later", "2026-12-24", {}),
            ("Tomorrow", "2026-12-23", {"scheduled_time": "13:05:00"}),
            ("Today", "2026-12-22", {}),
            ("Passed", "2026-12-22", {"scheduled_time": "09:00:00"}),
            ("Overdue", "2026-12-20", {}),
            ("Ancient", "2026-10-01", {}),
            ("Done", "2026-12-22", {"status": "completed"}),
        ):
            self.database.add_activity(USER_ID, title, day, **values)
        body = self.load()
        self.assertEqual(
            {item["title"]: item["description"] for item in body["notifications"]},
            {
                "Tomorrow": "Due tomorrow at 1:05 PM",
                "Today": "Due today",
                "Passed": "Was due today at 9:00 AM",
                "Overdue": "Was due Dec 20",
            },
        )
        self.assertEqual(body["unread_count"], 4)

    def test_single_and_bulk_read_state_persists_across_sessions(self):
        for title in ("One", "Two", "Three"):
            self.database.add_activity(USER_ID, title, "2026-12-22")
        first, *rest = [item["id"] for item in self.load()["notifications"]]

        self.assertEqual(self.read(first).get_json()["read"], [first])
        self.client = self.app.test_client()
        self.sign_in()
        body = self.load()
        self.assertEqual(body["unread_count"], 2)
        self.assertEqual(len(body["notifications"]), 3)

        self.assertCountEqual(self.read(first, *rest).get_json()["read"], rest)
        self.assertEqual(self.load()["unread_count"], 0)
        self.assertEqual(len(self.database.tables["notifications"]), 3)

    def test_edited_and_rescheduled_activities(self):
        activity = self.database.add_activity(USER_ID, "Draft", "2026-12-22")
        self.read(self.load()["notifications"][0]["id"])

        activity["title"] = "Final draft"
        item = self.load()["notifications"][0]
        self.assertEqual((item["title"], item["unread"]), ("Final draft", False))

        activity["scheduled_date"] = "2026-12-23"
        (item,) = self.load()["notifications"]
        self.assertEqual((item["kind"], item["unread"]), ("due_tomorrow", True))

        activity["scheduled_date"] = "2027-01-15"
        self.assertEqual(self.load()["notifications"], [])

    def test_a_new_day_raises_a_new_reminder(self):
        self.database.add_activity(USER_ID, "Essay", "2026-12-22")
        self.read(self.load()["notifications"][0]["id"])
        with patch("app.dates.utc_now", lambda: NOW + timedelta(days=1)):
            (item,) = self.load()["notifications"]
        self.assertEqual((item["kind"], item["unread"]), ("overdue", True))

    def test_completing_and_undoing_keeps_read_state(self):
        activity = self.database.add_activity(USER_ID, "Essay", "2026-12-22")
        self.read(self.load()["notifications"][0]["id"])
        activity["status"] = "completed"
        self.assertEqual(self.load()["notifications"], [])
        activity["status"] = "scheduled"
        self.assertEqual(self.load()["unread_count"], 0)

    def test_deleted_activity_has_no_reminder(self):
        activity = self.database.add_activity(USER_ID, "Essay", "2026-12-22")
        self.load()
        self.database.delete_activity(activity["id"])
        self.assertEqual(self.load()["notifications"], [])

    def test_deadline_reminders_can_be_turned_off(self):
        self.database.add_activity(USER_ID, "Essay", "2026-12-22")
        self.send("PATCH", "/api/profile", json={"deadline_reminders": False})
        self.assertEqual(self.load()["notifications"], [])

    def test_users_cannot_see_or_read_each_others_notifications(self):
        self.database.add_activity(USER_ID, "Private essay", "2026-12-22")
        ada_id = self.load()["notifications"][0]["id"]

        self.client = self.app.test_client()
        self.sign_in(user_id=OTHER_ID)
        self.assertEqual(self.load()["notifications"], [])
        self.assertEqual(self.read(ada_id).get_json()["read"], [])

        self.client = self.app.test_client()
        self.sign_in()
        self.assertEqual(self.load()["unread_count"], 1)

    def test_invalid_read_requests(self):
        for ids in (None, [], "all", ["x"], [None], [USER_ID] * 101):
            with self.subTest(ids=ids):
                response = self.send("POST", "/api/notifications/read", json={"ids": ids})
                self.assertEqual(response.status_code, 400)

    def test_outage_is_reported(self):
        self.database.fail.add("activities")
        self.assertEqual(self.client.get("/api/notifications").status_code, 500)
        with self.app.test_request_context(), self.assertRaises(
            notifications.NotificationDatabaseError
        ):
            g.user = None
            notifications.list_notifications(USER_ID)
