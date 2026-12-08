"""Routes for workspace pages.

Assigned members: 1, 3, 4, and 5
GitHub issues: #1–#4, #8–#10, #11–#13, #14–#17

Member 1 owns static page shells and shared rendering. Member 3 owns Overview summaries, Today's Agenda, Calendar data, and My Activities listing. Member 4 owns Activity Insights and My Garden data. Member 5 owns Profile & Settings persistence and access checks.

Use activity_store.py, dates.py, analytics.py, auth, and profile services. Coordinate overlapping route or context changes before editing. Keep activity mutations in activities.py and use one agreed handler per URL.

Implementation status: Signed-in page routes ready (#15). Pages still render layout sample data.
"""

from flask import Blueprint, render_template, url_for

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


def _render(key, **context):
    return render_template(PAGES[key][1], active_view=key, **context)


@bp.get("/overview")
@login_required
def overview():
    return _render("overview")


@bp.get("/calendar")
@login_required
def calendar():
    return _render("calendar")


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
