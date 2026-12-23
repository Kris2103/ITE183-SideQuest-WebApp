"""WSGI entry point.

Assigned members: 1 and 5
GitHub issues: #1–#4, #14–#17

Member 1 owns the entry point and app factory handoff. Member 5 owns production environment and Vercel integration.

Coordinate factory invocation and deployment assumptions before overlap. Keep business logic and secrets outside this file.

Vercel detects the ``app`` variable in this file automatically. See "Deployment" in README.md.

Implementation status: Local and Vercel entry point ready (#17).
"""

from app import create_app


app = create_app()
