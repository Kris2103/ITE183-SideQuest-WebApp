import unittest
from datetime import date
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

from app import analytics
from tests.test_auth import AuthTestCase


def garden_query_chain():
    query = MagicMock()
    for method in ("select", "eq", "gte", "lt", "limit", "order", "upsert"):
        getattr(query, method).return_value = query
    return query


class MonthlyGardenServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = MagicMock()
        self.query = garden_query_chain()
        self.client.table.return_value = self.query
        self.timezone_patch = patch(
            "app.analytics.dates.get_profile_timezone",
            return_value=ZoneInfo("Asia/Manila"),
        )
        self.today_patch = patch(
            "app.analytics.dates.current_date",
            return_value=date(2026, 12, 20),
        )
        self.timezone_patch.start()
        self.today_patch.start()
        self.addCleanup(self.timezone_patch.stop)
        self.addCleanup(self.today_patch.stop)

    def test_default_goal_and_current_month_progress(self):
        with patch("app.analytics._count", return_value=12), patch(
            "app.analytics._rows", side_effect=[[], []]
        ):
            garden = analytics.get_monthly_garden(db_client=self.client)

        self.assertEqual(garden["month"], "2026-12")
        self.assertEqual(garden["target"], 20)
        self.assertEqual(garden["completed"], 12)
        self.assertEqual(garden["percentage"], 60)
        self.assertEqual(garden["progress_value"], 12)
        self.assertEqual(garden["remaining"], 8)
        self.assertEqual(garden["stage"], "Growing")
        self.assertEqual(garden["plants"], [])
        self.query.select.assert_any_call("id", count="exact", head=True)
        self.query.gte.assert_called_once_with(
            "completed_at", "2026-11-30T16:00:00+00:00"
        )
        self.query.lt.assert_called_once_with(
            "completed_at", "2026-12-31T16:00:00+00:00"
        )

    def test_preview_uses_manila_rollover_without_reading_or_writing_rewards(self):
        with patch("app.analytics._count", return_value=20), patch(
            "app.analytics._rows", return_value=[]
        ):
            result = analytics.get_monthly_garden(db_client=self.client, summary=True)

        self.assertEqual(result["stage"], "Bloom")
        self.assertEqual(result["rollover_at"], "2026-12-31T16:00:00+00:00")
        self.assertEqual(
            [call.args[0] for call in self.client.table.call_args_list],
            ["activities", "monthly_goals"],
        )

    def test_stage_boundaries_are_not_rounded(self):
        cases = (
            (0, "Seed"),
            (24, "Seed"),
            (25, "Sprout"),
            (49, "Sprout"),
            (50, "Growing"),
            (74, "Growing"),
            (75, "Budding"),
            (99, "Budding"),
            (100, "Bloom"),
        )
        for completed, stage in cases:
            with self.subTest(completed=completed):
                self.assertEqual(analytics._stage(completed, 100), stage)

    def test_over_goal_progress_is_capped_and_reward_is_idempotent(self):
        reward = {
            "month": "2026-12-01",
            "plant_key": "monthly_bloom",
            "target": 20,
            "completed_count": 20,
        }
        with patch("app.analytics._count", return_value=21), patch(
            "app.analytics._rows",
            side_effect=[[{"target": 20}], [], [reward]],
        ):
            garden = analytics.get_monthly_garden("2026-12", self.client)

        self.query.upsert.assert_called_once_with(
            {
                "month": "2026-12-01",
                "plant_key": "monthly_bloom",
                "target": 20,
                "completed_count": 21,
            },
            on_conflict="user_id,month",
            ignore_duplicates=True,
        )
        self.assertEqual(garden["percentage"], 105)
        self.assertEqual(garden["progress_value"], 20)
        self.assertEqual(garden["remaining"], 0)
        self.assertEqual(garden["stage"], "Bloom")
        self.assertEqual(garden["plants"], [reward])

    def test_goal_is_saved_for_only_the_selected_month(self):
        with patch("app.analytics._count", return_value=1), patch(
            "app.analytics._rows",
            side_effect=[
                [{"month": "2026-11-01", "target": 12}],
                [{"target": 12}],
                [],
            ],
        ):
            garden = analytics.save_monthly_goal("2026-11", 12, self.client)

        self.query.upsert.assert_called_once_with(
            {"month": "2026-11-01", "target": 12},
            on_conflict="user_id,month",
        )
        self.assertEqual(garden["month"], "2026-11")
        self.assertEqual(garden["target"], 12)
        self.assertEqual(garden["current_month"], "2026-12")

    def test_invalid_targets_and_future_months_are_rejected(self):
        for target in (0, -1, 1.5, True, 1001, "20"):
            with self.subTest(target=target):
                with self.assertRaises(analytics.GardenValidationError):
                    analytics.save_monthly_goal("2026-12", target, self.client)

        for month in ("2026-13", "2026-2", "2027-01", "not-a-month"):
            with self.subTest(month=month):
                with self.assertRaises(analytics.GardenValidationError):
                    analytics.get_monthly_garden(month, self.client)


