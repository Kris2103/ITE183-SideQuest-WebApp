# SideQuest

**Plan well. Live fully.**

[![Python](https://img.shields.io/badge/Python-3.13-blue)](https://www.python.org/)
[![Flask](https://img.shields.io/badge/Flask-3.1-black)](https://flask.palletsprojects.com/)
[![Jinja](https://img.shields.io/badge/Jinja-Templates-b41717)](https://jinja.palletsprojects.com/)
[![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-f7df1e)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Supabase](https://img.shields.io/badge/Supabase-Auth_%26_Postgres-3ecf8e)](https://supabase.com/)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-black)](https://vercel.com/)

SideQuest is a student activity planner for academic work, extracurricular commitments, and personal goals. It brings activities, a calendar, progress insights, and a monthly garden into one workspace.

**Live app:** [sidequest-ite183.vercel.app](https://sidequest-ite183.vercel.app/) <br>
**Figma:** [SideQuest design](https://www.figma.com/design/1tI28EpvAvyMhwEHOgrAge/SideQuest?node-id=0-1) <br>
**Video demo:** _Add the recording link here when available._

## Screenshots

Workspace screenshots use synthetic demo data. Authentication screenshots are captured locally; password recovery screenshots use a preview state and contain no real reset token.

| Sign in | Create account |
| --- | --- |
| <img src="docs/screenshots/sign-in.png" alt="SideQuest sign-in" width="420"> | <img src="docs/screenshots/register.png" alt="SideQuest registration" width="420"> |

| Forgot password | Continue password reset |
| --- | --- |
| <img src="docs/screenshots/forgot-password.png" alt="Request a SideQuest password reset email" width="420"> | <img src="docs/screenshots/recovery-confirmation.png" alt="Confirm a SideQuest password reset link" width="420"> |

| Choose a new password |
| --- |
| <img src="docs/screenshots/new-password.png" alt="Choose a new SideQuest password" width="420"> |

| Overview | Calendar |
| --- | --- |
| <img src="docs/screenshots/overview.png" alt="SideQuest Overview" width="420"> | <img src="docs/screenshots/calendar.png" alt="SideQuest Calendar" width="420"> |

| My Activities | My Garden |
| --- | --- |
| <img src="docs/screenshots/activities.png" alt="SideQuest activities" width="420"> | <img src="docs/screenshots/adventure.png" alt="SideQuest garden and insights" width="420"> |

| Profile &amp; Settings |
| --- |
| <img src="docs/screenshots/settings.png" alt="SideQuest profile and settings" width="420"> |

## What the app does

- Create, edit, complete, undo, delete, search, and filter activities.
- Sort work into Academics, Extracurriculars, and Sidequests, with Easy, Medium, or Hard difficulty.
- Review schedules in the calendar and daily agenda.
- Track completion, set monthly goals, and grow a garden with a saved plant collection.
- Manage profile details, appearance, reminders, and notifications.

### Password recovery

The sign-in page includes **Forgot password?**. SideQuest sends a reset email through Supabase Auth, verifies the one-time recovery token on the server, and lets the user choose a new password. The request response does not reveal whether an email belongs to an account.

## Clone and run locally

Requirements: Git, PowerShell, and Python 3.13.

```powershell
git clone https://github.com/Kris2103/ITE183-SideQuest-WebApp.git
cd ITE183-SideQuest-WebApp
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Add the local Supabase and session database settings to `.env`. Keep the file private; Git ignores it. Public sign-in pages can run without Supabase credentials, while authenticated features need a configured Supabase project.

Start Flask:

```powershell
$env:FLASK_SKIP_DOTENV = "1"
python -m flask --app wsgi:app run
```

Open `http://127.0.0.1:5000/`. The health endpoint is `/health`.

## Configuration and deployment

Vercel hosts the app using the Flask preset in [`vercel.json`](vercel.json), with [`wsgi.py`](wsgi.py) as its entry point. Set these environment variables in the Vercel project’s Production environment:

| Variable | Purpose |
| --- | --- |
| `APP_ENV` | `production` |
| `APP_ORIGIN` | Production HTTPS URL, without a trailing slash |
| `FLASK_SECRET_KEY` | Private key for signing session cookies |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_KEY` | Supabase publishable key |
| `SESSION_DATABASE_URL` | PostgreSQL transaction pooler connection string |

After changing environment variables, redeploy. Configure Supabase Auth’s Site URL and redirect URLs for production and local development. Allow the recovery callback URL `https://your-domain/auth/recovery` (and `http://127.0.0.1:5000/auth/recovery` for local development).

For server-side recovery, update Supabase Auth’s **Reset password** email template so its link sends the token hash to SideQuest:

```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Reset password</a>
```

Keep the `token_hash` and `type=recovery` parameters in the link. The SideQuest callback first shows a confirmation page, then verifies the token after the user submits that page. This avoids consuming the one-time token when an email security scanner prefetches the link. SideQuest stores the temporary recovery session on the server before accepting a new password.

## Project tree

```text
.
├── app/                  Flask app, routes, services, and Jinja templates
├── docs/
│   └── screenshots/      README page screenshots
├── public/static/
│   ├── css/              Stylesheets
│   ├── images/           Icons and illustrations
│   └── js/               Browser scripts
├── supabase/
│   └── migrations/       Ordered database schema changes
├── tests/                Python and JavaScript tests
├── .env.example          Local configuration template
├── requirements.txt      Python dependencies
├── vercel.json           Vercel configuration
└── wsgi.py               Flask deployment entry point
```

## Project documentation

- [Supabase migrations](supabase/migrations/README.md): migration order and application guidance.
- [Testing guide](tests/README.md): what the local Python and JavaScript checks cover and how to run them without connecting to production data.

The app uses Supabase Auth and PostgreSQL with row-level security. Migrations define profiles, activities, monthly goals, plant awards, and notifications. Apply schema changes through the Supabase SQL Editor; do not run `supabase db push` against the shared project.
