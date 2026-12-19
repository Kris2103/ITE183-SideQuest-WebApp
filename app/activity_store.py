"""User-scoped activity persistence services."""

from __future__ import annotations

from datetime import time
from typing import Iterable, Mapping
from uuid import UUID

from app import db
from app import dates


ACTIVITY_TABLE = "activities"

CREATE_FIELDS = frozenset(
    {
        "title",
        "category",
        "description",
        "scheduled_date",
        "scheduled_time",
        "difficulty",
        "notes",
        "status",
    }
)
UPDATE_FIELDS = CREATE_FIELDS
OWNERSHIP_FIELDS = frozenset(
    {
        "id",
        "user_id",
        "previous_status",
        "completed_at",
        "created_at",
        "updated_at",
    }
)


class ActivityStoreError(RuntimeError):
    """Base error raised by activity persistence operations."""


class ActivityValidationError(ActivityStoreError, ValueError):
    """Raised when activity input is invalid."""


class ActivityNotFoundError(ActivityStoreError):
    """Raised when no owned activity matches an operation."""


class ActivityConflictError(ActivityStoreError):
    """Raised when an activity changed during a state transition."""


class ActivityDatabaseError(ActivityStoreError):
    """Raised when the database cannot complete an activity operation."""


def _get_client(db_client=None):
    if db_client is not None:
        return db_client
    try:
        return db.get_db()
    except Exception as error:
        raise ActivityDatabaseError("Unable to access the activity database.") from error


def _validate_activity_id(activity_id: str) -> str:
    if not isinstance(activity_id, str) or not activity_id.strip():
        raise ActivityValidationError("Activity ID is required.")
    try:
        return str(UUID(activity_id.strip()))
    except (ValueError, AttributeError) as error:
        raise ActivityValidationError("Activity ID must be a valid UUID.") from error


def _validate_text(
    payload: Mapping[str, object],
    field: str,
    *,
    max_length: int,
    required: bool = False,
    default: str = "",
) -> str:
    value = payload.get(field, default)
    if value is None:
        if required:
            raise ActivityValidationError(f"{field} is required.")
        value = ""
    if not isinstance(value, str):
        raise ActivityValidationError(f"{field} must be a string.")
    value = value.strip()
    if required and not value:
        raise ActivityValidationError(f"{field} is required.")
    if len(value) > max_length:
        raise ActivityValidationError(
            f"{field} must be {max_length} characters or fewer."
        )
    return value


def _validate_scheduled_time(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, time):
        if value.tzinfo is not None:
            raise ActivityValidationError("scheduled_time must not contain a timezone.")
        return value.isoformat(timespec="seconds")
    if not isinstance(value, str):
        raise ActivityValidationError("scheduled_time must be a time or ISO time string.")

    text = value.strip()
    if not text:
        return None
    try:
        parsed = time.fromisoformat(text)
    except ValueError as error:
        raise ActivityValidationError("scheduled_time must be a valid ISO time.") from error
    if parsed.tzinfo is not None:
        raise ActivityValidationError("scheduled_time must not contain a timezone.")
    return parsed.isoformat(timespec="seconds")


