# Pulse CRM — Setup and Development Guide

This guide explains how to run the project from a fresh clone on Windows using PowerShell. The repository has two cooperating components:

- `frontend/`: static vanilla HTML, CSS, and JavaScript served by FastAPI.
- `backend/`: FastAPI, SQLAlchemy, and Alembic.

The backend serves the frontend and API from the same origin. The frontend does not use a bundler or mock CRM records.

## Requirements

- Git
- Python 3.11 or newer
- MySQL 8 or compatible, for backend development

The backend API tests use SQLite and do not need a running MySQL server.

## Clone the repository

Open PowerShell and clone the repository:

```powershell
git clone <repository-url>
cd CRM
```

Replace `<repository-url>` with the repository's clone URL. If Git creates a folder with a different name, change into that folder.

## Run the application

### 1. Create a MySQL database

Start MySQL and connect using an administrative account. Run SQL similar to:

```sql
CREATE DATABASE pulse_crm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'pulsecrm'@'localhost' IDENTIFIED BY 'replace-with-a-unique-password';
GRANT ALL PRIVILEGES ON pulse_crm.* TO 'pulsecrm'@'localhost';
```

Use a unique local password. Do not commit real database credentials.

### 2. Configure and start the backend

In the first PowerShell terminal, from the repository root:

```powershell
cd backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

If PowerShell prevents virtual-environment activation, either allow activation for the current user according to your machine's policy, or use the virtual environment's executables directly:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Edit `backend/.env` and set the database URL and a private JWT signing secret:

```dotenv
DATABASE_URL=mysql+pymysql://pulsecrm:replace-with-a-unique-password@127.0.0.1:3306/pulse_crm?charset=utf8mb4
JWT_SECRET=replace-with-at-least-32-random-characters
JWT_EXPIRE_MINUTES=30
CORS_ORIGINS=http://localhost:8000,http://127.0.0.1:8000
```

If the database password contains URL-reserved characters (for example `@`, `:`, `/`, or `#`), URL-encode those characters in `DATABASE_URL`. Keep `.env` private; it is for local use and must not be committed.

Generate a suitable JWT secret from the `backend` directory with:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Apply database migrations and launch the API:

```powershell
python -m alembic upgrade head
python -m uvicorn app.main:app --reload
```

The application runs at `http://127.0.0.1:8000`. Interactive API documentation is at `http://127.0.0.1:8000/docs`; the health endpoint is `http://127.0.0.1:8000/api/v1/health`.

Open `http://127.0.0.1:8000` to use the frontend. No separate frontend server, Node.js, or build step is required.

Register a new workspace and administrator through the app, or sign in with an existing API account. Authentication, customers, leads, and deals use tenant-scoped API records; dashboard summaries are calculated from those records.

## Backend API

All endpoints are prefixed with `/api/v1`. Authenticated endpoints require `Authorization: Bearer <access-token>`.

| Method | Endpoint | Access and purpose |
| --- | --- | --- |
| `GET` | `/health` | Database connectivity health check |
| `POST` | `/auth/register` | Create a workspace, its first administrator, and an access token |
| `POST` | `/auth/login` | Authenticate and return an access token |
| `GET` | `/auth/me` | Return the current user and workspace |
| `GET`, `POST` | `/customers` | List or create customers in the current workspace |
| `GET`, `PATCH`, `DELETE` | `/customers/{id}` | Read, update, or delete a workspace customer |
| `GET`, `POST` | `/leads` | List or create leads (admin, manager, or sales role) |
| `GET`, `PATCH`, `DELETE` | `/leads/{id}` | Read, update, or delete a lead (admin, manager, or sales role) |
| `GET`, `POST` | `/deals` | Paginated, searchable, stage-filtered deal list or create a deal (admin, manager, or sales role) |
| `GET`, `PATCH`, `DELETE` | `/deals/{id}` | Read, update, or delete a workspace deal (admin, manager, or sales role) |
| `GET` | `/users` | List workspace users (admin only) |
| `GET` | `/users/{id}` | Read a workspace user (admin only) |
| `PATCH` | `/users/{id}` | Update a workspace user's role or active membership (admin only) |

Customer, lead, and deal access is scoped to the authenticated user's workspace. Lead and deal access is additionally restricted by role. A deal can optionally reference a customer in the same workspace; cross-workspace customer associations are rejected.

## Run checks

### Backend tests

From the repository root:

```powershell
cd backend
python -m pytest -q
```

The test configuration uses an in-memory SQLite database, so these tests do not modify the MySQL database.

## Common issues

- **Frontend cannot reach the API:** Open the app through the backend at `http://127.0.0.1:8000`, rather than opening `index.html` directly from disk, and confirm the backend is running.
- **CORS error in the browser:** The bundled frontend uses the same origin as the API. For external clients, add their exact origin to `CORS_ORIGINS` in `backend/.env`, then restart the API.
- **Backend cannot connect to MySQL:** Check that MySQL is running, the database and user exist, and the `DATABASE_URL` credentials and port are correct.
- **Database tables are missing:** Run `python -m alembic upgrade head` from the `backend` directory after configuring its environment.
- **A port is already in use:** Stop the existing process or configure a different backend port.
- **Python commands are not found:** Confirm the `backend` directory is active and install the backend dependencies.

## Current scope

This is an MVP, not a production-ready hosted SaaS. The current frontend covers dashboard, customers, leads, deals, reports, team management, auth, and settings. Separate accounts and contacts, activities, products, campaigns, notifications, and PDF reporting still need backend APIs and frontend workflows. Invitations, billing, password reset and email verification, refresh-token rotation, rate limiting, audit logging, production deployment, and operational monitoring are also not implemented.
