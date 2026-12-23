# SideQuest — Gamified Student Activity Tracker

**Plan well. Live fully.**

SideQuest is a collaborative student project for organizing academic and personal activities. The planned application will help students schedule work, see what needs their attention, understand their productivity, and grow a virtual garden through monthly activity goals.

## Current status

Commit 01 for Issue #1 established the project structure and documented ownership. Commit 02 adds the Flask foundation, local configuration, and smoke tests. Issue #14 adds the Supabase schema, row-level security, private photo storage, and the shared database client. Issue #15 adds registration, sign-in, sign-out, server-side sessions, and protected workspace pages. Issue #16 adds saved profiles, appearance, private profile photos, and activity reminders. Issue #17 adds the production configuration for Vercel. The root page opens the Overview or the sign-in page, and `/health` is a JSON health endpoint.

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

`requirements.txt` pins Flask for routing and the application factory, python-dotenv for optional local configuration, the Supabase Python client, and psycopg for the session store. The smoke tests use Python's built-in `unittest` module. Calling the virtual environment interpreter directly also works without activation.

To customize local settings, copy `.env.example` to `.env` once.

```powershell
Copy-Item .env.example .env
```

`APP_ENV` labels the environment and defaults to `development`. `APP_ORIGIN` defaults to `http://127.0.0.1:5000` and does not control where the Flask server listens. Process environment variables take precedence. The app starts with the Supabase values blank. Fill them in as described in [Supabase database](#supabase-database) when you need data access. `.env` is ignored by Git, so never copy real values into `.env.example`, code, or issues.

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

## Deployment

The application runs on Vercel as one Python function. Until the repository is connected in Vercel, deploy an up-to-date `main` with `npx vercel --prod`. After that, every push to `main` deploys automatically.

**Live URL:** https://sidequest-ite183.vercel.app

| File | Purpose |
| --- | --- |
| `wsgi.py` | Entry point. Vercel detects its `app` variable. |
| `public/static/` | CSS, JavaScript, fonts, and images, served by Vercel's CDN at `/static/`. |
| `vercel.json` | Selects the Flask preset and runs the function in Seoul (`icn1`), next to the Supabase project. |
| `.vercelignore` | Leaves tests, migrations, and local files out of the deployment. |
| `.python-version` | Selects Python 3.13. |

### Environment variables

Add these in Vercel under **Settings > Environment Variables**, for the **Production** environment only. Mark the last two as sensitive.

| Name | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `APP_ORIGIN` | The live address, such as `https://<project>.vercel.app`, without a trailing slash |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_KEY` | The publishable key. The app refuses secret keys. |
| `FLASK_SECRET_KEY` | A new random value, different from any local one |
| `SESSION_DATABASE_URL` | Supabase **Connect > Transaction pooler** (port 6543) |

In production the app refuses to start when a setting is missing or `APP_ORIGIN` is not `https://`. The function log names the setting. Preview deployments have no settings, so they fail to start on purpose and cannot reach the group's data. Redeploy after changing a variable.

### Supabase settings

1. Apply every file in `supabase/migrations/` in order. See its README.
2. Under **Authentication > URL Configuration**, set **Site URL** to the live address and add `https://<project>.vercel.app/login` and `http://127.0.0.1:5000/login` to **Redirect URLs**.

### Release check

After a deployment, use a test account to check:

- `/health` returns `{"status":"ok"}`, and pages load with their styles and images.
- Registration, sign-out, and sign-in work, and a session survives a redeploy.
- Creating, editing, completing, undoing, and deleting an activity work.
- Calendar, Today's Agenda, monthly goal, and Plant Collection show the right data.
- A profile photo, the theme, and read notifications are still there after signing in again.
- The pages work at desktop and phone widths.

If a credential is ever committed, deleting it from the file is not enough because it stays in the Git history. Replace it in Supabase straight away, then update Vercel and each member's `.env`.

### Schema

| Table | Purpose |
| --- | --- |
| `profiles` | Display name, bio, avatar path or preset, avatar color, appearance, reminder and motion preferences, and timezone. Created automatically by a trigger when a Supabase Auth user signs up. Passwords stay in Supabase Auth. |
| `activities` | Title, category, description, scheduled date and optional time, difficulty, notes, status, previous status for Undo, and completion timestamp. |
| `monthly_goals` | One target per user per month. `month` is the first day of the month. Months without a row use the default target of 20. |
| `plant_collection` | One earned plant per user per month. Not linked to activities, so rewards survive later edits and deletes. |
| `notifications` | Activity reminders and their `read_at` state, stored once per activity, kind, and due date. Deleting an activity deletes its notifications. |

Profile photos go in the private `avatars` storage bucket at `<user id>/<file name>`, limited to 2 MiB of JPEG, PNG, or WebP.

Stored values are lowercase slugs. Templates map them to labels:

| Field | Stored values |
| --- | --- |
| `activities.category` | `academics`, `extracurriculars`, `sidequests` |
| `activities.status` | `scheduled`, `in_progress`, `completed` |
| `activities.difficulty` | `easy`, `medium`, `hard` |
| `profiles.appearance` | `light`, `dark`, `cozy`, `system` |

A completed activity must have `completed_at` and `previous_status` set. An active activity must have both empty. Complete and Undo should update all three columns together.


## Project structure

```text
.
├── .env.example
├── .gitattributes
├── .gitignore
├── .python-version
├── README.md
├── .vercelignore
├── requirements.txt
├── vercel.json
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
│   ├── profiles.py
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
│           ├── account-sync.js
│           ├── activities.js
│           ├── avatars.js
│           ├── preferences.js
│           └── workspace.js
├── supabase/
│   ├── config.toml
│   ├── migrations/
│   │   ├── README.md
│   │   ├── 20261204000100_initial_schema.sql
│   │   ├── 20261204000200_row_level_security.sql
│   │   ├── 20261204000300_profile_photo_storage.sql
│   │   ├── 20261208000100_auth_sessions.sql
│   │   └── 20261222000100_profile_and_notification_persistence.sql
│   └── tests/
│       ├── README.md
│       └── database/owner_isolation.test.sql
└── tests/
    ├── README.md
    ├── account-sync.test.js
    ├── fake_supabase.py
    ├── test_app.py
    ├── test_auth.py
    ├── test_db.py
    └── test_profiles_notifications.py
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