def _validate_payload(
    payload: Mapping[str, object],
    *,
    creating: bool,
    replacing: bool = False,
) -> dict[str, object]:
    if not isinstance(payload, Mapping):
        raise ActivityValidationError("Activity data must be an object.")

    supplied = set(payload)
    ownership = supplied & OWNERSHIP_FIELDS
    if ownership:
        fields = ", ".join(sorted(ownership))
        raise ActivityValidationError(f"Ownership and read-only fields cannot be changed: {fields}.")

    unknown = supplied - CREATE_FIELDS
    if unknown:
        fields = ", ".join(sorted(unknown))
        raise ActivityValidationError(f"Unknown activity fields: {fields}.")

    if creating or replacing:
        required_fields = {"title", "category", "scheduled_date"}
        if replacing:
            required_fields |= {"difficulty", "status"}
        missing = required_fields - supplied
        if missing:
            fields = ", ".join(sorted(missing))
            raise ActivityValidationError(f"Missing required activity fields: {fields}.")
        title = _validate_text(payload, "title", max_length=100, required=True)
        category = _validate_text(payload, "category", max_length=50, required=True)
        scheduled_date = _validate_text(
            payload,
            "scheduled_date",
            max_length=10,
            required=True,
        )
        difficulty = _validate_text(
            payload,
            "difficulty",
            max_length=20,
            required=replacing,
            default="medium",
        )
        status = _validate_text(
            payload,
            "status",
            max_length=20,
            required=replacing,
            default="scheduled",
        )
    else:
        title = (
            _validate_text(payload, "title", max_length=100, required=True)
            if "title" in payload
            else None
        )
        category = (
            _validate_text(payload, "category", max_length=50, required=True)
            if "category" in payload
            else None
        )
        scheduled_date = (
            _validate_text(
                payload,
                "scheduled_date",
                max_length=10,
                required=True,
            )
            if "scheduled_date" in payload
            else None
        )
        difficulty = (
            _validate_text(payload, "difficulty", max_length=20)
            if "difficulty" in payload
            else None
        )
        status = (
            _validate_text(payload, "status", max_length=20)
            if "status" in payload
            else None
        )

    if category is not None and category not in db.ACTIVITY_CATEGORIES:
        raise ActivityValidationError("Invalid activity category.")
    if difficulty is not None and difficulty not in db.ACTIVITY_DIFFICULTIES:
        raise ActivityValidationError("Invalid activity difficulty.")
    if status is not None:
        if status not in db.ACTIVE_STATUSES:
            raise ActivityValidationError(
                "Only scheduled or in_progress status can be set here."
            )
    if scheduled_date is not None and not dates.is_valid_iso_date(scheduled_date):
        raise ActivityValidationError("scheduled_date must be a valid YYYY-MM-DD date.")

    description = (
        _validate_text(payload, "description", max_length=1000)
        if "description" in payload
        else ("" if creating or replacing else None)
    )
    notes = (
        _validate_text(payload, "notes", max_length=2000)
        if "notes" in payload
        else ("" if creating or replacing else None)
    )
    scheduled_time = (
        _validate_scheduled_time(payload["scheduled_time"])
        if "scheduled_time" in payload
        else (None if creating or replacing else None)
    )

    result: dict[str, object] = {}
    if title is not None:
        result["title"] = title
    if category is not None:
        result["category"] = category
    if scheduled_date is not None:
        result["scheduled_date"] = scheduled_date
    if difficulty is not None:
        result["difficulty"] = difficulty
    if status is not None:
        result["status"] = status
    if description is not None:
        result["description"] = description
    if notes is not None:
        result["notes"] = notes
    if "scheduled_time" in payload or replacing:
        result["scheduled_time"] = scheduled_time
    return result


def _execute(operation: str, callback):
    try:
        return callback()
    except ActivityStoreError:
        raise
    except Exception as error:
        raise ActivityDatabaseError(
            f"Unable to {operation} the activity database record."
        ) from error


def _response_data(response):
    if hasattr(response, "data"):
        return response.data
    if isinstance(response, Mapping):
        return response.get("data")
    return None


