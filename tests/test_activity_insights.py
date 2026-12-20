import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from app import activity_insights as insights
from tests.test_auth import AuthTestCase


class InsightsQuery:
    def __init__(self, client):
        self.client = client
        self.filters = {}
        self.lower = None
        self.upper = None
        self.page = (0, insights.PAGE_SIZE - 1)
        self.head = False

    def select(self, _columns, *, count=None, head=False):
        self.head = head
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def gte(self, key, value):
        if key == "completed_at":
            self.lower = value
        return self

    def lt(self, key, value):
        if key == "completed_at":
            self.upper = value
        return self

    def order(self, _key):
        return self

    def range(self, start, end):
        self.page = (start, end)
        return self

    def execute(self):
        rows = self.client.activities
        for key, value in self.filters.items():
            rows = [row for row in rows if row.get(key) == value]
        if self.lower is not None:
            rows = [
                row
                for row in rows
                if row.get("completed_at") is not None
                and self.lower <= row["completed_at"] < self.upper
            ]
        if self.head:
            return SimpleNamespace(count=len(rows), data=None)
        start, end = self.page
        return SimpleNamespace(data=rows[start : end + 1])


class ProfileCountsQuery:
    """Model filtered PostgREST activity counts embedded in the owner profile."""

    def __init__(self, client):
        self.client = client

    def select(self, columns):
        self.queries = {
            field.split(":")[0]: InsightsQuery(self.client).select("id", head=True)
            for field in columns.split(",") if field.endswith(":activities(count)")
        }
        return self

    def _filter(self, method, key, value):
        alias, field = key.split(".")
        getattr(self.queries[alias], method)(field, value)
        return self

    def eq(self, key, value):
        return self._filter("eq", key, value)

    def gte(self, key, value):
        return self._filter("gte", key, value)

    def lt(self, key, value):
        return self._filter("lt", key, value)

    def limit(self, size):
        return self

    def execute(self):
        return SimpleNamespace(data=[{
            alias: [{"count": query.execute().count}]
            for alias, query in self.queries.items()
        }])


class InsightsClient:
    def __init__(self, activities):
        self.activities = activities

    def table(self, name):
        if name == "profiles":
            return ProfileCountsQuery(self)
        if name != "activities":
            raise AssertionError(f"Unexpected table: {name}")
        return InsightsQuery(self)


class MonthlySeriesTests(unittest.TestCase):
    def test_completion_timestamps_use_local_month_weekday_and_active_day(self):
        zone = ZoneInfo("Asia/Manila")
        timestamps = [
            datetime(2026, 11, 30, 16, 30, tzinfo=timezone.utc),
            datetime(2026, 12, 1, 1, 0, tzinfo=timezone.utc),
            datetime(2026, 12, 7, 16, 0, tzinfo=timezone.utc),
        ]

        result = insights._monthly_series(timestamps, date(2026, 12, 1), zone)

        self.assertEqual(result["weekly"][0]["label"], "Dec 1–6")
        self.assertEqual(result["weekly"][0]["count"], 2)
        self.assertEqual(result["weekly"][1]["count"], 1)
        self.assertEqual(result["weekdays"][1], {"label": "Tue", "count": 3})
        self.assertEqual(result["weekdays"][0], {"label": "Mon", "count": 0})
        self.assertEqual(result["active_days"], 2)

    def test_completion_percentage_boundaries(self):
        for done, total, expected in [
            (0, 0, 0), (3, 5, 60), (2, 3, 66.7), (8, 13, 61.5),
            (1999, 2000, 99.9), (2499, 2500, 99.9), (2500, 2500, 100),
        ]:
            with self.subTest(done=done, total=total):
                self.assertEqual(insights._percentage(done, total), expected)

    def test_rates_are_zero_when_there_are_no_activities(self):
        self.assertEqual(insights._percentage(0, 0), 0)
        self.assertEqual(insights._percentage(1, 0), 0)


