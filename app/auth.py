"""Authentication routes.

Assigned members: 5
GitHub issues: #14–#17

Implement registration, login, logout, and server-side form validation.

Use db.py and sessions.py. Coordinate form fields with Member 1 and validation feedback with Member 2. Keep credentials out of logs and templates.

Implementation status: Registration, login, and logout connected to Supabase Auth (#15).

Passwords go straight to Supabase Auth and are never stored in application
tables, logged, or rendered back into a form. The profile row is created by the
on_auth_user_created trigger from the display name sent as sign-up metadata.
"""

import re

import httpx
from flask import (
    Blueprint,
    current_app,
    flash,
    g,
    redirect,
    render_template,
    request,
    url_for,
)
from supabase_auth.errors import AuthApiError, AuthError, AuthWeakPasswordError

from app import db, sessions


bp = Blueprint("auth", __name__)

NAME_MAX_LENGTH = 50
EMAIL_MAX_LENGTH = 254
PASSWORD_MIN_LENGTH = 8
# Supabase hashes passwords with bcrypt, which reads only the first 72 bytes.
PASSWORD_MAX_BYTES = 72
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

DUPLICATE_EMAIL = "An account with this email already exists. Sign in instead."
INVALID_CREDENTIALS = "Incorrect email or password."
UNCONFIRMED_EMAIL = "Confirm your email address before signing in. Check your inbox for the link."
RATE_LIMITED = "Too many attempts. Wait a few minutes and try again."
SERVICE_UNAVAILABLE = "We couldn't reach the sign-in service. Please try again."
LANDING_ENDPOINT = "workspace.overview"


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------


def normalize_email(value):
    return (value or "").strip().lower()


def validate_email(email):
    if not email:
        return "Enter your email address."
    if len(email) > EMAIL_MAX_LENGTH or not EMAIL_PATTERN.match(email):
        return "Enter a valid email address, like student@example.com."
    return None


def validate_registration(form):
    """Return (values, errors) for the registration form."""
    name = " ".join((form.get("username") or "").split())
    email = normalize_email(form.get("email"))
    password = form.get("password") or ""
    confirm = form.get("confirm_password") or ""
    errors = {}

    if not name:
        errors["username"] = "Enter your name."
    elif len(name) > NAME_MAX_LENGTH:
        errors["username"] = f"Use {NAME_MAX_LENGTH} characters or fewer."

    email_error = validate_email(email)
    if email_error:
        errors["email"] = email_error

    if len(password) < PASSWORD_MIN_LENGTH:
        errors["password"] = f"Use at least {PASSWORD_MIN_LENGTH} characters."
    elif len(password.encode("utf-8")) > PASSWORD_MAX_BYTES:
        errors["password"] = "Use a shorter password (72 characters or fewer)."
    elif not password.strip():
        errors["password"] = "The password can't be only spaces."

    if not confirm:
        errors["confirm_password"] = "Re-enter your password."
    elif confirm != password:
        errors["confirm_password"] = "The passwords don't match."

    return {"username": name, "email": email}, errors


def validate_login(form):
    """Return (values, errors) for the sign-in form."""
    email = normalize_email(form.get("email"))
    password = form.get("password") or ""
    errors = {}
    email_error = validate_email(email)
    if email_error:
        errors["email"] = email_error
    if not password:
        errors["password"] = "Enter your password."
    return {"email": email}, errors


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------


@bp.route("/register", methods=["GET", "POST"])
def register():
    if g.get("user"):
        return redirect(url_for(LANDING_ENDPOINT))
    if request.method == "GET":
        return render_template("auth/register.html", values={}, errors={})

    values, errors = validate_registration(request.form)
    if errors:
        return _form("auth/register.html", values, errors)

    try:
        response = db.get_anon_client().auth.sign_up(
            {
                "email": values["email"],
                "password": request.form["password"],
                "options": {
                    "data": {"display_name": values["username"]},
                    "email_redirect_to": _login_url(),
                },
            }
        )
    except (AuthApiError, AuthWeakPasswordError) as error:
        return _form("auth/register.html", values, *_registration_error(error))
    except (AuthError, httpx.HTTPError, OSError) as error:
        _log_failure("sign-up", error)
        return _form("auth/register.html", values, {}, SERVICE_UNAVAILABLE, 503)

    # With email confirmation on, Supabase hides existing accounts by returning
    # a user without identities instead of an error.
    if response.user is not None and response.user.identities == []:
        return _form("auth/register.html", values, {"email": DUPLICATE_EMAIL})

    if response.session is None:
        flash(
            "Account created. Check your email to confirm your address, then sign in.",
            "success",
        )
        return redirect(url_for("auth.login"))

    sessions.start_session(response.session)
    flash("Welcome to SideQuest!", "success")
    return redirect(url_for(LANDING_ENDPOINT))