def _validate_filters(
    search: str | None,
    category: str | None,
    status: str | None,
    date_from: str | None,
    date_to: str | None,
) -> tuple[str | None, str | None, str | None, str | None, str | None]:
    if search is not None:
        if not isinstance(search, str):
            raise ActivityValidationError("q must be a string.")
        search = search.strip()
        if len(search) > 100:
            raise ActivityValidationError("q must be 100 characters or fewer.")
        search = search or None

    if category is not None:
        if not isinstance(category, str):
            raise ActivityValidationError("category must be a string.")
        category = category.strip() or None
        if category is not None and category not in db.ACTIVITY_CATEGORIES:
            raise ActivityValidationError("Invalid activity category filter.")

    if status is not None:
        if not isinstance(status, str):
            raise ActivityValidationError("status must be a string.")
        status = status.strip() or None
        if status is not None and status not in db.ACTIVITY_STATUSES:
            raise ActivityValidationError("Invalid activity status filter.")

    if date_from is not None:
        if not isinstance(date_from, str):
            raise ActivityValidationError("date_from must be a valid YYYY-MM-DD date.")
        date_from = date_from.strip() or None
    if date_to is not None:
        if not isinstance(date_to, str):
            raise ActivityValidationError("date_to must be a valid YYYY-MM-DD date.")
        date_to = date_to.strip() or None
    for name, value in (("date_from", date_from), ("date_to", date_to)):
        if value is not None and not dates.is_valid_iso_date(value):
            raise ActivityValidationError(f"{name} must be a valid YYYY-MM-DD date.")

    if date_from and date_to and dates.parse_iso_date(date_from) > dates.parse_iso_date(date_to):
        raise ActivityValidationError("date_from cannot be later than date_to.")

    return search, category, status, date_from, date_to


