"""User-scoped activity insight calculations and API."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta
from typing import Mapping

from flask import Blueprint, jsonify, request

from app import dates, db
from app.sessions import login_required


bp = Blueprint("activity_insights", __name__, url_prefix="/api/insights")
PAGE_SIZE = 500
CATEGORY_LABELS = {
    "academics": "Academics",
    "extracurriculars": "Extracurriculars",
    "sidequests": "Sidequests",
}
WEEKDAY_LABELS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


class InsightsError(RuntimeError):
    """Base error for activity insight operations."""


class InsightsValidationError(InsightsError, ValueError):
    """Raised when an insights month is invalid."""


class InsightsDatabaseError(InsightsError):
    """Raised when activity insight data cannot be retrieved."""


def _client(db_client=None):
    if db_client is not None:
        return db_client
    try:
        return db.get_db()
    except Exception as error:
        raise InsightsDatabaseError("Unable to access the insights database.") from error


def _activity_counts(client, previous_start, previous_end):
    """Embed filtered counts through the authenticated profile's activities FK."""
    filters = {status: {"status": status} for status in ("completed", "scheduled", "in_progress")}
    for category in CATEGORY_LABELS:
        filters[category] = {"category": category}
        filters[f"{category}_done"] = {"category": category, "status": "completed"}
    filters["previous"] = {"status": "completed"}

    # Each alias returns only [{count: n}], including for empty categories.
    columns = ",".join(f"{alias}:activities(count)" for alias in filters)
    try:
        query = client.table("profiles").select(columns)
        for alias, conditions in filters.items():
            for field, value in conditions.items():
                query = query.eq(f"{alias}.{field}", value)
        rows = (
            query.gte("previous.completed_at", previous_start.isoformat())
            .lt("previous.completed_at", previous_end.isoformat())
            .limit(1)
            .execute().data
        )
        counts = {alias: rows[0][alias][0]["count"] for alias in filters}
    except Exception as error:
        raise InsightsDatabaseError("Unable to count activities for insights.") from error
    if any(type(value) is not int or value < 0 for value in counts.values()):
        raise InsightsDatabaseError("The activity counts returned invalid data.")
    return counts


def _completed_timestamps(client, start, end):
    timestamps = []
    offset = 0
    while True:
        query = (
            client.table("activities")
            .select("completed_at")
            .eq("status", "completed")
            .gte("completed_at", start.isoformat())
            .lt("completed_at", end.isoformat())
            .order("completed_at")
            .order("id")
            .range(offset, offset + PAGE_SIZE - 1)
        )
        try:
            response = query.execute()
        except Exception as error:
            raise InsightsDatabaseError(
                "Unable to load monthly completion history."
            ) from error
        rows = getattr(response, "data", None)
        if not isinstance(rows, list) or any(
            not isinstance(row, Mapping) for row in rows
        ):
            raise InsightsDatabaseError(
                "Monthly completion history returned invalid data."
            )

        for row in rows:
            value = row.get("completed_at")
            if not isinstance(value, str):
                raise InsightsDatabaseError("A completion is missing its timestamp.")
            try:
                completed_at = datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError as error:
                raise InsightsDatabaseError(
                    "A completion has an invalid timestamp."
                ) from error
            if completed_at.tzinfo is None or completed_at.utcoffset() is None:
                raise InsightsDatabaseError(
                    "A completion timestamp must include a timezone."
                )
            timestamps.append(completed_at)

        if len(rows) < PAGE_SIZE:
            break
        offset += PAGE_SIZE
    return timestamps


def _parse_month(value, current_month):
    if value is None:
        return current_month
    if not isinstance(value, str) or len(value) != 7:
        raise InsightsValidationError("month must use YYYY-MM format.")
    try:
        parsed = date.fromisoformat(f"{value}-01")
    except ValueError as error:
        raise InsightsValidationError(
            "month must be a valid YYYY-MM month."
        ) from error
    if parsed.strftime("%Y-%m") != value:
        raise InsightsValidationError("month must use YYYY-MM format.")
    if parsed > current_month:
        raise InsightsValidationError("Future activity insights are not available.")
    return parsed


def _percentage(numerator, denominator):
    if not denominator:
        return 0
    if numerator == denominator:
        return 100
    return min(99.9, round(numerator * 100 / denominator, 1))