@bp.route("/login", methods=["GET", "POST"])
def login():
    next_url = sessions.safe_next_url(request.values.get("next"))
    if g.get("user"):
        return redirect(next_url or url_for(LANDING_ENDPOINT))
    if request.method == "GET":
        return render_template("auth/login.html", values={}, errors={}, next_url=next_url)

    values, errors = validate_login(request.form)
    if errors:
        return _form("auth/login.html", values, errors, next_url=next_url)

    try:
        response = db.get_anon_client().auth.sign_in_with_password(
            {"email": values["email"], "password": request.form["password"]}
        )
    except AuthApiError as error:
        return _form("auth/login.html", values, *_login_error(error), next_url=next_url)
    except (AuthError, httpx.HTTPError, OSError) as error:
        _log_failure("sign-in", error)
        return _form(
            "auth/login.html", values, {}, SERVICE_UNAVAILABLE, 503, next_url=next_url
        )

    sessions.start_session(response.session)
    return redirect(next_url or url_for(LANDING_ENDPOINT))


@bp.post("/logout")
def logout():
    access_token = sessions.end_session()
    if access_token:
        try:
            # Revoke this device's refresh token at Supabase as well.
            db.get_anon_client().auth.admin.sign_out(access_token, "local")
        except (AuthError, httpx.HTTPError, OSError) as error:
            _log_failure("sign-out", error)
    flash("You have been signed out.", "info")
    return redirect(url_for("auth.login"))


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _form(template, values, errors, form_error=None, status=None, next_url=None):
    """Re-render a form with its errors. Passwords are never sent back."""
    if status is None:
        status = 400 if errors or form_error else 200
    return (
        render_template(
            template,
            values=values,
            errors=errors,
            form_error=form_error,
            next_url=next_url,
        ),
        status,
    )


def _registration_error(error):
    """Map a Supabase sign-up error to (field errors, form error, status)."""
    code = error.code
    if code in ("user_already_exists", "email_exists"):
        return {"email": DUPLICATE_EMAIL}, None, 409
    if code == "weak_password":
        return {"password": "Choose a stronger password."}, None, 400
    if code == "email_address_invalid":
        return {"email": "Enter a valid email address, like student@example.com."}, None, 400
    if code == "signup_disabled":
        return {}, "Registration is closed right now.", 403
    if _is_rate_limit(error):
        return {}, RATE_LIMITED, 429
    _log_failure("sign-up", error)
    return {}, "We couldn't create your account right now. Please try again.", 502


def _login_error(error):
    """Map a Supabase sign-in error to (field errors, form error, status)."""
    if error.code == "email_not_confirmed":
        return {}, UNCONFIRMED_EMAIL, 403
    if _is_rate_limit(error):
        return {}, RATE_LIMITED, 429
    if error.code == "invalid_credentials" or error.status == 400:
        # One message for unknown email and wrong password.
        return {}, INVALID_CREDENTIALS, 401
    _log_failure("sign-in", error)
    return {}, SERVICE_UNAVAILABLE, 502


def _is_rate_limit(error):
    return error.status == 429 or (error.code or "").startswith("over_")


def _login_url():
    return current_app.config["APP_ORIGIN"].rstrip("/") + url_for("auth.login")


def _log_failure(action, error):
    # Log the error type and code only; never the submitted form.
    current_app.logger.warning(
        "Supabase %s failed: %s %s",
        action,
        type(error).__name__,
        getattr(error, "code", None) or "",
    )