def list_activities(
    db_client=None,
    *,
    search: str | None = None,
    category: str | None = None,
    status: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    """List visible activities through RLS, applying any supplied filters."""
    search, category, status, date_from, date_to = _validate_filters(
        search, category, status, date_from, date_to
    )
    client = _get_client(db_client)

    def query():
        request = client.table(ACTIVITY_TABLE).select("*")
        if search:
            literal_search = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            request = request.ilike("title", f"%{literal_search}%")
        if category:
            request = request.eq("category", category)
        if status:
            request = request.eq("status", status)
        if date_from:
            request = request.gte("scheduled_date", date_from)
        if date_to:
            request = request.lte("scheduled_date", date_to)
        return (
            request.order("scheduled_date", desc=False)
            .order("scheduled_time", desc=False)
            .execute()
        )

    response = _execute("list", query)
    data = _response_data(response)
    if data is None:
        raise ActivityDatabaseError("The activity list returned no response data.")
    if not isinstance(data, list):
        raise ActivityDatabaseError("The activity list returned invalid data.")
    return data


def get_activity(activity_id: str, db_client=None) -> dict:
    """Retrieve one activity visible to the signed-in user."""
    activity_id = _validate_activity_id(activity_id)
    client = _get_client(db_client)

    def query():
        return (
            client.table(ACTIVITY_TABLE)
            .select("*")
            .eq("id", activity_id)
            .limit(1)
            .execute()
        )

    response = _execute("retrieve", query)
    data = _response_data(response)
    if not isinstance(data, list):
        raise ActivityDatabaseError("The activity response returned invalid data.")
    if not data:
        raise ActivityNotFoundError("Activity not found.")
    if not isinstance(data[0], dict):
        raise ActivityDatabaseError("The activity response returned invalid data.")
    return data[0]


def create_activity(payload: Mapping[str, object], db_client=None) -> dict:
    """Create an owned activity; the database sets user_id from auth.uid()."""
    if not isinstance(payload, Mapping):
        raise ActivityValidationError("Activity data must be an object.")
    validated = _validate_payload(payload, creating=True)
    client = _get_client(db_client)

    def query():
        return (
            client.table(ACTIVITY_TABLE)
            .insert(validated)
            .select("*")
            .execute()
        )

    response = _execute("create", query)
    data = _response_data(response)
    if not isinstance(data, list) or not data or not isinstance(data[0], dict):
        raise ActivityDatabaseError("The created activity was not returned.")
    return data[0]


def update_activity(
    activity_id: str,
    payload: Mapping[str, object],
    db_client=None,
    replace: bool = False,
) -> dict:
    """Update editable fields without reopening completed activities."""
    activity_id = _validate_activity_id(activity_id)
    if not isinstance(payload, Mapping):
        raise ActivityValidationError("Activity data must be an object.")
    validated = _validate_payload(payload, creating=False, replacing=replace)
    if not replace and not validated:
        raise ActivityValidationError("At least one activity field is required.")
    client = _get_client(db_client)
    if "status" in validated and get_activity(activity_id, client).get("status") == "completed":
        raise ActivityConflictError("Use the completion Undo operation to change a completed activity.")

    def query():
        return (
            client.table(ACTIVITY_TABLE)
            .update(validated)
            .eq("id", activity_id)
            .select("*")
            .execute()
        )

    response = _execute("update", query)
    data = _response_data(response)
    if not isinstance(data, list):
        raise ActivityDatabaseError("The updated activity response returned invalid data.")
    if not data:
        raise ActivityNotFoundError("Activity not found.")
    if not isinstance(data[0], dict):
        raise ActivityDatabaseError("The updated activity response returned invalid data.")
    return data[0]


def delete_activity(activity_id: str, db_client=None) -> dict:
    """Delete and return one owned activity."""
    activity_id = _validate_activity_id(activity_id)
    client = _get_client(db_client)

    def query():
        return (
            client.table(ACTIVITY_TABLE)
            .delete()
            .eq("id", activity_id)
            .select("*")
            .execute()
        )

    response = _execute("delete", query)
    data = _response_data(response)
    if not isinstance(data, list):
        raise ActivityDatabaseError("The deleted activity response returned invalid data.")
    if not data:
        raise ActivityNotFoundError("Activity not found.")
    if not isinstance(data[0], dict):
        raise ActivityDatabaseError("The deleted activity response returned invalid data.")
    return data[0]


def complete_activity(activity_id: str, db_client=None) -> dict:
    """Complete an owned activity, preserving its active status for Undo.

    A conditional update applies status and completion metadata together. The
    status predicate prevents a concurrent edit from overwriting a newer state.
    """
    activity_id = _validate_activity_id(activity_id)
    client = _get_client(db_client)

    def query():
        current = get_activity(activity_id, client)
        if current.get("status") == "completed":
            return current
        previous_status = current.get("status")
        if previous_status not in db.ACTIVE_STATUSES:
            raise ActivityDatabaseError("The activity has an invalid active status.")

        profile_timezone = dates.activity_timezone(client)
        completed_at = dates.current_datetime(profile_timezone.key).isoformat()
        response = (
            client.table(ACTIVITY_TABLE)
            .update(
                {
                    "status": "completed",
                    "previous_status": previous_status,
                    "completed_at": completed_at,
                }
            )
            .eq("id", activity_id)
            .eq("status", previous_status)
            .select("*")
            .execute()
        )
        data = _response_data(response)
        if not isinstance(data, list):
            raise ActivityDatabaseError("The completed activity response returned invalid data.")
        if data:
            if not isinstance(data[0], dict):
                raise ActivityDatabaseError("The completed activity response returned invalid data.")
            return data[0]

        latest = get_activity(activity_id, client)
        if latest.get("status") == "completed":
            return latest
        raise ActivityConflictError("The activity changed before it could be completed.")

    return _execute("complete", query)


def undo_activity_completion(activity_id: str, db_client=None) -> dict:
    """Restore the saved active status and clear completion metadata."""
    activity_id = _validate_activity_id(activity_id)
    client = _get_client(db_client)

    def query():
        current = get_activity(activity_id, client)
        if current.get("status") != "completed":
            return current
        previous_status = current.get("previous_status")
        if previous_status not in db.ACTIVE_STATUSES:
            raise ActivityDatabaseError("The completed activity has no valid previous status.")

        response = (
            client.table(ACTIVITY_TABLE)
            .update(
                {
                    "status": previous_status,
                    "previous_status": None,
                    "completed_at": None,
                }
            )
            .eq("id", activity_id)
            .eq("status", "completed")
            .eq("previous_status", previous_status)
            .select("*")
            .execute()
        )
        data = _response_data(response)
        if not isinstance(data, list):
            raise ActivityDatabaseError("The restored activity response returned invalid data.")
        if data:
            if not isinstance(data[0], dict):
                raise ActivityDatabaseError("The restored activity response returned invalid data.")
            return data[0]

        latest = get_activity(activity_id, client)
        if latest.get("status") != "completed":
            return latest
        raise ActivityConflictError("The activity changed before completion could be undone.")

    return _execute("undo completion", query)
