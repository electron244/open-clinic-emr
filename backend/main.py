"""Open Clinic EMR API. Run: python -m uvicorn main:app --port 8000"""
import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import errors
from app.config import settings
from app.database import SessionLocal, get_db
from app.migrate import migrate, pending
from app.routers import auth, billing, clinic, consultations, finance, patients, queue

log = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.auto_migrate:
        migrate()
    current, head = pending()
    if current != head:
        raise RuntimeError("The database is not up to date. Run: python manage.py migrate")
    with SessionLocal() as db:
        code = auth.ensure_setup_code(db)
    if code:
        log.warning("First run. Open the app and enter this setup code to create the clinic owner: %s", code)
    if settings.demo_mode:
        log.warning("DEMO MODE is on. Anyone can sign in. Do not enter real patient details.")
    yield


app = FastAPI(
    title="Open Clinic EMR API",
    version="1.0.0",
    description="Clinic operations for solo doctors and small clinics. Amounts are integer paise. "
    "Send `Authorization: Bearer <token>` from `/api/auth/login`. Errors share one shape: "
    "`{\"error\": {\"code\", \"message\", \"fields\"}}`.",
    lifespan=lifespan,
)
errors.install(app)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_list, allow_methods=["*"],
                   allow_headers=["Authorization", "Content-Type"], max_age=600)


@app.middleware("http")
async def no_store(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"  # keep clinical data out of browser caches
        response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/health", tags=["Health"])
def health(db: Session = Depends(get_db)):
    """Whether the API and its database are working."""
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


api = APIRouter(prefix="/api")
for module in (auth, clinic, patients, queue, consultations, billing, finance):
    api.include_router(module.router)
app.include_router(api)
