"""Patient register. Clinical fields are only sent to, and accepted from, clinicians."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from ..database import get_db, utcnow
from ..errors import conflict, forbidden
from ..models import Appointment, Consultation, Patient, User, Visit
from ..schemas import (ClinicalProfile, Page, PatientIn, PatientOut, PatientSummary, ReasonIn, Vitals)
from ..security import clinician, current_user
from ..services import audit, audit_read, clinic_of, get_owned, like, next_number, paginate

router = APIRouter(prefix="/patients", tags=["Patients"])


def patient_out(p: Patient, user: User) -> PatientOut:
    out = PatientOut.model_validate({**{k: getattr(p, k) for k in PatientOut.model_fields if k != "clinical"}})
    if user.is_clinician:
        out.clinical = ClinicalProfile.model_validate(p)
    return out


def _duplicates(db: Session, user: User, body: PatientIn, skip: str | None = None) -> list[Patient]:
    same_name = func.lower(Patient.full_name) == body.full_name.lower()
    same_dob = Patient.date_of_birth == body.date_of_birth
    same_phone = Patient.phone == body.phone
    stmt = select(Patient).where(
        Patient.clinic_id == user.clinic_id,
        or_(same_name & same_dob, same_phone & same_dob, same_name & same_phone)).limit(5)
    return [p for p in db.scalars(stmt) if p.id != skip]


@router.get("", response_model=Page)
def list_patients(q: str = "", sex: str | None = Query(None, pattern="^(female|male|other)$"), archived: bool = False,
                  seen_by_me: bool = False, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Search and filter the register, one page at a time."""
    stmt = select(Patient).where(Patient.clinic_id == user.clinic_id)
    stmt = stmt.where(Patient.archived_at.is_not(None) if archived else Patient.archived_at.is_(None))
    if q.strip():
        term = like(q)
        phone = like(q.replace(" ", "").replace("-", ""))
        stmt = stmt.where(or_(Patient.full_name.ilike(term, escape="\\"), Patient.code.ilike(term, escape="\\"),
                              Patient.phone.like(phone, escape="\\")))
    if sex:
        stmt = stmt.where(Patient.sex == sex)
    if seen_by_me:
        stmt = stmt.where(Patient.id.in_(select(Visit.patient_id).where(Visit.doctor_id == user.id)))
    rows, total = paginate(db, stmt.order_by(Patient.full_name, Patient.id), page, page_size)
    return {"items": [PatientSummary.model_validate(p) for p in rows], "total": total, "page": page, "page_size": page_size}


