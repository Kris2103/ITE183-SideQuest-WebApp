import unittest
from unittest.mock import patch

from postgrest.exceptions import APIError
from httpx import ReadTimeout

from app.activity_store import (
    ActivityDatabaseError,
    ActivityConflictError,
    ActivityNotFoundError,
    ActivityValidationError,
)
from tests.test_auth import AuthTestCase


ACTIVITY_ID = "11111111-1111-4111-8111-111111111111"


class ActivityRouteTests(AuthTestCase):
    def valid_payload(self):
        return {
            "title": "Review chapter",
            "category": "academics",
            "scheduled_date": "2026-12-18",
            "difficulty": "medium",
            "status": "scheduled",
        }

    def json_post(self, path, payload, token=None):
        if token is None:
            token = self.csrf()
        return self.client.post(
            path,
            json=payload,
            headers={"X-CSRF-Token": token},
        )

    def json_mutation(self, method, path, payload):
        token = self.csrf()
        return self.client.open(
            path,
            method=method,
            json=payload,
            headers={"X-CSRF-Token": token},
        )

    def test_workspace_forms_use_database_difficulties_and_accessible_filters(self):
        self.sign_in()
        for path, forms in (("/activities", 2), ("/calendar", 2), ("/overview", 1)):
            html = self.client.get(path).get_data(as_text=True)
            self.assertEqual(html.count("js/activities.js"), 1)
            for value in ("easy", "medium", "hard"):
                option = f'<option value="{value}">{value.title()}</option>'
                self.assertEqual(html.count(option), forms)
            self.assertNotIn("Very hard", html)
            if forms == 2:
                self.assertIn('value="completed" hidden disabled>Completed', html)
            if path == "/activities":
                self.assertNotIn('aria-disabled="true">Apply filters', html)

    def test_calendar_views_survive_profile_outages(self):
        self.sign_in()
        for error in (TimeoutError(), ReadTimeout("offline"), APIError({
            "code": "PGRST003", "message": "connection pool timeout",
        })):
            with patch("app.workspace.dates.get_profile_timezone", side_effect=error):
                for path in ("/overview", "/calendar"):
                    with self.assertLogs("app.dates", level="WARNING"):
                        response = self.client.get(path)
                    self.assertEqual(response.status_code, 200)
                    self.assertIn(b'data-timezone="Asia/Manila"', response.data)

    def test_timezone_fallback_does_not_mask_authentication_errors(self):
        self.sign_in()
        error = APIError({"code": "PGRST301", "message": "expired"})
        with patch("app.workspace.dates.get_profile_timezone", side_effect=error):
            with self.assertRaises(APIError):
                self.client.get("/calendar")

    def test_unauthenticated_list_redirects_to_login(self):
        response = self.client.get("/api/activities")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login?next=/api/activities", response.headers["Location"])

    def test_unauthenticated_mutation_redirects_to_login(self):
        token = self.csrf()
        response = self.client.post(
            "/api/activities",
            json=self.valid_payload(),
            headers={"X-CSRF-Token": token},
        )
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login?next=/api/activities", response.headers["Location"])

    @patch("app.activities.list_activities")
    def test_list_activities(self, list_activities):
        self.sign_in()
        list_activities.return_value = [{"id": ACTIVITY_ID, "title": "Review"}]

        response = self.client.get("/api/activities")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["activities"][0]["id"], ACTIVITY_ID)
        list_activities.assert_called_once_with()

    def test_activities_page_starts_loading_without_sample_rows(self):
        self.sign_in()

        response = self.client.get("/activities")
        page = response.get_data(as_text=True)

        self.assertEqual(response.status_code, 200)
        self.assertIn('data-activities-loading role="status"', page)
        self.assertIn('data-category-empty hidden', page)
        self.assertIn('data-activities-region aria-busy="true"', page)
        self.assertNotIn("Build a Flask API", page)
        self.assertNotIn("Review graph algorithms", page)
        self.assertNotIn("js/activity-tabs.js", page)
        self.assertIn("js/activity-request.js", page)

    def test_calendar_and_overview_start_loading_without_sample_activities(self):
        self.sign_in()
        fictional_activity_text = (
            "Outline science project",
            "Finish a chapter",
            "Evening walk",
            "Prepare volunteer booth",
            "Review algebra notes",
            "Repair a backpack",
            "Book a group study room",
            "Draft club proposal",
            "Sketch a weekend project",
            "6 of 10 activities completed",
        )

        for path, view_name in (("/calendar", "calendar"), ("/overview", "overview")):
            with self.subTest(path=path):
                response = self.client.get(path)
                page = response.get_data(as_text=True)
                self.assertEqual(response.status_code, 200)
                self.assertIn(f'data-workspace-activity-view="{view_name}"', page)
                self.assertIn('data-workspace-activity-status role="status"', page)
                self.assertIn("js/workspace-activities.js", page)
                for sample in fictional_activity_text:
                    self.assertNotIn(sample, page)

        calendar = self.client.get("/calendar").get_data(as_text=True)
        self.assertIn("data-calendar-month-step=\"-1\"", calendar)
        self.assertIn("data-calendar-month-step=\"1\"", calendar)
        self.assertIn("data-calendar-today", calendar)

    @patch("app.activities.list_activities")
    def test_list_activities_accepts_combined_filters(self, list_activities):
        self.sign_in()
        list_activities.return_value = []

        response = self.client.get(
            "/api/activities?q=chapter&category=academics&status=in_progress"
            "&date_from=2026-12-01&due_to=2026-12-31"
        )

        self.assertEqual(response.status_code, 200)
        list_activities.assert_called_once_with(
            search="chapter",
            category="academics",
            status="in_progress",
            date_from="2026-12-01",
            date_to="2026-12-31",
        )

    @patch("app.activities.list_activities")
    def test_list_activities_rejects_repeated_and_unknown_filters(self, list_activities):
        self.sign_in()

        for query in ("q=a&q=b", "unexpected=value"):
            with self.subTest(query=query):
                response = self.client.get(f"/api/activities?{query}")
                self.assertEqual(response.status_code, 400)
        list_activities.assert_not_called()

    @patch("app.activities.get_activity")
    def test_get_activity(self, get_activity):
        self.sign_in()
        get_activity.return_value = {"id": ACTIVITY_ID, "title": "Review"}

        response = self.client.get(f"/api/activities/{ACTIVITY_ID}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["activity"]["title"], "Review")
        get_activity.assert_called_once_with(ACTIVITY_ID)

    @patch("app.activities.create_activity")
    def test_create_activity(self, create_activity):
        self.sign_in()
        create_activity.return_value = {"id": ACTIVITY_ID, **self.valid_payload()}

        response = self.json_post("/api/activities", self.valid_payload())

        self.assertEqual(response.status_code, 201)
        self.assertTrue(response.get_json()["ok"])
        create_activity.assert_called_once_with(self.valid_payload())

    def test_create_forms_include_session_csrf_token(self):
        self.sign_in()
        token = self.csrf()

        for path in ("/activities", "/calendar", "/overview"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertIn(
                    f'name="csrf_token" value="{token}"',
                    response.get_data(as_text=True),
                )

    @patch("app.activities.update_activity")
    def test_update_activity_put(self, update_activity):
        self.sign_in()
        payload = {
            "title": "Changed",
            "category": "academics",
            "scheduled_date": "2026-12-18",
            "difficulty": "medium",
            "status": "scheduled",
        }
        update_activity.return_value = {"id": ACTIVITY_ID, "title": "Changed"}

        response = self.json_mutation("PUT", f"/api/activities/{ACTIVITY_ID}", payload)

        self.assertEqual(response.status_code, 200)
        update_activity.assert_called_once_with(ACTIVITY_ID, payload, replace=True)

    @patch("app.activities.update_activity")
    def test_update_activity_patch(self, update_activity):
        self.sign_in()
        payload = {"status": "in_progress"}
        update_activity.return_value = {"id": ACTIVITY_ID, "status": "in_progress"}

        response = self.json_mutation("PATCH", f"/api/activities/{ACTIVITY_ID}", payload)

        self.assertEqual(response.status_code, 200)
        update_activity.assert_called_once_with(ACTIVITY_ID, payload)

    @patch("app.activities.delete_activity")
    def test_delete_activity(self, delete_activity):
        self.sign_in()
        delete_activity.return_value = {"id": ACTIVITY_ID}

        response = self.client.delete(
            f"/api/activities/{ACTIVITY_ID}",
            headers={"X-CSRF-Token": self.csrf()},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["activity"]["id"], ACTIVITY_ID)
        delete_activity.assert_called_once_with(ACTIVITY_ID)

    @patch("app.activities.complete_activity")
    def test_complete_activity_requires_auth_and_csrf(self, complete_activity):
        self.sign_in()
        complete_activity.return_value = {
            "id": ACTIVITY_ID,
            "status": "completed",
            "previous_status": "scheduled",
            "completed_at": "2026-12-19T15:00:00+08:00",
        }

        response = self.client.post(
            f"/api/activities/{ACTIVITY_ID}/complete",
            headers={"X-CSRF-Token": self.csrf()},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["activity"]["status"], "completed")
        complete_activity.assert_called_once_with(ACTIVITY_ID)

    @patch("app.activities.undo_activity_completion")
    def test_undo_activity_completion(self, undo_activity_completion):
        self.sign_in()
        undo_activity_completion.return_value = {
            "id": ACTIVITY_ID,
            "status": "in_progress",
            "previous_status": None,
            "completed_at": None,
        }

        response = self.client.post(
            f"/api/activities/{ACTIVITY_ID}/undo",
            headers={"X-CSRF-Token": self.csrf()},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["activity"]["status"], "in_progress")
        undo_activity_completion.assert_called_once_with(ACTIVITY_ID)

    def test_completion_and_undo_routes_require_authentication(self):
        token = self.csrf()
        for action in ("complete", "undo"):
            with self.subTest(action=action):
                response = self.client.post(
                    f"/api/activities/{ACTIVITY_ID}/{action}",
                    headers={"X-CSRF-Token": token},
                )
                self.assertEqual(response.status_code, 302)
                self.assertIn("/login", response.headers["Location"])

    @patch("app.activities.complete_activity")
    def test_completion_routes_map_store_errors(self, complete_activity):
        self.sign_in()
        token = self.csrf()

        for error, expected_status in (
            (ActivityValidationError("Invalid ID."), 400),
            (ActivityNotFoundError("Activity not found."), 404),
            (ActivityConflictError("Activity changed."), 409),
            (ActivityDatabaseError("Database failed."), 500),
        ):
            with self.subTest(expected_status=expected_status):
                complete_activity.side_effect = error
                response = self.client.post(
                    f"/api/activities/{ACTIVITY_ID}/complete",
                    headers={"X-CSRF-Token": token},
                )
                self.assertEqual(response.status_code, expected_status)

    def test_completion_routes_require_csrf(self):
        self.sign_in()
        for action in ("complete", "undo"):
            with self.subTest(action=action):
                response = self.client.post(f"/api/activities/{ACTIVITY_ID}/{action}")
                self.assertEqual(response.status_code, 400)

    @patch("app.activities.create_activity")
    def test_invalid_payload_maps_to_400(self, create_activity):
        self.sign_in()
        create_activity.side_effect = ActivityValidationError("Invalid activity.")

        response = self.json_post("/api/activities", {"title": ""})

        self.assertEqual(response.status_code, 400)
        self.assertFalse(response.get_json()["ok"])

    def test_json_object_is_required_for_create(self):
        self.sign_in()

        response = self.client.post(
            "/api/activities",
            headers={"X-CSRF-Token": self.csrf()},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("JSON request body", response.get_json()["error"])

    @patch("app.activities.get_activity")
    def test_missing_activity_maps_to_404(self, get_activity):
        self.sign_in()
        get_activity.side_effect = ActivityNotFoundError("Activity not found.")

        response = self.client.get(f"/api/activities/{ACTIVITY_ID}")

        self.assertEqual(response.status_code, 404)
        self.assertFalse(response.get_json()["ok"])

    @patch("app.activities.list_activities")
    def test_database_error_maps_to_500(self, list_activities):
        self.sign_in()
        list_activities.side_effect = ActivityDatabaseError("database unavailable")

        response = self.client.get("/api/activities")

        self.assertEqual(response.status_code, 500)
        self.assertFalse(response.get_json()["ok"])

    def test_mutation_requires_csrf(self):
        self.sign_in()

        response = self.client.post("/api/activities", json=self.valid_payload())

        self.assertEqual(response.status_code, 400)
        self.assertIn("expired", response.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
