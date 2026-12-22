"""Private profile photo storage.

Assigned members: 5
GitHub issues: #14–#17

Handle upload validation, replacement, removal, and authorized photo retrieval.

Use group storage and profile persistence. Agree on form fields and feedback with Member 2. Keep storage private and enforce ownership.

Implementation status: Upload, removal, and signed retrieval ready (#16). profiles.py owns the routes.

Photos live at ``<user id>/<random name>`` in the private bucket. Storage
policies limit every call to the signed-in user's own folder.
"""

from uuid import uuid4

from flask import current_app

from app import db


# Long enough for the browser to follow the redirect and download the photo.
SIGNED_URL_SECONDS = 60
EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


class PhotoValidationError(ValueError):
    """Raised when an uploaded file is not an acceptable photo."""


class PhotoStorageError(RuntimeError):
    """Raised when private storage cannot complete an operation."""


def _bucket(client):
    return client.storage.from_(db.AVATAR_BUCKET)


def detect_content_type(content):
    """Identify the image from its bytes. The browser's label is not trusted."""
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    return None


def read_photo(upload):
    """Return (content, content type) for a valid upload."""
    content = upload.read(db.AVATAR_MAX_BYTES + 1) if upload else b""
    if not content:
        raise PhotoValidationError("Choose a photo to upload.")
    if len(content) > db.AVATAR_MAX_BYTES:
        limit = db.AVATAR_MAX_BYTES // (1024 * 1024)
        raise PhotoValidationError(f"Photo must be {limit} MB or smaller.")
    content_type = detect_content_type(content)
    if content_type not in db.AVATAR_CONTENT_TYPES:
        raise PhotoValidationError("Please select a JPG, PNG, or WebP image.")
    return content, content_type


def store_photo(client, user_id, content, content_type):
    """Save a new object in the user's folder and return its path."""
    path = f"{user_id}/{uuid4().hex}.{EXTENSIONS[content_type]}"
    try:
        _bucket(client).upload(path, content, {"content-type": content_type})
    except Exception as error:
        raise PhotoStorageError("Unable to store the photo.") from error
    return path


def discard_photo(client, path):
    """Remove an object no profile uses. A failure leaves it private but unused."""
    if not path:
        return
    try:
        _bucket(client).remove([path])
    except Exception as error:
        current_app.logger.warning("Unused photo not removed (%s)", type(error).__name__)


def signed_url(client, path):
    """Return a short-lived URL for one private photo."""
    try:
        return _bucket(client).create_signed_url(path, SIGNED_URL_SECONDS)["signedURL"]
    except Exception as error:
        raise PhotoStorageError("Unable to open the photo.") from error