@router.post("", response_model=PatientOut, status_code=201)
def register(body: PatientIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Register a patient. Warns if a similar one exists."""
    if body.clinical and not user.is_clinician:
        raise forbidden("Only clinicians can record clinical details.")
    if not body.confirm_duplicate and (dupes := _duplicates(db, user, body)):
        raise conflict("A similar patient is already registered.", "possible_duplicate", {
            "patients": [PatientSummary.model_validate(p).model_dump(mode="json") for p in dupes]})
    data = body.model_dump(exclude={"clinical", "confirm_duplicate"})
    clinical = body.clinical.model_dump() if body.clinical else {}
    number = next_number(db, f"{user.clinic_id}:patient")
    p = Patient(**data, **clinical, clinic_id=user.clinic_id, created_by=user.id, code=f"P-{number:05d}")
    db.add(p)
    db.flush()
    audit(db, user, "patient.registered", "patient", p.id)
    db.commit()
    return patient_out(p, user)


@router.get("/{patient_id}", response_model=PatientOut)
def read(patient_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """One patient. Medical details are included for clinicians only."""
    return patient_out(get_owned(db, Patient, patient_id, user, "Patient"), user)


@router.put("/{patient_id}", response_model=PatientOut)
def update(patient_id: str, body: PatientIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Change patient details. Medical details need a clinician."""
    p = get_owned(db, Patient, patient_id, user, "Patient")
    if p.archived_at:
        raise conflict("Restore this patient before editing.")
    if body.clinical and not user.is_clinician:
        raise forbidden("Only clinicians can record clinical details.")
    if not body.confirm_duplicate and (dupes := _duplicates(db, user, body, p.id)):
        raise conflict("Another patient has the same details.", "possible_duplicate", {
            "patients": [PatientSummary.model_validate(d).model_dump(mode="json") for d in dupes]})
    data = body.model_dump(exclude={"clinical", "confirm_duplicate"}) | (body.clinical.model_dump() if body.clinical else {})
    changed = sorted(k for k, v in data.items() if getattr(p, k) != v)
    for k in changed:
        setattr(p, k, data[k])
    if changed:
        audit(db, user, "patient.updated", "patient", p.id, fields=changed)
    db.commit()
    return patient_out(p, user)


@router.post("/{patient_id}/archive", response_model=PatientOut)
def archive(patient_id: str, body: ReasonIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Hides a record from the register. Nothing is deleted."""
    p = get_owned(db, Patient, patient_id, user, "Patient")
    if user.role == "receptionist":
        raise forbidden("Ask a doctor or the clinic owner to archive a patient.")
    if db.scalar(select(Visit.id).where(Visit.patient_id == p.id, Visit.status.in_(["waiting", "in_consultation"]))):
        raise conflict("This patient is in the queue. Finish or cancel the visit first.")
    p.archived_at = p.archived_at or utcnow()
    audit(db, user, "patient.archived", "patient", p.id, reason=body.reason)
    db.commit()
    return patient_out(p, user)


@router.post("/{patient_id}/restore", response_model=PatientOut)
def restore(patient_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Bring an archived patient back to the register."""
    p = get_owned(db, Patient, patient_id, user, "Patient")
    if user.role == "receptionist":
        raise forbidden("Ask a doctor or the clinic owner to restore a patient.")
    p.archived_at = None
    audit(db, user, "patient.restored", "patient", p.id)
    db.commit()
    return patient_out(p, user)


@router.get("/{patient_id}/visits")
def visits(patient_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Administrative history: visits and appointments, without clinical content."""
    p = get_owned(db, Patient, patient_id, user, "Patient")
    prefix = clinic_of(db, user).token_prefix
    vs = db.scalars(select(Visit).options(joinedload(Visit.doctor)).where(Visit.patient_id == p.id)
                    .order_by(Visit.checked_in_at.desc()).limit(100))
    ap = db.scalars(select(Appointment).options(joinedload(Appointment.doctor)).where(Appointment.patient_id == p.id)
                    .order_by(Appointment.starts_at.desc()).limit(100))
    return {
        "visits": [{"id": v.id, "date": v.queue_date, "token": f"{prefix}{v.token_number}", "status": v.status,
                    "doctor": v.doctor.full_name, "reason": v.reason} for v in vs],
        "appointments": [{"id": a.id, "starts_at": a.starts_at, "status": a.status, "doctor": a.doctor.full_name,
                          "reason": a.reason} for a in ap],
    }


@router.get("/{patient_id}/consultations")
def consultations(patient_id: str, user: User = Depends(clinician), db: Session = Depends(get_db)):
    """Clinical history, newest first. Opening it is recorded in the audit trail."""
    p = get_owned(db, Patient, patient_id, user, "Patient")
    audit_read(user, "clinical.viewed", "patient", p.id)
    rows = db.scalars(select(Consultation).options(joinedload(Consultation.doctor), joinedload(Consultation.prescription))
                      .where(Consultation.patient_id == p.id).order_by(Consultation.started_at.desc()).limit(100)).all()
    return [{"id": c.id, "status": c.status, "doctor": c.doctor.full_name, "started_at": c.started_at,
             "chief_complaint": c.chief_complaint, "assessment": c.assessment, "plan": c.plan,
             "follow_up_date": c.follow_up_date, "vitals": Vitals.model_validate(c),
             "medicines": [i.medicine for i in c.prescription.items] if c.prescription else []}
            for c in rows if c.status == "completed" or c.doctor_id == user.id]
