"""Flask CRUD routes for activities."""

from flask import Blueprint, jsonify, request

from app.activity_store import (
    ActivityDatabaseError,
    ActivityConflictError,
    ActivityNotFoundError,
    ActivityValidationError,
    complete_activity,
    create_activity,
    delete_activity,
    get_activity,
    list_activities,
    undo_activity_completion,
    update_activity,
)
from app.sessions import login_required


bp = Blueprint("activities_api", __name__, url_prefix="/api/activities")


def _json_object(required=True):
    payload = request.get_json(silent=True)
    if payload is None:
        if required:
            raise ActivityValidationError("A JSON request body is required.")
        return {}
    if not isinstance(payload, dict):
        raise ActivityValidationError("A JSON object is required.")
    return payload


def _error(error, status):
    return jsonify({"ok": False, "error": str(error)}), status


def _handle_store_error(error):
    if isinstance(error, ActivityValidationError):
        return _error(error, 400)
    if isinstance(error, ActivityNotFoundError):
        return _error(error, 404)
    if isinstance(error, ActivityConflictError):
        return _error(error, 409)
    if isinstance(error, ActivityDatabaseError):
        return _error("An activity database operation failed.", 500)
    raise error


def _query_value(name):
    values = request.args.getlist(name)
    if len(values) > 1:
        raise ActivityValidationError(f"{name} may only be supplied once.")
    return values[0] if values else None


def _list_filters():
    allowed = {"q", "category", "status", "date_from", "date_to", "due_from", "due_to"}
    unknown = set(request.args.keys()) - allowed
    if unknown:
        raise ActivityValidationError(
            f"Unknown activity filter: {', '.join(sorted(unknown))}."
        )

    date_from = _query_value("date_from")
    due_from = _query_value("due_from")
    date_to = _query_value("date_to")
    due_to = _query_value("due_to")
    if date_from is not None and due_from is not None:
        raise ActivityValidationError("Use either date_from or due_from, not both.")
    if date_to is not None and due_to is not None:
        raise ActivityValidationError("Use either date_to or due_to, not both.")
    return {
        "search": _query_value("q"),
        "category": _query_value("category"),
        "status": _query_value("status"),
        "date_from": date_from if date_from is not None else due_from,
        "date_to": date_to if date_to is not None else due_to,
    }


@bp.get("")
@login_required
def list_activities_route():
    try:
        filters = _list_filters()
        if any(value is not None for value in filters.values()):
            activities = list_activities(**filters)
        else:
            activities = list_activities()
    except (ActivityValidationError, ActivityNotFoundError, ActivityDatabaseError) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activities": activities})


@bp.post("/<string:activity_id>/complete")
@login_required
def complete_activity_route(activity_id):
    try:
        activity = complete_activity(activity_id)
    except (
        ActivityConflictError,
        ActivityValidationError,
        ActivityNotFoundError,
        ActivityDatabaseError,
    ) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activity": activity})


@bp.post("/<string:activity_id>/undo")
@login_required
def undo_activity_completion_route(activity_id):
    try:
        activity = undo_activity_completion(activity_id)
    except (
        ActivityConflictError,
        ActivityValidationError,
        ActivityNotFoundError,
        ActivityDatabaseError,
    ) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activity": activity})


@bp.get("/<string:activity_id>")
@login_required
def get_activity_route(activity_id):
    try:
        activity = get_activity(activity_id)
    except (ActivityValidationError, ActivityNotFoundError, ActivityDatabaseError) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activity": activity})


@bp.post("")
@login_required
def create_activity_route():
    try:
        payload = _json_object()
        activity = create_activity(payload)
    except (ActivityValidationError, ActivityNotFoundError, ActivityDatabaseError) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activity": activity}), 201


@bp.route("/<string:activity_id>", methods=["PUT", "PATCH"])
@login_required
def update_activity_route(activity_id):
    try:
        payload = _json_object()
        if request.method == "PUT":
            activity = update_activity(activity_id, payload, replace=True)
        else:
            activity = update_activity(activity_id, payload)
    except (ActivityValidationError, ActivityNotFoundError, ActivityDatabaseError) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activity": activity})


@bp.delete("/<string:activity_id>")
@login_required
def delete_activity_route(activity_id):
    try:
        activity = delete_activity(activity_id)
    except (ActivityValidationError, ActivityNotFoundError, ActivityDatabaseError) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activity": activity})
