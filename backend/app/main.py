from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api.deps import Database
from app.api.routes import activities, assistant, audit, auth, customers, deals, imports, leads, users
from app.core.config import settings

app = FastAPI(title="Nextpluse CRM API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)
app.include_router(auth.router, prefix="/api/v1")
app.include_router(customers.router, prefix="/api/v1")
app.include_router(deals.router, prefix="/api/v1")
app.include_router(leads.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(activities.router, prefix="/api/v1")
app.include_router(audit.router, prefix="/api/v1")
app.include_router(assistant.router, prefix="/api/v1")
app.include_router(imports.router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["health"])
def health(db: Database) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


frontend_dir = Path(__file__).resolve().parents[2] / "frontend"
app.mount("/src", StaticFiles(directory=frontend_dir / "src"), name="frontend-assets")


@app.get("/", include_in_schema=False)
def frontend_entry() -> FileResponse:
    return FileResponse(frontend_dir / "index.html")
