"""Routes for workspace pages.

Assigned members: 1, 3, 4, and 5
GitHub issues: #1–#4, #8–#10, #11–#13, #14–#17

Member 1 owns static page shells and shared rendering. Member 3 owns Overview summaries, Today's Agenda, Calendar data, and My Activities listing. Member 4 owns Activity Insights and My Garden data. Member 5 owns Profile & Settings persistence and access checks.

Use activity_store.py, dates.py, analytics.py, auth, and profile services. Coordinate overlapping route or context changes before editing. Keep activity mutations in activities.py and use one agreed handler per URL.

Implementation status: Signed-in page routes ready (#15). Activity views load records through the authenticated API. Pages render the saved profile and theme (#16).
"""

from flask import Blueprint, abort, current_app, g, render_template, url_for

from app import dates, db, profiles
from app.sessions import login_required


bp = Blueprint("workspace", __name__)

# Navigation key -> (endpoint, template). Keys match workspace-sidebar.html.
PAGES = {
    "overview": ("workspace.overview", "workspace/overview.html"),
    "calendar": ("workspace.calendar", "workspace/calendar.html"),
    "activities": ("workspace.activities", "activities/index.html"),
    "adventure": ("workspace.adventure", "workspace/adventure.html"),
    "settings": ("workspace.settings", "workspace/settings.html"),
}


@bp.app_context_processor
def workspace_navigation():
    return {"workspace_links": {key: url_for(endpoint) for key, (endpoint, _) in PAGES.items()}}


def _profile_context(required):
    """Return the saved profile for the shared header, theme, and greeting."""
    try:
        profile = profiles.get_profile(g.user.id)
    except profiles.ProfileDatabaseError as error:
        current_app.logger.warning("Profile unavailable (%s)", type(error.__cause__).__name__)
        # Settings must not offer placeholder values that could be saved back.
        if required:
            abort(503)
        return {}
    return {
        **profiles.serialize(profile),
        "email": g.user.email,
        "theme": profile["appearance"],
        "avatar_max_mb": db.AVATAR_MAX_BYTES // (1024 * 1024),
    }


def _render(key, **context):
    return render_template(
        PAGES[key][1],
        active_view=key,
        difficulties=db.ACTIVITY_DIFFICULTIES,
        **_profile_context(required=key == "settings"),
        **context,
    )


def _calendar_context():
    timezone = dates.activity_timezone()
    today = dates.current_date(timezone.key)
    grid_dates = dates.calendar_grid_dates(today.year, today.month)
    return {
        "calendar_today": today,
        "calendar_timezone": timezone.key,
        "calendar_year": today.year,
        "calendar_month": today.month,
        "calendar_month_label": today.strftime("%B %Y"),
        "calendar_weeks": tuple(
            tuple(grid_dates[offset : offset + 7]) for offset in range(0, len(grid_dates), 7)
        ),
    }


@bp.get("/overview")
@login_required
def overview():
    return _render("overview", **_calendar_context())


@bp.get("/calendar")
@login_required
def calendar():
    return _render("calendar", **_calendar_context())


@bp.get("/activities")
@login_required
def activities():
    return _render("activities")


@bp.get("/adventure")
@login_required
def adventure():
    return _render("adventure")


@bp.get("/settings")
@login_required
def settings():
    return _render("settings")
