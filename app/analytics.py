"""Insights and garden calculations for workspace analytics."""

from __future__ import annotations

import re
from collections.abc import Mapping
from datetime import date

from flask import Blueprint, jsonify, request

from app import dates, db
from app.sessions import login_required


bp = Blueprint("analytics", __name__, url_prefix="/api/garden")
DEFAULT_MONTHLY_TARGET = db.DEFAULT_MONTHLY_TARGET
MAX_MONTHLY_TARGET = 1000
PLANT_KEY = "monthly_bloom"
MONTH_PATTERN = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


class GardenError(RuntimeError):
    """Base error for monthly goal operations."""


class GardenValidationError(GardenError, ValueError):
    """Raised when a requested month or goal target is invalid."""


class GardenDatabaseError(GardenError):
    """Raised when a monthly goal or completion query fails."""


def _client(db_client=None):
    if db_client is not None:
        return db_client
    try:
        return db.get_db()
    except Exception as error:
        raise GardenDatabaseError("Unable to access the garden database.") from error


def _rows(query, operation):
    try:
        response = query.execute()
    except Exception as error:
        raise GardenDatabaseError(f"Unable to {operation} garden data.") from error

    data = getattr(response, "data", None)
    if not isinstance(data, list) or any(not isinstance(row, Mapping) for row in data):
        raise GardenDatabaseError("The garden database returned invalid data.")
    return data


def _count(query):
    try:
        response = query.execute()
    except Exception as error:
        raise GardenDatabaseError("Unable to count monthly completions.") from error

    count = getattr(response, "count", None)
    if not isinstance(count, int) or isinstance(count, bool) or count < 0:
        raise GardenDatabaseError("The monthly completion count is invalid.")
    return count


def _local_month(client):
    try:
        timezone = dates.get_profile_timezone(client)
        today = dates.current_date(timezone.key)
    except Exception as error:
        if isinstance(error, GardenError):
            raise
        raise GardenDatabaseError("Unable to determine the current garden month.") from error
    return date(today.year, today.month, 1), timezone


def _parse_month(value, current_month):
    if value is None:
        return current_month
    if not isinstance(value, str) or not MONTH_PATTERN.fullmatch(value):
        raise GardenValidationError("month must use YYYY-MM format.")
    try:
        selected = date.fromisoformat(f"{value}-01")
    except ValueError as error:
        raise GardenValidationError("month must be a valid calendar month.") from error
    if selected > current_month:
        raise GardenValidationError("Future garden months are not available.")
    return selected


def _target(value):
    if (
        not isinstance(value, int)
        or isinstance(value, bool)
        or not 1 <= value <= MAX_MONTHLY_TARGET
    ):
        raise GardenValidationError(
            f"target must be a whole number from 1 to {MAX_MONTHLY_TARGET}."
        )
    return value


def _stage(completed, target):
    if completed >= target:
        return "Bloom"
    if completed * 4 >= target * 3:
        return "Budding"
    if completed * 2 >= target:
        return "Growing"
    if completed * 4 >= target:
        return "Sprout"
    return "Seed"


def _collection(client):
    return _rows(
        client.table("plant_collection").select(
            "month, plant_key, target, completed_count, earned_at"
        ).order("month", desc=True),
        "load plant collection",
    )


def get_monthly_garden(month=None, db_client=None, *, summary=False):
    """Return one month's goal, completion progress, and earned plants."""
    client = _client(db_client)
    current_month, timezone = _local_month(client)
    selected_month = _parse_month(month, current_month)
    month_key = selected_month.isoformat()
    start, end = dates.month_bounds(
        selected_month.year, selected_month.month, timezone.key
    )

    completed = _count(
        client.table("activities")
        .select("id", count="exact", head=True)
        .eq("status", "completed")
        .gte("completed_at", start.isoformat())
        .lt("completed_at", end.isoformat()),
    )
    goals = _rows(
        client.table("monthly_goals")
        .select("target")
        .eq("month", month_key)
        .limit(1),
        "load monthly goal",
    )
    target = goals[0].get("target", DEFAULT_MONTHLY_TARGET) if goals else DEFAULT_MONTHLY_TARGET
    target = _target(target)
    if not summary and completed >= target:
        _rows(
            client.table("plant_collection").upsert(
                {
                    "month": month_key,
                    "plant_key": PLANT_KEY,
                    "target": target,
                    "completed_count": completed,
                },
                on_conflict="user_id,month",
                ignore_duplicates=True,
            ),
            "save monthly reward",
        )

    # Overview needs progress only. Reading the preview must not award plants.
    plants = [] if summary else _collection(client)
    _, rollover = dates.month_bounds(current_month.year, current_month.month, timezone.key)
    percentage = completed * 100 / target
    return {
        "month": month_key[:7],
        "rollover_at": rollover.isoformat(),
        "current_month": current_month.strftime("%Y-%m"),
        "label": selected_month.strftime("%B %Y"),
        "completed": completed,
        "target": target,
        "percentage": percentage,
        "progress_value": min(completed, target),
        "remaining": max(target - completed, 0),
        "stage": _stage(completed, target),
        "plants": plants,
    }


def save_monthly_goal(month, target, db_client=None):
    """Save a positive whole-number target for one non-future month."""
    client = _client(db_client)
    current_month, _timezone = _local_month(client)
    selected_month = _parse_month(month, current_month)
    target = _target(target)
    _rows(
        client.table("monthly_goals").upsert(
            {"month": selected_month.isoformat(), "target": target},
            on_conflict="user_id,month",
        ).select("month, target"),
        "save monthly goal",
    )
    return get_monthly_garden(selected_month.strftime("%Y-%m"), client)


def _error(error, status):
    return jsonify({"ok": False, "error": str(error)}), status


@bp.get("")
@login_required
def monthly_garden_route():
    if set(request.args) - {"month"} or len(request.args.getlist("month")) > 1:
        return _error(GardenValidationError("Only one month may be requested."), 400)
    try:
        garden = get_monthly_garden(request.args.get("month"))
    except GardenValidationError as error:
        return _error(error, 400)
    except GardenDatabaseError:
        return _error("The garden data could not be loaded.", 500)
    return jsonify({"ok": True, "garden": garden})


@bp.get("/summary")
@login_required
def monthly_summary_route():
    try:
        garden = get_monthly_garden(summary=True)
    except GardenDatabaseError:
        return _error("The monthly goal could not be loaded.", 500)
    return jsonify({"ok": True, "garden": garden})


@bp.put("/goal")
@login_required
def save_monthly_goal_route():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return _error(GardenValidationError("A JSON object is required."), 400)
    if set(payload) - {"month", "target"} or "target" not in payload:
        return _error(
            GardenValidationError("Only month and target may be supplied."),
            400,
        )
    try:
        garden = save_monthly_goal(payload.get("month"), payload["target"])
    except GardenValidationError as error:
        return _error(error, 400)
    except GardenDatabaseError:
        return _error("The monthly goal could not be saved.", 500)
    return jsonify({"ok": True, "garden": garden})