class ActivityInsightsServiceTests(unittest.TestCase):
    def setUp(self):
        self.activities = [
            {
                "status": "completed",
                "category": "academics",
                "completed_at": "2026-10-31T16:30:00+00:00",
            },
            {
                "status": "completed",
                "category": "sidequests",
                "completed_at": "2026-12-01T01:00:00+00:00",
            },
            {
                "status": "completed",
                "category": "academics",
                "completed_at": "2026-12-07T16:00:00+00:00",
            },
            {
                "status": "scheduled",
                "category": "academics",
                "completed_at": None,
            },
            {
                "status": "in_progress",
                "category": "extracurriculars",
                "completed_at": None,
            },
        ]
        self.client = InsightsClient(self.activities)
        self.timezone_patch = patch(
            "app.activity_insights.dates.get_profile_timezone",
            return_value=ZoneInfo("Asia/Manila"),
        )
        self.today_patch = patch(
            "app.activity_insights.dates.current_date",
            return_value=date(2026, 12, 20),
        )
        self.timezone_patch.start()
        self.today_patch.start()
        self.addCleanup(self.timezone_patch.stop)
        self.addCleanup(self.today_patch.stop)

    def test_insights_calculate_status_rates_categories_and_month_stats(self):
        result = insights.get_activity_insights("2026-12", self.client)

        self.assertEqual(
            result["totals"],
            {
                "total": 5,
                "completed": 3,
                "scheduled": 1,
                "in_progress": 1,
                "completion_rate": 60,
            },
        )
        self.assertEqual(
            result["categories"],
            [
                {
                    "key": "academics",
                    "label": "Academics",
                    "total": 3,
                    "completed": 2,
                    "rate": 66.7,
                },
                {
                    "key": "extracurriculars",
                    "label": "Extracurriculars",
                    "total": 1,
                    "completed": 0,
                    "rate": 0,
                },
                {
                    "key": "sidequests",
                    "label": "Sidequests",
                    "total": 1,
                    "completed": 1,
                    "rate": 100,
                },
            ],
        )
        self.assertEqual(result["monthly"]["completed"], 2)
        self.assertEqual(result["monthly"]["previous_completed"], 1)
        self.assertEqual(result["monthly"]["change_percent"], 100)
        self.assertEqual(result["monthly"]["active_days"], 2)
        self.assertEqual(result["weekly"][0]["count"], 1)

    def test_large_pages_keep_growth_uncapped_and_completion_below_100(self):
        self.client.activities = [self.activities[0]] + [self.activities[2]] * 2498 + [self.activities[3]]
        result = insights.get_activity_insights("2026-12", self.client)
        self.assertEqual(result["totals"]["completion_rate"], 99.9)
        self.assertEqual(result["categories"][0]["rate"], 99.9)
        self.assertEqual(result["monthly"]["completed"], 2498)
        self.assertEqual(result["monthly"]["change_percent"], 249700)
        self.assertEqual(result["monthly"]["previous_label"], "November 2026")

    def test_missing_embedded_counts_fail_instead_of_reporting_zero(self):
        with patch.object(ProfileCountsQuery, "execute", return_value=SimpleNamespace(data=[{}])):
            with self.assertRaises(insights.InsightsDatabaseError):
                insights.get_activity_insights("2026-12", self.client)

    def test_empty_activity_set_returns_zero_rates_and_monthly_counts(self):
        self.client.activities = []

        result = insights.get_activity_insights("2026-12", self.client)

        self.assertEqual(result["totals"]["total"], 0)
        self.assertEqual(result["totals"]["completion_rate"], 0)
        self.assertEqual([item["rate"] for item in result["categories"]], [0, 0, 0])
        self.assertEqual(result["monthly"]["completed"], 0)
        self.assertEqual(result["monthly"]["active_days"], 0)
        self.assertEqual(sum(item["count"] for item in result["weekly"]), 0)

    def test_rejects_invalid_future_or_repeated_month_values(self):
        for month in ("2026-2", "2026-13", "2027-01", "not-a-month"):
            with self.subTest(month=month):
                with self.assertRaises(insights.InsightsValidationError):
                    insights.get_activity_insights(month, self.client)


class ActivityInsightsRouteTests(AuthTestCase):
    def test_garden_page_loads_live_insights_without_demo_figures(self):
        self.sign_in()

        response = self.client.get("/adventure")
        page = response.get_data(as_text=True)

        self.assertEqual(response.status_code, 200)
        self.assertIn("js/insights.js", page)
        self.assertIn('data-insights-root', page)
        self.assertIn('data-insight-total>—</dd>', page)
        self.assertNotIn("November 2026 · Manila time", page)
        self.assertNotIn("12 of 16 due activities completed", page)

    def test_insights_api_requires_sign_in(self):
        response = self.client.get("/api/insights")

        self.assertEqual(response.status_code, 302)
        self.assertIn("/login?next=/api/insights", response.headers["Location"])

    @patch("app.activity_insights.get_activity_insights")
    def test_insights_api_returns_requested_month(self, get_insights):
        self.sign_in()
        get_insights.return_value = {"month": "2026-12", "totals": {"total": 0}}

        response = self.client.get("/api/insights?month=2026-12")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.get_json(),
            {"ok": True, "insights": {"month": "2026-12", "totals": {"total": 0}}},
        )
        get_insights.assert_called_once_with("2026-12")

    @patch("app.activity_insights.get_activity_insights")
    def test_insights_api_rejects_repeated_and_unknown_parameters(self, get_insights):
        self.sign_in()

        for query in ("month=2026-12&month=2026-11", "unexpected=value"):
            with self.subTest(query=query):
                response = self.client.get(f"/api/insights?{query}")
                self.assertEqual(response.status_code, 400)
        get_insights.assert_not_called()
