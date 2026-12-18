import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from app import db
from app import dates


class ProfileTimezoneTests(unittest.TestCase):
    def test_default_timezone_is_asia_manila(self):
        self.assertEqual(str(dates.resolve_timezone()), "Asia/Manila")

    def test_valid_profile_timezone_is_resolved(self):
        self.assertEqual(str(dates.resolve_timezone("America/New_York")), "America/New_York")

    def test_invalid_profile_timezone_falls_back(self):
        self.assertEqual(str(dates.resolve_timezone("Not/AZone")), "Asia/Manila")

    def test_profile_mapping_uses_timezone_field(self):
        zone = dates.resolve_profile_timezone({"timezone": "Europe/London"})
        self.assertEqual(str(zone), "Europe/London")

    def test_profile_timezone_missing_mapping_falls_back(self):
        zone = dates.resolve_profile_timezone({"timezone": None})
        self.assertEqual(str(zone), "Asia/Manila")

    def test_signed_in_profile_timezone_is_read_through_supplied_client(self):
        client = MagicMock()
        table = client.table.return_value
        table.select.return_value.limit.return_value.execute.return_value = SimpleNamespace(
            data=[{"timezone": "America/Los_Angeles"}]
        )

        zone = dates.get_profile_timezone(client)

        client.table.assert_called_once_with("profiles")
        table.select.assert_called_once_with("timezone")
        self.assertEqual(str(zone), "America/Los_Angeles")

    def test_signed_in_profile_timezone_propagates_database_errors(self):
        client = MagicMock()
        table = client.table.return_value
        table.select.return_value.limit.return_value.execute.side_effect = RuntimeError(
            "database unavailable"
        )

        with self.assertRaisesRegex(RuntimeError, "database unavailable"):
            dates.get_profile_timezone(client)

    def test_signed_in_profile_without_timezone_falls_back(self):
        client = MagicMock()
        table = client.table.return_value
        table.select.return_value.limit.return_value.execute.return_value = SimpleNamespace(
            data=[]
        )
        self.assertEqual(str(dates.get_profile_timezone(client)), "Asia/Manila")

    def test_get_profile_timezone_uses_signed_in_db_client(self):
        client = MagicMock()
        table = client.table.return_value
        table.select.return_value.limit.return_value.execute.return_value = SimpleNamespace(
            data=[{"timezone": "Asia/Tokyo"}]
        )
        with patch("app.db.get_db", return_value=client):
            zone = dates.get_profile_timezone()
        self.assertEqual(str(zone), "Asia/Tokyo")


class CurrentDateTests(unittest.TestCase):
    def test_current_date_is_converted_to_manila(self):
        instant = datetime(2026, 12, 31, 18, 30, tzinfo=timezone.utc)
        self.assertEqual(dates.current_date("Asia/Manila", now=instant), dates.parse_iso_date("2027-01-01"))

    def test_current_datetime_returns_aware_datetime(self):
        instant = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)
        local = dates.current_datetime("Asia/Manila", now=instant)
        self.assertEqual(local.tzinfo.key, "Asia/Manila")
        self.assertEqual(local.isoformat(), "2026-06-01T20:00:00+08:00")

    def test_current_time_is_timezone_aware(self):
        instant = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)
        local_time = dates.current_time("Asia/Manila", now=instant)
        self.assertEqual(local_time.isoformat(), "20:00:00+08:00")

    def test_naive_now_is_rejected(self):
        with self.assertRaises(ValueError):
            dates.current_datetime("Asia/Manila", now=datetime(2026, 1, 1, 12))


class IsoDateTests(unittest.TestCase):
    def test_parse_iso_date(self):
        self.assertEqual(dates.parse_iso_date("2024-02-29"), datetime(2024, 2, 29).date())

    def test_invalid_iso_dates(self):
        for value in ("2023-02-29", "2026-13-01", "2026-2-01", "12/31/2026", "", None):
            with self.subTest(value=value):
                self.assertFalse(dates.is_valid_iso_date(value))
                with self.assertRaises(ValueError):
                    dates.parse_iso_date(value)


