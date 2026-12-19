import unittest
from unittest.mock import patch

from app.activity_store import (
    ActivityDatabaseError,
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