def _monthly_series(timestamps, selected_month, timezone):
    first = selected_month
    if first.month == 12:
        last = date(first.year + 1, 1, 1) - timedelta(days=1)
    else:
        last = date(first.year, first.month + 1, 1) - timedelta(days=1)

    local_dates = [timestamp.astimezone(timezone).date() for timestamp in timestamps]
    weekly_counts = Counter(
        local_date - timedelta(days=local_date.weekday())
        for local_date in local_dates
    )
    weekly = []
    week_start = first - timedelta(days=first.weekday())
    while week_start <= last:
        visible_start = max(first, week_start)
        visible_end = min(last, week_start + timedelta(days=6))
        if visible_start == visible_end:
            label = f"{visible_start.strftime('%b')} {visible_start.day}"
        else:
            label = (
                f"{visible_start.strftime('%b')} {visible_start.day}–"
                f"{visible_end.day}"
            )
        weekly.append({"label": label, "count": weekly_counts[week_start]})
        week_start += timedelta(days=7)

    weekdays = Counter(local_date.weekday() for local_date in local_dates)
    return {
        "weekly": weekly,
        "weekdays": [
            {"label": label, "count": weekdays[index]}
            for index, label in enumerate(WEEKDAY_LABELS)
        ],
        "active_days": len(set(local_dates)),
    }


def get_activity_insights(month=None, db_client=None):
    """Calculate overall activity rates and completion trends for a local month."""
    client = _client(db_client)
    try:
        timezone = dates.get_profile_timezone(client)
        today = dates.current_date(timezone.key)
    except Exception as error:
        raise InsightsDatabaseError(
            "Unable to determine the insights timezone."
        ) from error

    current_month = date(today.year, today.month, 1)
    selected_month = _parse_month(month, current_month)
    previous_year, previous_number = dates.shift_month(
        selected_month.year, selected_month.month, -1
    )
    previous_month = date(previous_year, previous_number, 1)
    previous_start, previous_end = dates.month_bounds(
        previous_month.year, previous_month.month, timezone.key
    )
    counts = _activity_counts(client, previous_start, previous_end)
    statuses = {key: counts[key] for key in ("completed", "scheduled", "in_progress")}
    total = sum(statuses.values())

    categories = []
    for key, label in CATEGORY_LABELS.items():
        category_total = counts[key]
        category_completed = counts[f"{key}_done"]
        categories.append(
            {
                "key": key,
                "label": label,
                "total": category_total,
                "completed": category_completed,
                "rate": _percentage(category_completed, category_total),
            }
        )

    start, end = dates.month_bounds(
        selected_month.year, selected_month.month, timezone.key
    )
    timestamps = _completed_timestamps(client, start, end)
    previous_count = counts["previous"]
    series = _monthly_series(timestamps, selected_month, timezone)
    completed_this_month = len(timestamps)
    if previous_count:
        change_percent = round(
            (completed_this_month - previous_count) * 100 / previous_count, 1
        )
        change_label = (
            f"{change_percent:+g}% from {previous_month.strftime('%B %Y')}"
        )
    elif completed_this_month:
        change_percent = None
        change_label = (
            f"New completions; none in {previous_month.strftime('%B %Y')}"
        )
    else:
        change_percent = 0
        change_label = (
            f"No completions in {previous_month.strftime('%B %Y')} either"
        )

    return {
        "month": selected_month.strftime("%Y-%m"),
        "month_label": selected_month.strftime("%B %Y"),
        "timezone": timezone.key,
        "totals": {
            "total": total,
            "completed": statuses["completed"],
            "scheduled": statuses["scheduled"],
            "in_progress": statuses["in_progress"],
            "completion_rate": _percentage(statuses["completed"], total),
        },
        "categories": categories,
        "monthly": {
            "completed": completed_this_month,
            "previous_completed": previous_count,
            "previous_label": previous_month.strftime("%B %Y"),
            "change_percent": change_percent,
            "change_label": change_label,
            "active_days": series["active_days"],
        },
        "weekly": series["weekly"],
        "weekdays": series["weekdays"],
    }


def _error(error, status):
    return jsonify({"ok": False, "error": str(error)}), status


@bp.get("")
@login_required
def activity_insights_route():
    if set(request.args) - {"month"} or len(request.args.getlist("month")) > 1:
        return _error(
            InsightsValidationError("Only one month may be requested."), 400
        )
    try:
        insights = get_activity_insights(request.args.get("month"))
    except InsightsValidationError as error:
        return _error(error, 400)
    except InsightsDatabaseError:
        return _error("Activity insights could not be loaded.", 500)
    return jsonify({"ok": True, "insights": insights})
