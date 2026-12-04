# SideQuest — Gamified Student Activity Tracker

**Plan well. Live fully.**

SideQuest is a collaborative student project for organizing academic and personal activities. The planned application will help students schedule work, see what needs their attention, understand their productivity, and grow a virtual garden through monthly activity goals.

## Current status

Commit 01 for Issue #1 established the project structure and documented ownership. Commit 02 adds the Flask foundation, local configuration, and smoke tests. The application exposes a plain-text root page and a JSON health endpoint. The planned features below are pending.

## Planned features

- Registration, login, and a Profile & Settings page with appearance controls and private profile photos.
- An Overview with activity summaries and Today's Agenda, a dynamic Calendar, and a searchable, filterable My Activities page.
- Activity creation, editing, detail views, deletion, and explicit completion and undo actions. Activities will use Scheduled, In Progress, and Completed statuses and consistent date boundaries.
- Notification panels, contextual action menus, client-side validation, and feedback for forms and dialogs.
- Activity Insights with completion rates and category statistics, plus My Garden with monthly goals, five plant stages, a Plant Collection, and monthly rewards.

## Planned technology stack

| Layer | Technology |
| --- | --- |
| Application and templates | Python, Flask, Jinja |
| Browser interface | HTML, CSS, JavaScript |
| Data and security | Group Supabase project, PostgreSQL, row-level security, and private object storage |
| Deployment | Vercel with project-scoped environment configuration |
| Design and collaboration | Figma and GitHub Issues, branches, and pull requests |

## Local development on Windows

Use Git, PowerShell, and Python 3.13. The project was verified with Python 3.13.7. The `.python-version` file selects the 3.13 release series.

Clone the group repository and create its virtual environment.

```powershell
git clone https://github.com/Kris2103/ITE183-SideQuest-WebApp.git
cd ITE183-SideQuest-WebApp
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

`requirements.txt` pins Flask for routing and the application factory, and python-dotenv for optional local configuration. The smoke tests use Python's built-in `unittest` module. Calling the virtual environment interpreter directly also works without activation.

To customize local settings, copy `.env.example` to `.env` once.

```powershell
Copy-Item .env.example .env
```

`APP_ENV` labels the environment and defaults to `development`. `APP_ORIGIN` defaults to `http://127.0.0.1:5000` and does not control where the Flask server listens. Process environment variables take precedence. Keep `FLASK_SECRET_KEY`, `SUPABASE_URL`, `SUPABASE_KEY`, and `SESSION_DATABASE_URL` blank for this foundation.

Run the application locally. Disable the Flask CLI's automatic dotenv search so the factory reads settings from this repository's `.env`.

```powershell
$env:FLASK_SKIP_DOTENV = "1"
.\.venv\Scripts\python.exe -m flask --app wsgi:app run
```

Open `http://127.0.0.1:5000/` to confirm the app is running. GET `http://127.0.0.1:5000/health` returns HTTP 200 and `{"status":"ok"}`. Stop the server with Ctrl+C.

Run the smoke tests and deactivate the environment when finished.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
deactivate
```

## Project structure

```text
.
├── .env.example
├── .gitattributes
├── .gitignore
├── .python-version
├── README.md
├── requirements.txt
├── wsgi.py
├── app/
│   ├── __init__.py
│   ├── activities.py
│   ├── activity_store.py
│   ├── analytics.py
│   ├── auth.py
│   ├── dates.py
│   ├── db.py
│   ├── notifications.py
│   ├── photos.py
│   ├── sessions.py
│   ├── styles.css
│   ├── workspace.py
│   └── templates/
│       ├── base.html
│       ├── activities/README.md
│       ├── auth/README.md
│       ├── partials/README.md
│       └── workspace/README.md
├── public/
│   └── static/
│       ├── css/
│       │   ├── base.css
│       │   ├── core.css
│       │   ├── dark.css
│       │   └── workspace.css
│       ├── fonts/.gitkeep
│       ├── images/.gitkeep
│       └── js/
│           ├── activities.js
│           ├── preferences.js
│           └── workspace.js
├── supabase/
│   ├── migrations/README.md
│   └── tests/README.md
└── tests/
    ├── README.md
    └── test_app.py
```

## Team roles

| Member | Issues | Responsibilities |
| --- | --- | --- |
| 1 | #1–#4 | Project structure, Flask foundation, shared branding and design system, responsive navigation, appearance switching, shared templates and styling, and static Login, Registration, Overview, Calendar, My Activities, My Garden, and Profile & Settings layouts. |
| 2 | #5–#7 | Create Activity, Edit Activity, View Activity Details, Delete Activity Confirmation, Edit Profile, Profile Photo, Monthly Goal, and Plant Details modals. Also owns notification panel interfaces, status dropdowns, activity action menus, password visibility, client-side validation, and UI feedback. |
| 3 | #8–#10 | Activity CRUD and persistence, search and filtering, status transitions, dedicated completion and undo, dynamic calendar generation, Overview summaries, Today's Agenda, and timezone-aware date handling. |
| 4 | #11–#13 | Activity Insights, completion rates, category statistics, monthly goals, Seed through Bloom plant stages, Plant Collection, and monthly rewards backed by persistent activity and goal records. |
| 5 | #14–#17 | Dedicated group Supabase project, PostgreSQL schema and migrations, RLS, shared database services, authentication and secure sessions, profile and notification persistence, private photo storage, production configuration, and Vercel deployment. |

## Issue-based workflow

1. Confirm the issue scope, acceptance criteria, and dependencies before starting work on its branch.
2. Coordinate with affected owners before changing shared files, routes, template context, browser events, or database contracts.
3. Keep commits focused and open a pull request that references the issue and describes how the change was verified.
4. Request review from affected owners and resolve feedback before merging.

## Development guidelines

- Follow the file and directory ownership notes. Agree on interfaces before coupling frontend behavior to routes or persistence.
- Keep client-side feedback consistent with server-side validation. Preserve accessible focus, keyboard interactions, and responsive behavior.
- Use synthetic data for development and tests. Keep credentials in local or hosting environment settings and document variable names in `.env.example`.
- Agree on timezone boundaries and database policies before integrating features that depend on activity or goal records.

## Project links

- [GitHub Issues](https://github.com/Kris2103/ITE183-SideQuest-WebApp/issues)

- [Project Kanban Board](https://github.com/users/Kris2103/projects/3/views/1?layout_template=board)

- [SideQuest Figma design](https://www.figma.com/design/1tI28EpvAvyMhwEHOgrAge/SideQuest?node-id=0-1)
