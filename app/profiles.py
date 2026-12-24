"""Profile and preference persistence.

Assigned members: 5
GitHub issues: #16

Routes under /api/profile read and update the signed-in user's profile and
private photo. Every call uses the user's own token, so row-level security and
storage policies apply in addition to the explicit owner filter.

The profile shows a photo, a preset avatar, or initials. Choosing a preset
removes the photo, uploading a photo clears the preset, and DELETE clears both.
"""

from collections.abc import Mapping

from flask import Blueprint, abort, g, jsonify, redirect, request, url_for

from app import db, photos
from app.auth import NAME_MAX_LENGTH
from app.sessions import login_required


bp = Blueprint("profile_api", __name__, url_prefix="/api/profile")

BIO_MAX_LENGTH = 140
# Values for columns that may be missing from an older database schema.
DEFAULTS = {
    "avatar_path": None,
    "appearance": "light",
    "bio": "",
    "avatar_preset": None,
    "avatar_color": "forest",
    "deadline_reminders": True,
    "goal_reminders": True,
    "reduce_motion": False,
}
CHOICES = {
    "appearance": db.APPEARANCES,
    "avatar_preset": db.AVATAR_PRESETS,
    "avatar_color": db.AVATAR_COLORS,
}
PREFERENCES = ("deadline_reminders", "goal_reminders", "reduce_motion")
EDITABLE_FIELDS = frozenset({"display_name", "bio", *CHOICES, *PREFERENCES})


class ProfileValidationError(ValueError):
    """Raised when submitted profile data is invalid."""


class ProfileDatabaseError(RuntimeError):
    """Raised when the profile cannot be read or saved."""


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------


def _one_row(build_query, operation):
    try:
        rows = build_query().execute().data
    except Exception as error:
        raise ProfileDatabaseError(f"Unable to {operation} the profile.") from error
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], Mapping):
        raise ProfileDatabaseError(f"Unable to {operation} the profile.")
    profile = {**DEFAULTS, **rows[0]}
    if profile.get("appearance") not in db.APPEARANCES:
        profile["appearance"] = DEFAULTS["appearance"]
    return profile


def get_profile(user_id):
    return _one_row(
        lambda: db.get_db().table("profiles").select("*").eq("id", user_id).limit(1),
        "load",
    )


def _save(user_id, changes):
    return _one_row(
        lambda: db.get_db().table("profiles").update(changes).eq("id", user_id).select("*"),
        "save",
    )


def validate_changes(payload):
    """Return the validated subset of profile fields in payload."""
    if not isinstance(payload, Mapping) or not payload:
        raise ProfileValidationError("Send at least one profile field.")
    unknown = set(payload) - EDITABLE_FIELDS
    if unknown:
        raise ProfileValidationError(f"Unknown profile fields: {', '.join(sorted(unknown))}.")

    changes = dict(payload)
    for field in {"display_name", "bio"} & changes.keys():
        if not isinstance(changes[field], str):
            raise ProfileValidationError(f"{field} must be text.")
        changes[field] = " ".join(changes[field].split())
    if "display_name" in changes:
        if not changes["display_name"]:
            raise ProfileValidationError("Username is required.")
        if len(changes["display_name"]) > NAME_MAX_LENGTH:
            raise ProfileValidationError(
                f"Username must be {NAME_MAX_LENGTH} characters or fewer."
            )
    if len(changes.get("bio", "")) > BIO_MAX_LENGTH:
        raise ProfileValidationError(f"Bio must be {BIO_MAX_LENGTH} characters or fewer.")
    for field, allowed in CHOICES.items():
        if field in changes and changes[field] not in allowed:
            raise ProfileValidationError(f"Invalid {field}.")
    for field in PREFERENCES:
        if field in changes and not isinstance(changes[field], bool):
            raise ProfileValidationError(f"{field} must be true or false.")
    return changes


def update_profile(user_id, payload):
    changes = validate_changes(payload)
    if "avatar_preset" not in changes:
        return _save(user_id, changes)
    return _replace_avatar(user_id, {**changes, "avatar_path": None})


def upload_photo(user_id, upload):
    content, content_type = photos.read_photo(upload)
    client = db.get_db()
    path = photos.store_photo(client, user_id, content, content_type)
    try:
        return _replace_avatar(user_id, {"avatar_path": path, "avatar_preset": None})
    except ProfileDatabaseError:
        photos.discard_photo(client, path)
        raise


def remove_avatar(user_id):
    return _replace_avatar(user_id, {"avatar_path": None, "avatar_preset": None})


def _replace_avatar(user_id, changes):
    # Delete the old photo only after the profile has stopped pointing to it.
    previous = get_profile(user_id)["avatar_path"]
    profile = _save(user_id, changes)
    photos.discard_photo(db.get_db(), previous)
    return profile


def initials(name):
    words = name.split()
    if len(words) > 1:
        return (words[0][0] + words[-1][0]).upper()
    return name[:2].upper()


def serialize(profile):
    """Return the browser-safe profile. The storage path stays private."""
    path = profile["avatar_path"]
    # The version changes with every upload, so browsers never show an old photo.
    version = path.rsplit("/", 1)[-1].split(".")[0] if path else None
    return {
        "display_name": profile["display_name"],
        "initials": initials(profile["display_name"]),
        "bio": profile["bio"],
        "avatar_url": url_for("profile_api.photo", v=version) if path else "",
        "avatar_preset": profile["avatar_preset"] or "",
        "avatar_color": profile["avatar_color"],
        "appearance": profile["appearance"],
        "preferences": {field: profile[field] for field in PREFERENCES},
    }


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@bp.errorhandler(ProfileValidationError)
@bp.errorhandler(photos.PhotoValidationError)
def _invalid(error):
    return jsonify({"ok": False, "error": str(error)}), 400


@bp.errorhandler(ProfileDatabaseError)
@bp.errorhandler(photos.PhotoStorageError)
def _unavailable(error):
    return jsonify({"ok": False, "error": f"{error} Please try again."}), 500


def _saved(profile):
    return jsonify({"ok": True, "profile": serialize(profile)})


@bp.get("")
@login_required
def read():
    return _saved(get_profile(g.user.id))


@bp.patch("")
@login_required
def update():
    return _saved(update_profile(g.user.id, request.get_json(silent=True)))


@bp.get("/photo")
@login_required
def photo():
    path = get_profile(g.user.id)["avatar_path"]
    if not path:
        abort(404)
    return redirect(photos.signed_url(db.get_db(), path))


@bp.post("/photo")
@login_required
def upload():
    return _saved(upload_photo(g.user.id, request.files.get("photo")))


@bp.delete("/photo")
@login_required
def remove():
    return _saved(remove_avatar(g.user.id))
