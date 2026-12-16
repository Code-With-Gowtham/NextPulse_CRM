# Nextpluse CRM

Nextpluse CRM is a browser-based CRM built with HTML, CSS, and vanilla JavaScript, backed by a FastAPI API. It includes role-based customer, lead, and deal workflows, team invitations, activities, CSV import/export, audit history, rules-based Next Best Action recommendations, and a deterministic internal CRM assistant.

The frontend requires the API; it does not fall back to hardcoded CRM records. Its dashboard and reports are calculated from authenticated customer, lead, and deal API records. This is a working MVP, not a complete enterprise CRM.

## Contents

- [Features](#features)
- [How the application works](#how-the-application-works)
- [Technology](#technology)
- [Repository layout](#repository-layout)
- [Requirements](#requirements)
- [Clone and run the project](#clone-and-run-the-project)
- [Run the full application with MySQL](#run-the-full-application-with-mysql)
- [Configuration reference](#configuration-reference)
- [Demo accounts](#demo-accounts)
- [Backend API](#backend-api)
- [Data model and access control](#data-model-and-access-control)
- [Validation and tests](#validation-and-tests)
- [Troubleshooting](#troubleshooting)
- [Known limitations and production checklist](#known-limitations-and-production-checklist)

## Features

### CRM pages

- **Dashboard:** workspace totals, open pipeline value, conversion rate, and deal stages derived from API records.
- **Leads:** searchable, sortable, paginated lead list; create/edit/delete, status, scoring, CSV import/export, owner assignment, and lead-to-customer conversion (optionally with a deal).
- **Customers:** sortable, paginated customer records with create/edit/delete, search, churn indicators, owner assignment, and CSV import/export.
- **Deals:** stage-based Kanban board, drag-and-drop or keyboard-accessible stage changes, owner assignment, CRUD, and CSV export.
- **Activities:** attach tasks, notes, calls, emails, and meetings to customer, lead, or deal records; assign owners and track completion.
- **Next Best Action:** explainable rules surface high churn risk, high-intent or stale leads, approaching deal close dates, and overdue activities.
- **CRM assistant:** internal deterministic answers summarize records and follow-ups visible to the signed-in role; no external AI credentials or data transfer.
- **Reports:** summaries and CSV exports for records returned by the API.
- **Team management:** admins invite members by email, assign roles, and update membership roles/status. Invitees set their own password through a one-time expiring link.
- **Audit history:** administrators can view tenant-scoped record and team changes.
- **Authentication and settings:** workspace registration, login, session restore, sign-out, profile details, and persistent light/dark theme preference.

This is an MVP. Separate Accounts, Products, Campaigns, notifications, and PDF reporting are not included.

## How the application works

The project has two cooperating components:

1. **Frontend (`frontend/`)** — A static HTML/CSS/JavaScript single-page application served directly by FastAPI. It sends same-origin requests to `/api/v1` and attaches the session bearer token to authenticated requests. There is no bundler or mock-data fallback.
2. **Backend (`backend/`)** — FastAPI serves the frontend files and JSON API. Pydantic validates input and output, SQLAlchemy accesses the relational database, and Alembic manages schema migrations. The backend issues short-lived JWT bearer access tokens.

The application runs from one origin, normally `http://127.0.0.1:8000`; the frontend calls the API at that same origin.

Registration creates a workspace, its first administrator, and a token. Login returns a token and user profile. Customer, lead, deal, and activity records are scoped to the token's workspace. Invitations are delivered through configured SMTP; passwords are chosen by invitees. Next Best Action and CRM assistant responses are rule-based and use only tenant-scoped records.

## Technology

| Area | Technologies |
| --- | --- |
| Frontend | HTML5, CSS3, vanilla JavaScript |
| Backend | Python, FastAPI, Pydantic, SQLAlchemy |
| Database and migrations | MySQL with PyMySQL, Alembic |
| Authentication | JWT bearer access tokens, Argon2 password hashing through `pwdlib` |
| Backend test database | In-memory SQLite with pytest |

## Repository layout

```text
.
├── frontend/
│   ├── src/
│   │   ├── api.js            Authenticated Fetch API client
│   │   ├── main.js           SPA navigation, views, and CRM interactions
│   │   └── style.css         Responsive theme and shared components
│   └── index.html            Static HTML entry point
├── backend/
│   ├── app/
│   │   ├── api/routes/       Auth, CRM records, activities, imports, insights
│   │   ├── core/             Settings, security, audit, and SMTP helpers
│   │   ├── db.py             SQLAlchemy engine and session dependency
│   │   ├── main.py           FastAPI API and static frontend serving
│   │   ├── models.py         Tenants, members, CRM records, activities, audit
│   │   └── schemas.py        Validated API request/response models
│   ├── migrations/           Alembic environment and schema revisions
│   ├── tests/                API integration tests
│   ├── .env.example          Backend environment template
│   ├── alembic.ini
│   └── requirements.txt
├── .gitignore
└── README.md                 Project, setup, API, and development guide
```

## Requirements

- Git
- Python 3.11 or newer
- MySQL 8 or a compatible MySQL server

The backend test suite uses SQLite, so tests do not require a running MySQL server.

## Clone and run the project

Open PowerShell and clone the repository:

```powershell
git clone <repository-url>
cd CRM
```

Replace `<repository-url>` with the clone URL. If Git creates a folder with a different name, change into that directory.

Follow the setup below to configure the database and start the application. The backend serves the frontend at `http://127.0.0.1:8000`; no Node.js installation or frontend build step is required.

## Run the full application with MySQL

The commands below assume the terminal starts in the cloned repository root.

### 1. Create a database and app user

Start MySQL, connect as a database administrator, and run SQL similar to this:

```sql
CREATE DATABASE pulse_crm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'pulsecrm'@'localhost' IDENTIFIED BY 'replace-with-a-unique-local-password';
GRANT ALL PRIVILEGES ON pulse_crm.* TO 'pulsecrm'@'localhost';
```

Use a unique local password. Do not add real credentials to source control.

### 2. Install and configure the backend

In the first PowerShell terminal:

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

If activation is blocked by your PowerShell execution policy, use the virtual environment executable directly:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Edit `backend/.env`. Set `DATABASE_URL` to the MySQL database/user you created and set a private JWT secret of at least 32 characters:

```dotenv
DATABASE_URL=mysql+pymysql://pulsecrm:replace-with-your-password@127.0.0.1:3306/pulse_crm?charset=utf8mb4
JWT_SECRET=replace-with-a-private-random-secret-of-at-least-32-characters
JWT_EXPIRE_MINUTES=30
CORS_ORIGINS=http://localhost:8000,http://127.0.0.1:8000
```

Generate a random JWT secret from the `backend` directory:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

If the MySQL password contains URL-reserved characters such as `@`, `:`, `/`, or `#`, URL-encode those characters in `DATABASE_URL`. Keep `backend/.env` private and never commit it.

Apply the database schema and start the API:

```powershell
python -m alembic upgrade head
python -m uvicorn app.main:app --reload
```

Keep this terminal open. The application is at `http://127.0.0.1:8000`; interactive Swagger documentation is at `http://127.0.0.1:8000/docs`. The health check is `http://127.0.0.1:8000/api/v1/health`.

Open `http://127.0.0.1:8000` and register a workspace or sign in with an account already stored in the configured API database.

## Configuration reference

### Backend: `backend/.env`

| Variable | Purpose | Example |
| --- | --- | --- |
| `DATABASE_URL` | SQLAlchemy connection URL for the backend database | `mysql+pymysql://pulsecrm:replace-with-your-password@127.0.0.1:3306/pulse_crm?charset=utf8mb4` |
| `JWT_SECRET` | Secret used to sign and validate access tokens; at least 32 characters | Generate a private random value |
| `JWT_EXPIRE_MINUTES` | Access-token lifetime in minutes | `30` |
| `CORS_ORIGINS` | Comma-separated origins allowed to call the API from other sites | `http://localhost:8000,http://127.0.0.1:8000` |
| `APP_BASE_URL` | Public base URL included in invitation links | `http://127.0.0.1:8000` |
| `INVITATION_EXPIRE_HOURS` | One-time invitation lifetime, from 1 to 168 hours | `72` |
| `SMTP_HOST`, `SMTP_PORT` | SMTP server address and port; required for team invitations | `smtp.example.com`, `587` |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | Optional SMTP authentication; keep credentials only in the local `.env` | Provider-specific |
| `SMTP_FROM_EMAIL` | Sender address for invitation emails | `crm@example.com` |
| `SMTP_STARTTLS` | Upgrade SMTP connections with STARTTLS (required when credentials are used) | `true` |

Team invitations are disabled until `SMTP_HOST` and `SMTP_FROM_EMAIL` are configured. Never put SMTP credentials in source control or chat. The frontend uses the same origin as the API and has no separate environment file.

There are no demo accounts. Register a workspace or use an account already stored in the configured API database. The first account registered to a new workspace receives the administrator role.

## Backend API

All routes are prefixed with `/api/v1`. Authenticated routes require this HTTP header:

```http
Authorization: Bearer <access-token>
```

| Method | Endpoint | Authentication/role | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | None | Check API and database connection |
| `POST` | `/auth/register` | Public | Create an organization, initial admin, and access token |
| `POST` | `/auth/login` | Public | Validate credentials and issue access token |
| `GET` | `/auth/me` | Authenticated | Return the current user and workspace |
| `GET` | `/customers` | Authenticated | List customers in the active workspace |
| `POST` | `/customers` | Authenticated | Create a customer in the active workspace |
| `GET` | `/customers/{id}` | Authenticated | Read a customer in the active workspace |
| `PATCH` | `/customers/{id}` | Authenticated | Update a customer in the active workspace |
| `DELETE` | `/customers/{id}` | Authenticated | Delete a customer in the active workspace |
| `GET` | `/leads` | Admin, manager, sales | List leads in the active workspace |
| `POST` | `/leads` | Admin, manager, sales | Create a lead in the active workspace |
| `GET` | `/leads/{id}` | Admin, manager, sales | Read a lead in the active workspace |
| `PATCH` | `/leads/{id}` | Admin, manager, sales | Update a lead in the active workspace |
| `DELETE` | `/leads/{id}` | Admin, manager, sales | Delete a lead in the active workspace |
| `POST` | `/leads/{id}/convert` | Admin, manager, sales | Convert a lead once to a customer; optionally create a deal |
| `GET`, `POST` | `/deals` | Admin, manager, sales | Paginated/filterable deal list or create a deal |
| `GET`, `PATCH`, `DELETE` | `/deals/{id}` | Admin, manager, sales | Read, update, or delete a deal |
| `GET` | `/users` | Admin | List workspace members |
| `POST` | `/users` | Admin | Create a workspace member with a role and initial password |
| `GET` | `/users/{id}` | Admin | Read a workspace member |
| `PATCH` | `/users/{id}` | Admin | Change a workspace member's role or active state |
| `GET` | `/users/directory` | Authenticated | List active workspace members for assignment |
| `POST` | `/users/invitations` | Admin | Send a role-based, expiring email invitation |
| `POST` | `/users/invitations/accept` | Public | Accept a one-time invitation and choose a password |
| `GET`, `POST` | `/activities` | Authenticated, tenant/role scoped | List or create notes, calls, meetings, tasks, and emails |
| `PATCH`, `DELETE` | `/activities/{id}` | Authenticated, tenant/role scoped | Update or remove an activity |
| `POST` | `/imports/customers`, `/imports/leads` | Authenticated; leads require sales access | Import UTF-8 CSV files up to 5 MB and 1,000 rows |
| `GET` | `/insights/next-best-actions` | Authenticated, role scoped | Return explainable rule-based recommendations |
| `POST` | `/assistant/chat` | Authenticated | Return deterministic workspace summaries |
| `GET` | `/audit-events` | Admin | List recent audit events for the workspace |

Workspace registration requires name, email, password (at least 12 characters), and organization name. Invitations require configured SMTP; accepted invitation tokens expire and can only be used once. CSV import reports individual row errors while importing valid rows. API request schemas validate field types, lengths, and domain values; duplicate workspace-local customer/lead emails return a conflict response.

## Data model and access control

The SQLAlchemy models are:

- **Organization:** a workspace/tenant.
- **User:** a globally unique email and password hash for an account.
- **Membership:** the user's role and active state in an organization.
- **Customer:** customer profile and CRM summary fields associated with an organization.
- **Lead:** sales lead details associated with an organization.
- **Deal:** sales opportunity with stage, amount, probability, expected close date, and optional workspace customer association.
- **Activity:** task or interaction attached to an organization-scoped CRM record.
- **Invitation:** expiring, single-use token hash, invited role, and acceptance state.
- **Audit event:** organization-scoped event and structured details for important changes.

Roles supported by the API are `admin`, `manager`, `sales`, and `support`. Every authenticated request resolves its user and active membership from a signed JWT and the database. Customer, lead, and deal queries use the authenticated organization ID rather than accepting a tenant ID from the request. A user from a different workspace cannot access another workspace's records by guessing their IDs. Customer endpoints are available to all active workspace roles; lead and deal endpoints are restricted to admin, manager, and sales roles; user-management endpoints are restricted to admins.

Customer and lead email addresses are unique within each workspace. User email addresses are globally unique. Passwords are stored as hashes, never in plaintext.

## Validation and tests

Run the backend API integration tests from the repository root:

```powershell
cd backend
python -m pytest -q
```

The test setup overrides database access with an in-memory SQLite database and covers API health, frontend asset serving, registration/login, authentication failures, tenant isolation, customer/lead/deal CRUD, deal search and pagination, role authorization, team invitations, CSV validation, activity access, conversion, and recommendation/chat behavior.

## Troubleshooting

- **Frontend cannot connect to the API:** Open the app through the backend at `http://127.0.0.1:8000`, rather than opening `index.html` directly from disk, and confirm the backend is running.
- **Browser reports a CORS error:** The bundled frontend uses the same origin as the API. For external clients, add their exact origin (including scheme, host, and port) to `CORS_ORIGINS` in `backend/.env`, then restart FastAPI.
- **MySQL connection fails:** Check that MySQL is running, the database and app user exist, and the URL uses the right host, port, username, password, and database name.
- **Tables are missing:** From `backend/`, activate the backend virtual environment and run `python -m alembic upgrade head`.
- **Port is already in use:** Stop the other service or configure another backend port.
- **Python commands are not found:** Install Python and ensure its executable is on `PATH`. Run Alembic/Uvicorn commands from `backend/`.
- **PowerShell blocks venv activation:** Use the `.venv\Scripts\python.exe` executable directly or update the execution policy according to your environment's security requirements.

## Known limitations and production checklist

The project is currently an MVP. Dashboard and reports use loaded records; there is no PDF export or general-purpose analytics service. The CRM assistant is rule-based, not a generative AI chatbot. There is no billing, password reset, email verification, refresh-token rotation, rate limiting, or production deployment/monitoring configuration.

Before production use, add and review the missing product/security controls, use managed secrets and HTTPS, set production CORS origins explicitly, configure database backups and migrations, and complete a security and operational review.
