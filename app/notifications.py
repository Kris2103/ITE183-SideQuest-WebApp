"""Notification persistence.

Assigned members: 5
GitHub issues: #14–#17

Define user-scoped notification storage, retrieval, and read-state updates.

Use db.py and authenticated identity. Agree on payload and read-state behavior with Member 2. Keep panel interactions in frontend code.

Implementation status: Activity reminders and read state ready (#16).

How it works
------------
* Each active activity due by tomorrow has one current reminder: due tomorrow,
  due today, or overdue. Loading the list saves any reminder that is missing.
* Text comes from the live activity, so edits show at once. A reminder whose
  kind or due date no longer matches its activity is not returned. Its row stays
  so read state survives completing an activity and then undoing it.
* Deleting an activity deletes its reminders through the foreign key.
* Row-level security limits every query to the signed-in user.
"""

from datetime import datetime, time, timedelta
from uuid import UUID

from flask import Blueprint, g, jsonify, request

from app import dates, db, profiles
from app.sessions import login_required


bp = Blueprint("notifications_api", __name__, url_prefix="/api/notifications")

OVERDUE_DAYS = 30
MAX_NOTIFICATIONS = 100
KIND_LABELS = {"overdue": "Overdue", "due_today": "Due today", "due_tomorrow": "Due tomorrow"}


class NotificationValidationError(ValueError):
    """Raised when a read-state request is invalid."""


class NotificationDatabaseError(RuntimeError):
    """Raised when notifications cannot be read or saved."""


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


def _rows(query):
    data = query.execute().data
    if not isinstance(data, list):
        raise NotificationDatabaseError("The notification database returned invalid data.")
    return data


def reminder_kind(activity, now):
    """Return the reminder an active activity needs at the local time now."""
    due = dates.parse_iso_date(activity["scheduled_date"])
    today = now.date()
    if due < today:
        return "overdue"
    if due == today:
        due_time = activity.get("scheduled_time")
        if due_time and time.fromisoformat(due_time) <= now.time():
            return "overdue"
        return "due_today"
    return "due_tomorrow" if due == today + timedelta(days=1) else None


def _describe(kind, activity, now):
    due = dates.parse_iso_date(activity["scheduled_date"])
    text = KIND_LABELS[kind]
    if kind == "overdue":
        text = "Was due today" if due == now.date() else f"Was due {due:%b} {due.day}"
    if activity.get("scheduled_time"):
        due_time = time.fromisoformat(activity["scheduled_time"])
        text += f" at {due_time.hour % 12 or 12}:{due_time:%M %p}"
    return text


def list_notifications(user_id, now=None):
    """Return current reminders, newest first, saving any that are missing."""
    try:
        client = db.get_db()
        profile = profiles.get_profile(user_id)
        if not profile["deadline_reminders"]:
            return []
        now = dates.current_datetime(profile.get("timezone"), now=now)
        return _current_reminders(client, now)
    except NotificationDatabaseError:
        raise
    except Exception as error:
        raise NotificationDatabaseError("Unable to load notifications.") from error


def _current_reminders(client, now):
    today = now.date()
    activities = _rows(
        client.table("activities")
        .select("id, title, category, scheduled_date, scheduled_time")
        .in_("status", db.ACTIVE_STATUSES)
        .gte("scheduled_date", (today - timedelta(days=OVERDUE_DAYS)).isoformat())
        .lte("scheduled_date", (today + timedelta(days=1)).isoformat())
        .order("scheduled_date", desc=True)
        .limit(MAX_NOTIFICATIONS)
    )
    if not activities:
        return []

    # Key: (activity, kind, due date), matching the database unique constraint.
    wanted = {}
    for activity in activities:
        kind = reminder_kind(activity, now)
        wanted[activity["id"], kind, activity["scheduled_date"]] = activity

    saved = _saved_reminders(client, activities)
    missing = [
        {
            "activity_id": activity_id,
            "kind": kind,
            "due_date": due_date,
            "message": f"{activity['title']}: {KIND_LABELS[kind].lower()}",
        }
        for (activity_id, kind, due_date), activity in wanted.items()
        if (activity_id, kind, due_date) not in saved
    ]
    if missing:
        # Another tab may save the same reminder first. Keep its row and reread.
        client.table("notifications").upsert(
            missing, on_conflict="activity_id,kind,due_date", ignore_duplicates=True
        ).execute()
        saved = _saved_reminders(client, activities)

    reminders = [
        {
            "id": row["id"],
            "activity_id": key[0],
            "kind": key[1],
            "title": activity["title"],
            "description": _describe(key[1], activity, now),
            "category": activity["category"],
            "unread": row["read_at"] is None,
            "created_at": row["created_at"],
        }
        for key, activity in wanted.items()
        if (row := saved.get(key))
    ]
    # Reminders saved together keep the activity order: latest due date first.
    reminders.sort(key=lambda item: datetime.fromisoformat(item["created_at"]), reverse=True)
    return reminders


def _saved_reminders(client, activities):
    rows = _rows(
        client.table("notifications")
        .select("id, activity_id, kind, due_date, read_at, created_at")
        .in_("activity_id", [activity["id"] for activity in activities])
        .gte("due_date", min(activity["scheduled_date"] for activity in activities))
    )
    return {(row["activity_id"], row["kind"], row["due_date"]): row for row in rows}


def mark_read(ids):
    """Mark the given notifications read and return the ids that changed."""
    if not isinstance(ids, list) or not 1 <= len(ids) <= MAX_NOTIFICATIONS:
        raise NotificationValidationError(
            f"ids must list 1 to {MAX_NOTIFICATIONS} notifications."
        )
    try:
        ids = [str(UUID(value)) for value in ids]
    except (AttributeError, TypeError, ValueError) as error:
        raise NotificationValidationError("Each notification id must be a UUID.") from error
    try:
        rows = _rows(
            db.get_db()
            .table("notifications")
            .update({"read_at": dates.utc_now().isoformat()})
            .in_("id", ids)
            .is_("read_at", "null")
            .select("id")
        )
    except NotificationDatabaseError:
        raise
    except Exception as error:
        raise NotificationDatabaseError("Unable to save read notifications.") from error
    return [row["id"] for row in rows]


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@bp.errorhandler(NotificationValidationError)
def _invalid(error):
    return jsonify({"ok": False, "error": str(error)}), 400


@bp.errorhandler(NotificationDatabaseError)
def _unavailable(error):
    return jsonify({"ok": False, "error": str(error)}), 500


@bp.get("")
@login_required
def index():
    items = list_notifications(g.user.id)
    return jsonify(
        {
            "ok": True,
            "notifications": items,
            "unread_count": sum(item["unread"] for item in items),
        }
    )


@bp.post("/read")
@login_required
def read():
    """Mark one or many notifications read: {"ids": [...]}."""
    payload = request.get_json(silent=True)
    ids = payload.get("ids") if isinstance(payload, dict) else None
    return jsonify({"ok": True, "read": mark_read(ids)})