class DayAndMonthBoundaryTests(unittest.TestCase):
    def test_manila_day_bounds_are_utc_aware(self):
        start, end = dates.local_day_bounds(dates.parse_iso_date("2026-12-18"), "Asia/Manila")
        self.assertTrue(start.tzinfo is not None)
        self.assertTrue(end.tzinfo is not None)
        self.assertEqual(start.isoformat(), "2026-12-17T16:00:00+00:00")
        self.assertEqual(end.isoformat(), "2026-12-18T16:00:00+00:00")

    def test_manila_day_end_is_next_midnight_exclusive(self):
        day = dates.parse_iso_date("2026-12-18")
        start = dates.local_day_start(day, "Asia/Manila")
        end = dates.local_day_end(day, "Asia/Manila")
        self.assertEqual(start.isoformat(), "2026-12-18T00:00:00+08:00")
        self.assertEqual(end.isoformat(), "2026-12-19T00:00:00+08:00")

    def test_leap_year_month_end(self):
        self.assertEqual(dates.month_end(2024, 2), dates.parse_iso_date("2024-02-29"))
        self.assertEqual(dates.month_end(2023, 2), dates.parse_iso_date("2023-02-28"))

    def test_month_transition_end_and_shift(self):
        self.assertEqual(dates.month_end(2026, 12), dates.parse_iso_date("2026-12-31"))
        self.assertEqual(dates.shift_month(2026, 12, 1), (2027, 1))
        self.assertEqual(dates.shift_month(2026, 1, -1), (2025, 12))

    def test_month_start_accepts_date(self):
        self.assertEqual(dates.month_start(datetime(2026, 5, 20).date()), dates.parse_iso_date("2026-05-01"))

    def test_month_bounds_cross_year(self):
        start, end = dates.month_bounds(2026, 12, "Asia/Manila")
        self.assertEqual(start.isoformat(), "2026-11-30T16:00:00+00:00")
        self.assertEqual(end.isoformat(), "2026-12-31T16:00:00+00:00")

    def test_calendar_grid_range_crosses_month_and_year(self):
        start, end = dates.calendar_grid_range(2027, 1)
        self.assertEqual(start, dates.parse_iso_date("2026-12-27"))
        self.assertEqual(end, dates.parse_iso_date("2027-02-06"))
        self.assertEqual(len(dates.calendar_grid_dates(2027, 1)), 42)

    def test_calendar_grid_rejects_invalid_first_weekday(self):
        for value in (True, "0", None, 1.0, -1, 7):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    dates.calendar_grid_range(2026, 1, value)

    def test_shift_month_rejects_invalid_year_month_and_offset(self):
        with self.assertRaises(TypeError):
            dates.shift_month(True, 1, 0)
        for year in (0, 10000):
            with self.subTest(year=year):
                with self.assertRaises(ValueError):
                    dates.shift_month(year, 1, 0)
        with self.assertRaises(TypeError):
            dates.shift_month(2026, True, 0)
        with self.assertRaises(TypeError):
            dates.shift_month(2026, "1", 0)
        for month in (0, 13):
            with self.subTest(month=month):
                with self.assertRaises(ValueError):
                    dates.shift_month(2026, month, 0)
        with self.assertRaises(TypeError):
            dates.shift_month(2026, 1, True)


class TimezoneConversionTests(unittest.TestCase):
    def test_convert_datetime_between_timezones(self):
        instant = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
        manila = dates.convert_datetime(instant, "Asia/Manila")
        self.assertEqual(manila.isoformat(), "2026-01-01T20:00:00+08:00")

    def test_naive_datetime_conversion_is_rejected(self):
        with self.assertRaises(ValueError):
            dates.convert_datetime(datetime(2026, 1, 1, 12), "Asia/Manila")

    def test_local_day_bounds_spring_forward_is_23_hours(self):
        start, end = dates.local_day_bounds(
            dates.parse_iso_date("2026-03-08"),
            "America/New_York",
        )
        duration = end - start
        self.assertEqual(duration.total_seconds(), 23 * 60 * 60)

    def test_local_day_bounds_fall_back_is_25_hours(self):
        start, end = dates.local_day_bounds(
            dates.parse_iso_date("2026-11-01"),
            "America/New_York",
        )
        duration = end - start
        self.assertEqual(duration.total_seconds(), 25 * 60 * 60)

    def test_dst_spring_forward_is_handled(self):
        zone = dates.resolve_timezone("America/New_York")
        before = datetime(2026, 3, 7, 12, 0, tzinfo=timezone.utc)
        after = datetime(2026, 3, 9, 12, 0, tzinfo=timezone.utc)
        self.assertEqual(before.astimezone(zone).utcoffset().total_seconds(), -5 * 3600)
        self.assertEqual(after.astimezone(zone).utcoffset().total_seconds(), -4 * 3600)

    def test_dst_fall_back_is_handled(self):
        zone = dates.resolve_timezone("America/New_York")
        before = datetime(2026, 10, 31, 12, 0, tzinfo=timezone.utc)
        after = datetime(2026, 11, 2, 12, 0, tzinfo=timezone.utc)
        self.assertEqual(before.astimezone(zone).utcoffset().total_seconds(), -4 * 3600)
        self.assertEqual(after.astimezone(zone).utcoffset().total_seconds(), -5 * 3600)


if __name__ == "__main__":
    unittest.main()
    