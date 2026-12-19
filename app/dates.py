"""Date and timezone utilities for SideQuest.

Use these helpers for local-day, month, and calendar calculations. Stored
activity dates are local calendar dates, while stored timestamps are UTC-aware
values in PostgreSQL.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Mapping
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from httpx import RequestError
from postgrest.exceptions import APIError

from app import db


DEFAULT_TIMEZONE = db.DEFAULT_TIMEZONE
UTC = timezone.utc
SUNDAY = 6


def resolve_timezone(profile_timezone: str | None = None) -> ZoneInfo:
    """Resolve a valid IANA timezone name, falling back to Asia/Manila."""
    name = profile_timezone.strip() if isinstance(profile_timezone, str) else ""
    if name:
        try:
            return ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return ZoneInfo(DEFAULT_TIMEZONE)


def resolve_profile_timezone(profile: Mapping[str, object] | str | None) -> ZoneInfo:
    """Resolve timezone data from a profile mapping or timezone name."""
    if isinstance(profile, Mapping):
        profile_timezone = profile.get("timezone")
    else:
        profile_timezone = profile
    return resolve_timezone(profile_timezone if isinstance(profile_timezone, str) else None)


def get_profile_timezone(db_client=None) -> ZoneInfo:
    """Resolve the signed-in user's profile timezone through RLS.

    Passing a db_client makes this helper suitable for tests and direct service
    use. Otherwise db.get_db() uses the access token installed for the request.
    Missing profile data and invalid timezone values use Asia/Manila.
    """
    client = db_client
    if client is None:
        client = db.get_db()

    response = client.table("profiles").select("timezone").limit(1).execute()
    rows = getattr(response, "data", None)
    if not rows:
        return resolve_timezone()
    profile = rows[0] if isinstance(rows[0], Mapping) else None
    return resolve_profile_timezone(profile)


def activity_timezone(db_client=None) -> ZoneInfo:
    """Keep activity views and completion available during profile service outages."""
    try:
        return get_profile_timezone(db_client)
    except (RequestError, TimeoutError, ConnectionError, APIError) as error:
        # Only tolerate service failures. Authorization and query errors must propagate.
        if isinstance(error, APIError) and not str(error.code).startswith(
            ("PGRST00", "08", "53", "57", "500", "502", "503", "504")
        ):
            raise
        logging.getLogger(__name__).warning("Profile timezone unavailable (%s)", type(error).__name__)
        return resolve_timezone()


def get_timezone(profile_timezone: str | None = None) -> ZoneInfo:
    """Backwards-friendly alias for resolving a timezone."""
    return resolve_timezone(profile_timezone)


def utc_now() -> datetime:
    """Return the current instant as a timezone-aware UTC datetime."""
    return datetime.now(UTC)


def current_datetime(
    profile_timezone: str | None = None,
    *,
    now: datetime | None = None,
) -> datetime:
    """Return the current instant converted to the requested local timezone."""
    current = now if now is not None else utc_now()
    if current.tzinfo is None or current.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    return current.astimezone(resolve_timezone(profile_timezone))


def current_time(
    profile_timezone: str | None = None,
    *,
    now: datetime | None = None,
) -> time:
    """Return the current local wall-clock time, including timezone offset."""
    local = current_datetime(profile_timezone, now=now)
    return local.time().replace(tzinfo=timezone(local.utcoffset()))


def current_date(
    profile_timezone: str | None = None,
    *,
    now: datetime | None = None,
) -> date:
    """Return the current local calendar date."""
    return current_datetime(profile_timezone, now=now).date()


def parse_iso_date(value: str) -> date:
    """Parse an exact YYYY-MM-DD ISO calendar date."""
    if not isinstance(value, str):
        raise ValueError("Date must be a string in YYYY-MM-DD format")
    text = value.strip()
    if len(text) != 10:
        raise ValueError("Invalid ISO date")
    try:
        parsed = date.fromisoformat(text)
    except ValueError as error:
        raise ValueError("Invalid ISO date") from error
    if parsed.isoformat() != text:
        raise ValueError("Invalid ISO date")
    return parsed


def is_valid_iso_date(value: str) -> bool:
    """Return whether value is a valid exact YYYY-MM-DD date."""
    try:
        parse_iso_date(value)
    except (TypeError, ValueError):
        return False
    return True


def local_day_start(
    local_date: date,
    profile_timezone: str | None = None,
) -> datetime:
    """Return the timezone-aware start of a local calendar day."""
    if not isinstance(local_date, date) or isinstance(local_date, datetime):
        raise TypeError("local_date must be a datetime.date")
    tz = resolve_timezone(profile_timezone)
    return datetime.combine(local_date, time.min, tzinfo=tz)


def local_day_end(
    local_date: date,
    profile_timezone: str | None = None,
) -> datetime:
    """Return the exclusive timezone-aware end of a local calendar day."""
    if not isinstance(local_date, date) or isinstance(local_date, datetime):
        raise TypeError("local_date must be a datetime.date")
    following = local_date + timedelta(days=1)
    return local_day_start(following, profile_timezone)


def local_day_bounds(
    local_date: date,
    profile_timezone: str | None = None,
) -> tuple[datetime, datetime]:
    """Return the half-open [start, end) UTC-query bounds for a local day."""
    return (
        local_day_start(local_date, profile_timezone).astimezone(UTC),
        local_day_end(local_date, profile_timezone).astimezone(UTC),
    )


def month_start(year: int, month: int | None = None) -> date:
    """Return the first day of a month.

    Accept either (year, month) or a date as the first argument.
    """
    if isinstance(year, date) and not isinstance(year, datetime) and month is None:
        return date(year.year, year.month, 1)
    if not isinstance(year, int) or isinstance(year, bool):
        raise TypeError("year must be an integer")
    if not isinstance(month, int) or isinstance(month, bool):
        raise TypeError("month must be an integer")
    return date(year, month, 1)


def month_end(year: int, month: int | None = None) -> date:
    """Return the final calendar date of a month."""
    first = month_start(year, month)
    if first.month == 12:
        return date(first.year, 12, 31)
    return date(first.year, first.month + 1, 1) - timedelta(days=1)


def month_bounds(
    year: int,
    month: int | None = None,
    profile_timezone: str | None = None,
) -> tuple[datetime, datetime]:
    """Return half-open [start, end) timezone-aware UTC bounds for a month."""
    first = month_start(year, month)
    if first.month == 12:
        following = date(first.year + 1, 1, 1)
    else:
        following = date(first.year, first.month + 1, 1)
    tz = resolve_timezone(profile_timezone)
    start = datetime.combine(first, time.min, tzinfo=tz).astimezone(UTC)
    end = datetime.combine(following, time.min, tzinfo=tz).astimezone(UTC)
    return start, end


def calendar_grid_range(
    year: int,
    month: int,
    first_weekday: int = SUNDAY,
) -> tuple[date, date]:
    """Return the inclusive start/end dates for a six-week calendar grid.

    first_weekday uses datetime weekday numbering: Monday=0 through Sunday=6.
    """
    if (
        not isinstance(first_weekday, int)
        or isinstance(first_weekday, bool)
        or first_weekday not in range(7)
    ):
        raise ValueError("first_weekday must be between 0 and 6")
    first = month_start(year, month)
    offset = (first.weekday() - first_weekday) % 7
    grid_start = first - timedelta(days=offset)
    grid_end = grid_start + timedelta(days=41)
    return grid_start, grid_end


def calendar_grid_dates(
    year: int,
    month: int,
    first_weekday: int = SUNDAY,
) -> tuple[date, ...]:
    """Return all 42 dates in a six-week calendar grid."""
    grid_start, _ = calendar_grid_range(year, month, first_weekday)
    return tuple(grid_start + timedelta(days=offset) for offset in range(42))


def shift_month(year: int, month: int, offset: int) -> tuple[int, int]:
    """Shift a year/month pair by an integer number of months."""
    if not isinstance(year, int) or isinstance(year, bool):
        raise TypeError("year must be an integer")
    if year not in range(1, 10000):
        raise ValueError("year must be between 1 and 9999")
    if not isinstance(month, int) or isinstance(month, bool):
        raise TypeError("month must be an integer")
    if month not in range(1, 13):
        raise ValueError("month must be between 1 and 12")
    if not isinstance(offset, int) or isinstance(offset, bool):
        raise TypeError("offset must be an integer")
    month_index = year * 12 + (month - 1) + offset
    shifted_year, shifted_month_index = divmod(month_index, 12)
    if shifted_year not in range(1, 10000):
        raise ValueError("shifted year must be between 1 and 9999")
    return shifted_year, shifted_month_index + 1


def convert_datetime(value: datetime, profile_timezone: str | None = None) -> datetime:
    """Convert an aware datetime to the requested timezone."""
    if not isinstance(value, datetime):
        raise TypeError("value must be a datetime")
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("value must be timezone-aware")
    return value.astimezone(resolve_timezone(profile_timezone))
