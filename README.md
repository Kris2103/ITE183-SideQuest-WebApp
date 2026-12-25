# SideQuest

**Plan well. Live fully.**

[![Python](https://img.shields.io/badge/Python-3.13-blue)](https://www.python.org/)
[![Flask](https://img.shields.io/badge/Flask-3.1-black)](https://flask.palletsprojects.com/)
[![Jinja](https://img.shields.io/badge/Jinja-Templates-b41717)](https://jinja.palletsprojects.com/)
[![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-f7df1e)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Supabase](https://img.shields.io/badge/Supabase-Auth_%26_Postgres-3ecf8e)](https://supabase.com/)
[![Vercel](https://img.shields.io/badge/Deploy-Vercel-black)](https://vercel.com/)

SideQuest is a gamified student activity tracker that helps students organize their academic responsibilities, extracurricular commitments, and personal goals in one place. It provides a centralized workspace for managing activities, planning schedules, and monitoring personal progress.

The application is primarily organized around a desktop workspace, with responsive layouts that adapt to smaller screens.

By combining activity management, calendar planning, progress insights, and plant-growth rewards, SideQuest makes everyday productivity more organized and engaging.

**Live Application:** [sidequest-ite183.vercel.app](https://sidequest-ite183.vercel.app/)  
**Figma Design:** [View Figma design](https://www.figma.com/community/file/1718308847769527315)

---

## Screenshots

The following screenshots showcase the application's interface. Workspace screenshots use synthetic demonstration data.

### Authentication

| Sign In | Create Account |
|---|---|
| <img src="docs/screenshots/sign-in.png" alt="SideQuest sign-in page" width="420"> | <img src="docs/screenshots/register.png" alt="SideQuest registration page" width="420"> |

| Forgot password | Continue password reset |
| --- | --- |
| <img src="docs/screenshots/forgot-password.png" alt="Request a SideQuest password reset email" width="420"> | <img src="docs/screenshots/recovery-confirmation.png" alt="Confirm a SideQuest password reset link" width="420"> |

| Choose a new password |
| --- |
| <img src="docs/screenshots/new-password.png" alt="Choose a new SideQuest password" width="420"> |

### Main Workspace

| Overview | Calendar |
|---|---|
| <img src="docs/screenshots/overview.png" alt="SideQuest overview dashboard" width="420"> | <img src="docs/screenshots/calendar.png" alt="SideQuest calendar" width="420"> |

| My Activities | Your Adventure |
|---|---|
| <img src="docs/screenshots/activities.png" alt="SideQuest activity management" width="420"> | <img src="docs/screenshots/adventure.png" alt="SideQuest garden and activity insights" width="420"> |

### Profile and Settings

<img src="docs/screenshots/settings.png" alt="SideQuest profile and settings" width="600">

---

## Project Objectives

SideQuest aims to:

- Help students organize academic and extracurricular responsibilities.
- Provide a centralized space for scheduling and managing activities.
- Encourage consistent progress through monthly goals and activity tracking.
- Make productivity more engaging through a gamified plant-growth and achievement system.
- Give students a clearer overview of their schedules and accomplishments.

## Features

SideQuest is designed primarily as a desktop workspace, with responsive layouts that also support tablets and mobile devices. This allows students to review their calendars, manage activities, and adjust settings while on the go.

### 1. Overview Dashboard
- View a summary of activities and upcoming responsibilities.
- Monitor monthly progress and accomplishments.
- Access important sections of the application from one workspace.

### 2. Calendar
- View scheduled activities through a monthly calendar.
- Navigate between months and review daily agendas.
- Keep track of deadlines and upcoming responsibilities.

### 3. My Activities
- Create, view, edit, and delete activities.
- Organize activities into Academics, Extracurriculars, and Sidequests.
- Set due dates, difficulty levels, and descriptions.
- Manage activity statuses: Scheduled, In Progress, and Completed.
- Search and filter activities by category and status.

### 4. Your Adventure
- Monitor activity completion and monthly progress.
- Set and track monthly activity goals.
- View progress insights and personal accomplishments.

### 5. My Garden
- Grow plants through completed activities and monthly goals.
- Monitor plant growth stages and monthly achievements.
- View previously collected plant rewards.
- Automatically receive eligible plant achievements.

### 6. Profile and Settings
- Manage profile information and preferences.
- Customize the application's appearance.
- Choose between Light, Dark, Cozy, and System themes.
- Manage account settings and sessions.

### 7. Authentication
- Create an account and sign in securely.
- Manage authenticated sessions.
- Request password recovery and set a new password through Supabase Authentication.

---

## Technologies Used

| Technology | Purpose |
|---|---|
| Python 3.13 | Backend programming |
| Flask 3.1 | Web application framework |
| Jinja | Server-rendered templates |
| HTML5 | Application structure |
| CSS3 | Styling and responsive layouts |
| Vanilla JavaScript | Frontend interactions |
| Supabase Auth | User authentication |
| PostgreSQL | Relational database and persistent storage |
| Gunicorn | Python application server |
| Vercel | Application hosting |
| Git and GitHub | Version control and collaboration |

## Getting Started

Follow these instructions to run SideQuest locally.

### Prerequisites

Make sure you have the following installed:

- Git
- Python 3.13
- PowerShell (Windows)
- Node.js (for JavaScript tests)

### 1. Clone the Repository

```powershell
git clone https://github.com/Kris2103/ITE183-SideQuest-WebApp.git
cd ITE183-SideQuest-WebApp
```

### 2. Create a Virtual Environment

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

### 3. Install Dependencies

```powershell
python -m pip install -r requirements.txt
```

### 4. Configure Environment Variables

Create a local environment file from the provided template:

```powershell
Copy-Item .env.example .env
```

Configure the required values in `.env`:

| Variable | Description |
|---|---|
| `APP_ENV` | Application environment |
| `APP_ORIGIN` | Application's local or production URL |
| `FLASK_SECRET_KEY` | Secret key used for session security |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_KEY` | Supabase publishable or anon key, as configured |
| `SESSION_DATABASE_URL` | PostgreSQL connection string for session storage |

Use the credentials and connection details provided for the group project.

**Important:** Keep `.env` private. Never commit credentials, secret keys, or database connection strings to GitHub.

### 5. Run the Application

Start the Flask development server:

```powershell
$env:FLASK_SKIP_DOTENV = "1"
python -m flask --app wsgi:app run
```

Open your browser and visit:

**http://127.0.0.1:5000/**

The application health endpoint is available at `/health`.

---

## Configuration and Deployment

SideQuest is hosted on Vercel using the Flask application configuration in `vercel.json` and `wsgi.py` as its entry point.

Configure the following environment variables in the Vercel project's Production environment:

| Variable | Description |
|---|---|
| `APP_ENV` | Set to `production` |
| `APP_ORIGIN` | Production HTTPS application URL, without a trailing slash |
| `FLASK_SECRET_KEY` | Private session-signing key |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_KEY` | Supabase publishable key |
| `SESSION_DATABASE_URL` | PostgreSQL transaction pooler connection string |

After updating environment variables, redeploy the application.

### Supabase Authentication Configuration

Configure the Supabase Authentication Site URL and redirect URLs for both production and local development.

Include the appropriate password recovery callback URLs:

- Production: `https://your-domain/auth/recovery`
- Local: `http://127.0.0.1:5000/auth/recovery`

For password recovery emails, configure the Supabase Reset Password email template to use the application's recovery callback. Follow the authentication configuration used by the project.

---

## Testing

SideQuest includes automated tests for backend functionality, application routes, database interactions, and frontend behavior.

### Python Tests

Run the Python test suite:

```powershell
python -m unittest discover -s tests -v
```

### JavaScript Tests

Run the JavaScript test suite:

```powershell
node --test
```

---

## Project Structure

```text
ITE183-SideQuest-WebApp/
│
├── app/
│   ├── templates/          Jinja HTML templates
│   ├── static/             Application-specific resources
│   ├── routes and services Backend application modules
│   └── ...
│
├── public/
│   └── static/
│       ├── css/            Stylesheets
│       ├── images/         Icons and illustrations
│       └── js/             Frontend scripts
│
├── docs/
│   └── screenshots/        README screenshots
│
├── supabase/
│   └── migrations/         Database schema migrations
│
├── tests/                  Python and JavaScript tests
│
├── .env.example            Environment configuration template
├── requirements.txt        Python dependencies
├── vercel.json             Vercel configuration
└── wsgi.py                 Flask application entry point
```

*Note: The project structure above is a simplified overview of the main directories.*
