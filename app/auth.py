"""Authentication routes.

Assigned members: 5
GitHub issues: #14–#17

Implement registration, login, logout, and server-side form validation.

Use db.py and sessions.py. Coordinate form fields with Member 1 and validation feedback with Member 2. Keep credentials out of logs and templates.

Implementation status: Registration, login, logout, and password recovery use Supabase Auth.

Passwords go straight to Supabase Auth and are never stored in application
tables, logged, or rendered back into a form. The profile row is created by the
on_auth_user_created trigger from the display name sent as sign-up metadata.

Recovery links must use the TokenHash email template documented in README.md so
the server can verify the one-time recovery token and create a server-side session.
"""

import re

import httpx
from flask import (
    Blueprint,
    current_app,
    flash,
    g,
    make_response,
    redirect,
    render_template,
    request,
    session,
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
RECOVERY_SENT = "If an account exists for that email, a password reset link is on its way."
RECOVERY_INVALID = "That password reset link is invalid or has expired. Request a new one to continue."
SAME_PASSWORD = "Choose a password that is different from your current one."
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


@bp.route("/forgot-password", methods=["GET", "POST"])
def forgot_password():
    if g.get("user"):
        return redirect(url_for(LANDING_ENDPOINT))
    if request.method == "GET":
        return render_template("auth/forgot_password.html", values={}, errors={})

    email = normalize_email(request.form.get("email"))
    error = validate_email(email)
    if error:
        return _form("auth/forgot_password.html", {"email": email}, {"email": error})

    try:
        db.get_anon_client().auth.reset_password_for_email(
            email,
            {"redirect_to": _recovery_url()},
        )
    except (AuthError, httpx.HTTPError, OSError) as error:
        # Keep the response the same for existing and unknown addresses.
        _log_failure("password recovery request", error)

    flash(RECOVERY_SENT, "success")
    return redirect(url_for("auth.forgot_password"))


@bp.route("/auth/recovery", methods=["GET", "POST"])
def recovery_callback():
    """Verify a recovery token only after the user confirms the email link."""
    if request.method == "GET":
        token_hash = request.args.get("token_hash", "")
        if request.args.get("type") != "recovery" or not token_hash:
            flash(RECOVERY_INVALID, "error")
            return redirect(url_for("auth.forgot_password"))
        response = make_response(
            render_template("auth/recovery_callback.html", token_hash=token_hash)
        )
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    token_hash = request.form.get("token_hash", "")
    if not token_hash:
        flash(RECOVERY_INVALID, "error")
        return redirect(url_for("auth.forgot_password"))

    try:
        response = db.get_anon_client().auth.verify_otp(
            {"token_hash": token_hash, "type": "recovery"}
        )
    except (AuthError, httpx.HTTPError, OSError) as error:
        _log_failure("password recovery verification", error)
        flash(RECOVERY_INVALID, "error")
        return redirect(url_for("auth.forgot_password"))

    if response.session is None:
        flash(RECOVERY_INVALID, "error")
        return redirect(url_for("auth.forgot_password"))

    sessions.start_session(response.session)
    session["password_recovery"] = True
    return redirect(url_for("auth.reset_password"))


@bp.route("/reset-password", methods=["GET", "POST"])
def reset_password():
    if not g.get("user") or not session.get("password_recovery"):
        flash(RECOVERY_INVALID, "error")
        return redirect(url_for("auth.forgot_password"))
    if request.method == "GET":
        return render_template("auth/reset_password.html", errors={})

    password = request.form.get("password") or ""
    confirm = request.form.get("confirm_password") or ""
    errors = {}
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
    if errors:
        return _form("auth/reset_password.html", {}, errors)

    try:
        sessions.get_auth_client().auth.update_user({"password": password})
    except AuthWeakPasswordError:
        return _form(
            "auth/reset_password.html", {}, {"password": "Choose a stronger password."}
        )
    except (AuthError, httpx.HTTPError, OSError) as error:
        if getattr(error, "code", None) == "same_password":
            return _form("auth/reset_password.html", {}, {"password": SAME_PASSWORD})
        _log_failure("password update", error)
        return _form(
            "auth/reset_password.html",
            {},
            {},
            "We couldn't update your password. Request a new reset link and try again.",
            503,
        )

    sessions.end_session()
    flash("Your password has been updated. Sign in with your new password.", "success")
    return redirect(url_for("auth.login"))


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


def _recovery_url():
    return current_app.config["APP_ORIGIN"].rstrip("/") + url_for("auth.recovery_callback")


def _log_failure(action, error):
    # Log the error type and code only; never the submitted form.
    current_app.logger.warning(
        "Supabase %s failed: %s %s",
        action,
        type(error).__name__,
        getattr(error, "code", None) or "",
    )