class GardenRouteTests(AuthTestCase):
    def garden_payload(self):
        return {
            "month": "2026-12",
            "current_month": "2026-12",
            "label": "December 2026",
            "completed": 0,
            "target": 20,
            "percentage": 0,
            "progress_value": 0,
            "remaining": 20,
            "stage": "Seed",
            "plants": [],
        }

    def test_garden_page_starts_from_loading_state_not_sample_progress(self):
        self.sign_in()

        response = self.client.get("/adventure")
        page = response.get_data(as_text=True)

        self.assertEqual(response.status_code, 200)
        self.assertIn('data-garden-status role="status"', page)
        self.assertIn('data-garden-error role="alert" hidden', page)
        self.assertIn('name="csrf_token"', page)
        self.assertIn("0 of 20 activities completed.", page)
        self.assertNotIn("12 of 20 activities completed.", page)

    def test_garden_api_requires_sign_in(self):
        response = self.client.get("/api/garden")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login?next=/api/garden", response.headers["Location"])

    @patch("app.analytics.save_monthly_goal")
    def test_save_goal_updates_selected_month(self, save_goal):
        self.sign_in()
        save_goal.return_value = self.garden_payload()

        response = self.client.put(
            "/api/garden/goal",
            json={"month": "2026-12", "target": 20},
            headers={"X-CSRF-Token": self.csrf()},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"ok": True, "garden": self.garden_payload()})
        save_goal.assert_called_once_with("2026-12", 20)

    @patch(
        "app.analytics.save_monthly_goal",
        side_effect=analytics.GardenValidationError("target is invalid"),
    )
    def test_invalid_goal_request_is_rejected(self, save_goal):
        self.sign_in()

        for payload in ({"target": 0}, {"target": 1.5}, {"target": True}):
            with self.subTest(payload=payload):
                response = self.client.put(
                    "/api/garden/goal",
                    json=payload,
                    headers={"X-CSRF-Token": self.csrf()},
                )
                self.assertEqual(response.status_code, 400)
        self.assertEqual(save_goal.call_count, 3)

    @patch("app.analytics.save_monthly_goal")
    def test_unknown_goal_fields_are_rejected(self, save_goal):
        self.sign_in()

        response = self.client.put(
            "/api/garden/goal",
            json={"target": 20, "unexpected": "field"},
            headers={"X-CSRF-Token": self.csrf()},
        )

        self.assertEqual(response.status_code, 400)
        save_goal.assert_not_called()

    @patch("app.analytics.get_monthly_garden")
    def test_get_garden_rejects_repeated_month_parameters(self, get_garden):
        self.sign_in()

        response = self.client.get("/api/garden?month=2026-12&month=2026-11")

        self.assertEqual(response.status_code, 400)
        get_garden.assert_not_called()
