"""Flask CRUD routes for activities."""

from flask import Blueprint, jsonify, request

from app.activity_store import (
    ActivityDatabaseError,
    ActivityNotFoundError,
    ActivityValidationError,
    create_activity,
    delete_activity,
    get_activity,
    list_activities,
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
    if isinstance(error, ActivityDatabaseError):
        return _error("An activity database operation failed.", 500)
    raise error


@bp.get("")
@login_required
def list_activities_route():
    try:
        activities = list_activities()
    except (ActivityValidationError, ActivityNotFoundError, ActivityDatabaseError) as error:
        return _handle_store_error(error)
    return jsonify({"ok": True, "activities": activities})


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
