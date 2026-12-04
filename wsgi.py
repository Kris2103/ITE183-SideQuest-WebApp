"""WSGI entry point.

Assigned members: 1 and 5
GitHub issues: #1–#4, #14–#17

Member 1 owns the entry point and app factory handoff. Member 5 owns production environment and Vercel integration.

Coordinate factory invocation and deployment assumptions before overlap. Keep business logic and secrets outside this file.

Implementation status: Local entry point ready. Production integration is pending.
"""

from app import create_app


app = create_app()
