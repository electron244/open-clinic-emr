"""Rules shared by several routers."""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .database import IS_SQLITE
from .errors import invalid, not_found
from .models import AuditEvent, Clinic, Counter, User


def next_number(db: Session, scope: str) -> int:
    """Atomic increment in one statement, so two requests never get the same number."""
    insert = sqlite_insert if IS_SQLITE else pg_insert
    stmt = insert(Counter).values(scope=scope, value=1)
    stmt = stmt.on_conflict_do_update(index_elements=[Counter.scope], set_={"value": Counter.value + 1})
    return db.scalar(stmt.returning(Counter.value))


def audit(db: Session, user: User, action: str, entity_type: str, entity_id: str, **detail) -> None:
    db.add(AuditEvent(clinic_id=user.clinic_id, actor_id=user.id, action=action,
                      entity_type=entity_type, entity_id=entity_id, detail=detail))


def get_owned(db: Session, model, entity_id: str, user: User, label: str):
    """Load a row from the user's own clinic. Other clinics' rows look like they do not exist."""
    row = db.get(model, entity_id)
    if row is None or row.clinic_id != user.clinic_id:
        raise not_found(label)
    return row


def get_doctor(db: Session, doctor_id: str, user: User) -> User:
    doc = get_owned(db, User, doctor_id, user, "Doctor")
    if not doc.is_clinician or not doc.is_active:
        raise invalid("Choose an active doctor.")
    return doc


def clinic_of(db: Session, user: User) -> Clinic:
    return db.get(Clinic, user.clinic_id)


def clinic_today(clinic: Clinic) -> date:
    return datetime.now(ZoneInfo(clinic.timezone)).date()


def day_bounds(clinic: Clinic, first: date, last: date) -> tuple[datetime, datetime]:
    """UTC start (inclusive) and end (exclusive) of a range of clinic-local days."""
    tz = ZoneInfo(clinic.timezone)
    start = datetime.combine(first, time.min, tz).astimezone(timezone.utc)
    end = datetime.combine(last + timedelta(days=1), time.min, tz).astimezone(timezone.utc)
    return start, end


def paginate(db: Session, stmt, page: int, page_size: int) -> tuple[list, int]:
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    return list(db.scalars(stmt.limit(page_size).offset((page - 1) * page_size))), total


def like(term: str) -> str:
    escaped = term.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def audit_read(user: User, action: str, entity_type: str, entity_id: str) -> None:
    """Record that a clinical record was opened, at most once every 10 minutes per person.

    Uses its own short write transaction because GET requests are read-only."""
    from .database import utcnow, write_session

    db = write_session()
    try:
        recent = db.scalar(select(AuditEvent.id).where(
            AuditEvent.actor_id == user.id, AuditEvent.action == action, AuditEvent.entity_id == entity_id,
            AuditEvent.created_at > utcnow() - timedelta(minutes=10)).limit(1))
        if not recent:
            audit(db, user, action, entity_type, entity_id)
            db.commit()
    finally:
        db.close()
