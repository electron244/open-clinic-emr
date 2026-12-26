"""Clinic profile, staff, chargeable services and the audit trail."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from ..database import get_db
from ..errors import conflict, invalid
from ..models import AuditEvent, Service, User, Visit
from ..schemas import (ClinicIn, ClinicOut, DoctorOut, ServiceIn, ServiceOut, StaffCreated, StaffIn, StaffUpdate,
                       UserOut)
from ..security import current_user, hash_secret, owner, revoke_sessions, temporary_password
from ..services import audit, clinic_of, get_owned, paginate

router = APIRouter(tags=["Clinic and staff"])


@router.get("/clinic", response_model=ClinicOut)
def read_clinic(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Clinic profile and billing settings."""
    return clinic_of(db, user)


@router.put("/clinic", response_model=ClinicOut)
def update_clinic(body: ClinicIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Change the clinic profile. Owner only."""
    clinic = clinic_of(db, user)
    changes = {k: v for k, v in body.model_dump().items() if getattr(clinic, k) != v}
    for k, v in changes.items():
        setattr(clinic, k, v)
    audit(db, user, "clinic.updated", "clinic", clinic.id, fields=sorted(changes))
    db.commit()
    return clinic


@router.get("/doctors", response_model=list[DoctorOut])
def list_doctors(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Active people who see patients, with their fees."""
    rows = db.scalars(select(User).where(User.clinic_id == user.clinic_id, User.is_active).order_by(User.full_name))
    return [u for u in rows if u.is_clinician]


@router.get("/staff", response_model=list[UserOut])
def list_staff(user: User = Depends(owner), db: Session = Depends(get_db)):
    """Everyone who works here, active or not. Owner only."""
    return db.scalars(select(User).where(User.clinic_id == user.clinic_id)
                      .order_by(User.is_active.desc(), User.full_name)).all()


@router.post("/staff", response_model=StaffCreated, status_code=201)
def add_staff(body: StaffIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Returns a temporary password once. The new person must replace it at first sign-in."""
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise conflict("Someone already uses this email address.", "email_taken")
    temp = temporary_password()
    data = body.model_dump(exclude={"email"})
    member = User(**data, email=email, clinic_id=user.clinic_id, password_hash=hash_secret(temp),
                  must_change_password=True)
    db.add(member)
    db.flush()
    audit(db, user, "staff.added", "user", member.id, role=member.role)
    db.commit()
    return {"user": member, "temporary_password": temp}


@router.patch("/staff/{user_id}", response_model=UserOut)
def update_staff(user_id: str, body: StaffUpdate, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Change a role, details or access. Owner only."""
    member = get_owned(db, User, user_id, user, "Staff member")
    changes = body.model_dump(exclude_unset=True)
    if member.id == user.id and (changes.get("role", "owner") != "owner" or changes.get("is_active") is False):
        raise conflict("You cannot remove your own owner access. Ask another owner to do it.")
    was_clinician = member.is_clinician and member.is_active
    for k, v in changes.items():
        if v is None and k != "fee":
            raise invalid(f"{k.replace('_', ' ')} cannot be empty.")
        setattr(member, k, v)
    if was_clinician and not (member.is_clinician and member.is_active):
        waiting = db.scalar(select(func.count(Visit.id)).where(
            Visit.doctor_id == member.id, Visit.status.in_(["waiting", "in_consultation"])))
        if waiting:
            raise conflict(f"{member.full_name} still has {waiting} patient(s) in the queue. Reassign them first.")
    if "role" in changes or changes.get("is_active") is False:
        revoke_sessions(db, member.id)
    audit(db, user, "staff.updated", "user", member.id, fields=sorted(changes))
    db.commit()
    return member


@router.post("/staff/{user_id}/reset-password", response_model=StaffCreated)
def reset_password(user_id: str, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Issue a new temporary password and sign the person out. Owner only."""
    member = get_owned(db, User, user_id, user, "Staff member")
    if member.id == user.id:
        raise conflict("Change your own password from your account settings.")
    temp = temporary_password()
    member.password_hash, member.must_change_password = hash_secret(temp), True
    member.failed_logins, member.locked_until, member.pin_hash = 0, None, None
    revoke_sessions(db, member.id)
    audit(db, user, "staff.password_reset", "user", member.id)
    db.commit()
    return {"user": member, "temporary_password": temp}


@router.get("/services", response_model=list[ServiceOut])
def list_services(include_inactive: bool = False, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Chargeable services and prices."""
    stmt = select(Service).where(Service.clinic_id == user.clinic_id).order_by(Service.name)
    if not include_inactive:
        stmt = stmt.where(Service.is_active)
    return db.scalars(stmt).all()


def _service_name_free(db, user, name, skip=None):
    row = db.scalar(select(Service).where(Service.clinic_id == user.clinic_id, func.lower(Service.name) == name.lower()))
    if row and row.id != skip:
        raise conflict("A service with this name already exists.")


@router.post("/services", response_model=ServiceOut, status_code=201)
def add_service(body: ServiceIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Add a chargeable service. Owner only."""
    _service_name_free(db, user, body.name)
    row = Service(clinic_id=user.clinic_id, **body.model_dump())
    db.add(row)
    db.flush()
    audit(db, user, "service.added", "service", row.id, price=row.price)
    db.commit()
    return row


@router.put("/services/{service_id}", response_model=ServiceOut)
def update_service(service_id: str, body: ServiceIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Change a name or price, or stop offering it. Old bills keep their price."""
    row = get_owned(db, Service, service_id, user, "Service")
    _service_name_free(db, user, body.name, row.id)
    audit(db, user, "service.updated", "service", row.id, old_price=row.price, price=body.price)
    for k, v in body.model_dump().items():
        setattr(row, k, v)
    db.commit()
    return row


@router.get("/audit")
def audit_trail(entity_id: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(30, ge=1, le=100),
                user: User = Depends(owner), db: Session = Depends(get_db)):
    """Who did what, newest first. Owner only."""
    stmt = (select(AuditEvent).options(joinedload(AuditEvent.actor))
            .where(AuditEvent.clinic_id == user.clinic_id).order_by(AuditEvent.created_at.desc(), AuditEvent.id))
    if entity_id:
        stmt = stmt.where(AuditEvent.entity_id == entity_id)
    rows, total = paginate(db, stmt, page, page_size)
    return {"total": total, "page": page, "page_size": page_size, "items": [
        {"id": e.id, "action": e.action, "entity_type": e.entity_type, "entity_id": e.entity_id, "detail": e.detail,
         "actor": e.actor.full_name if e.actor else None, "created_at": e.created_at} for e in rows]}
