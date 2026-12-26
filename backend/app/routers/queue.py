"""Appointments, check-in and the daily token queue."""
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, joinedload

from ..database import get_db, utcnow
from ..errors import conflict, forbidden, invalid
from ..models import Appointment, Consultation, Invoice, Patient, User, Visit
from ..schemas import (AppointmentIn, AppointmentOut, AppointmentUpdate, CheckInIn, DoctorOut, PatientSummary, ReasonIn,
                       VisitOut, VisitUpdate)
from ..security import current_user
from ..services import audit, clinic_of, clinic_today, day_bounds, get_doctor, get_owned, like, next_number

router = APIRouter(tags=["Appointments and queue"])
OPEN = ("waiting", "in_consultation")


# ---- appointments
def _check_slot(db: Session, doctor: User, starts_at, minutes: int, skip: str | None = None):
    end = starts_at + timedelta(minutes=minutes)
    near = db.scalars(select(Appointment).where(
        Appointment.doctor_id == doctor.id, Appointment.status.in_(["scheduled", "checked_in"]),
        Appointment.starts_at < end, Appointment.starts_at > starts_at - timedelta(minutes=240)))
    for a in near:
        if a.id != skip and a.starts_at + timedelta(minutes=a.duration_min) > starts_at:
            raise conflict(f"{doctor.full_name} already has an appointment at that time.", "slot_taken")


def _active_patient(db, patient_id, user) -> Patient:
    p = get_owned(db, Patient, patient_id, user, "Patient")
    if p.archived_at:
        raise conflict("This patient is archived. Restore the record first.")
    return p


@router.get("/appointments", response_model=list[AppointmentOut])
def list_appointments(day: date | None = None, days: int = Query(1, ge=1, le=31), doctor_id: str | None = None,
                      user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Appointments for a day or a range of days."""
    clinic = clinic_of(db, user)
    first = day or clinic_today(clinic)
    start, end = day_bounds(clinic, first, first + timedelta(days=days - 1))
    stmt = (select(Appointment).options(joinedload(Appointment.patient), joinedload(Appointment.doctor))
            .where(Appointment.clinic_id == user.clinic_id, Appointment.starts_at >= start, Appointment.starts_at < end)
            .order_by(Appointment.starts_at))
    if doctor_id:
        stmt = stmt.where(Appointment.doctor_id == doctor_id)
    return db.scalars(stmt).all()


@router.post("/appointments", response_model=AppointmentOut, status_code=201)
def book(body: AppointmentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Book an appointment. Refused if the doctor is busy then."""
    _active_patient(db, body.patient_id, user)
    doctor = get_doctor(db, body.doctor_id, user)
    if body.starts_at < utcnow() - timedelta(minutes=5):
        raise invalid("Choose a time in the future.")
    _check_slot(db, doctor, body.starts_at, body.duration_min)
    row = Appointment(**body.model_dump(), clinic_id=user.clinic_id, created_by=user.id)
    db.add(row)
    db.flush()
    audit(db, user, "appointment.booked", "appointment", row.id)
    db.commit()
    return row


@router.patch("/appointments/{appointment_id}", response_model=AppointmentOut)
def reschedule(appointment_id: str, body: AppointmentUpdate, user: User = Depends(current_user),
               db: Session = Depends(get_db)):
    """Move or edit a scheduled appointment."""
    a = get_owned(db, Appointment, appointment_id, user, "Appointment")
    if a.status != "scheduled":
        raise conflict("Only scheduled appointments can be changed.")
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if "starts_at" in changes and changes["starts_at"] < utcnow() - timedelta(minutes=5):
        raise invalid("Choose a time in the future.")
    doctor = get_doctor(db, changes.get("doctor_id", a.doctor_id), user)
    for k, v in changes.items():
        setattr(a, k, v)
    _check_slot(db, doctor, a.starts_at, a.duration_min, a.id)
    audit(db, user, "appointment.changed", "appointment", a.id, fields=sorted(changes))
    db.commit()
    db.refresh(a)
    return a


def _close_appointment(db, user, appointment_id, status, reason) -> Appointment:
    a = get_owned(db, Appointment, appointment_id, user, "Appointment")
    if a.status != "scheduled":
        raise conflict("Only scheduled appointments can be cancelled or marked as missed.")
    a.status, a.cancel_reason = status, reason
    audit(db, user, f"appointment.{status}", "appointment", a.id, reason=reason)
    db.commit()
    return a


@router.post("/appointments/{appointment_id}/cancel", response_model=AppointmentOut)
def cancel_appointment(appointment_id: str, body: ReasonIn, user: User = Depends(current_user),
                       db: Session = Depends(get_db)):
    """Cancel a scheduled appointment with a reason."""
    return _close_appointment(db, user, appointment_id, "cancelled", body.reason)


@router.post("/appointments/{appointment_id}/no-show", response_model=AppointmentOut)
def no_show(appointment_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Mark a scheduled appointment as missed."""
    return _close_appointment(db, user, appointment_id, "no_show", "")


# ---- queue
def _line(db: Session, doctor_id: str, day: date):
    """Waiting patients in calling order: priority first, then token."""
    return select(Visit).where(Visit.doctor_id == doctor_id, Visit.queue_date == day, Visit.status == "waiting") \
        .order_by(Visit.priority.desc(), Visit.token_number)


def visits_out(db: Session, user: User, visits: list[Visit]) -> list[VisitOut]:
    prefix = clinic_of(db, user).token_prefix
    ids = [v.id for v in visits]
    consults = dict(db.execute(select(Consultation.visit_id, Consultation.id).where(Consultation.visit_id.in_(ids))).all())
    invoices = {i.visit_id: i for i in db.scalars(
        select(Invoice).where(Invoice.visit_id.in_(ids), Invoice.voided_at.is_(None)))}
    places = {}
    for doctor_id, day in {(v.doctor_id, v.queue_date) for v in visits if v.status == "waiting"}:
        places |= {v.id: n for n, v in enumerate(db.scalars(_line(db, doctor_id, day)), 1)}
    return [VisitOut(
        id=v.id, token=f"{prefix}{v.token_number}", token_number=v.token_number, queue_date=v.queue_date,
        status=v.status, priority=v.priority, reason=v.reason, cancel_reason=v.cancel_reason,
        position=places.get(v.id), checked_in_at=v.checked_in_at, started_at=v.started_at,
        completed_at=v.completed_at, appointment_id=v.appointment_id,
        patient=PatientSummary.model_validate(v.patient), doctor=DoctorOut.model_validate(v.doctor),
        consultation_id=consults.get(v.id) if user.is_clinician else None,
        invoice_id=invoices[v.id].id if v.id in invoices else None,
        invoice_status=invoices[v.id].status if v.id in invoices else None) for v in visits]


def _one(db, user, v) -> VisitOut:
    return visits_out(db, user, [v])[0]


@router.get("/queue", response_model=list[VisitOut])
def read_queue(day: date | None = None, doctor_id: str | None = None, q: str = "",
               status: str | None = Query(None, pattern="^(waiting|in_consultation|completed|cancelled)$"),
               user: User = Depends(current_user), db: Session = Depends(get_db)):
    """A day's visits in calling order, with search and filters."""
    today = clinic_today(clinic_of(db, user))
    day = day or today
    on_day = Visit.queue_date == day
    if day == today:  # keep an unfinished consultation from an earlier day visible until it is closed
        on_day = or_(on_day, and_(Visit.queue_date < day, Visit.status == "in_consultation"))
    stmt = (select(Visit).join(Visit.patient).options(joinedload(Visit.patient), joinedload(Visit.doctor))
            .where(Visit.clinic_id == user.clinic_id, on_day))
    if doctor_id:
        stmt = stmt.where(Visit.doctor_id == doctor_id)
    if status:
        stmt = stmt.where(Visit.status == status)
    if q.strip():
        term = like(q)
        match = [Patient.full_name.ilike(term, escape="\\"), Patient.phone.like(term, escape="\\"),
                 Patient.code.ilike(term, escape="\\")]
        digits = "".join(c for c in q if c.isdigit())
        if digits and len(digits) <= 4:
            match.append(Visit.token_number == int(digits))
        stmt = stmt.where(or_(*match))
    rank = {"in_consultation": 0, "waiting": 1, "completed": 2, "cancelled": 3}
    out = visits_out(db, user, list(db.scalars(stmt)))
    return sorted(out, key=lambda v: (rank[v.status], v.position or 0, v.token_number))


def _new_token(db, doctor_id: str, day: date) -> int:
    return next_number(db, f"token:{doctor_id}:{day.isoformat()}")


@router.post("/queue", response_model=VisitOut, status_code=201)
def check_in(body: CheckInIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Check a patient in and issue the next token."""
    p = _active_patient(db, body.patient_id, user)
    doctor = get_doctor(db, body.doctor_id, user)
    today = clinic_today(clinic_of(db, user))
    if db.scalar(select(Visit.id).where(Visit.patient_id == p.id, Visit.doctor_id == doctor.id,
                                        Visit.queue_date == today, Visit.status.in_(OPEN))):
        raise conflict(f"{p.full_name} is already in this queue.", "already_in_queue")
    if body.appointment_id:
        a = get_owned(db, Appointment, body.appointment_id, user, "Appointment")
        if a.status != "scheduled" or a.patient_id != p.id:
            raise conflict("This appointment cannot be checked in.")
        if not _is_today(db, user, a):
            raise conflict("This appointment is not for today.")
        a.status = "checked_in"
    v = Visit(clinic_id=user.clinic_id, patient_id=p.id, doctor_id=doctor.id, appointment_id=body.appointment_id,
              queue_date=today, token_number=_new_token(db, doctor.id, today), reason=body.reason,
              priority=body.priority, created_by=user.id)
    db.add(v)
    db.flush()
    audit(db, user, "queue.checked_in", "visit", v.id, token=v.token_number)
    db.commit()
    return _one(db, user, v)


def _is_today(db, user, a: Appointment) -> bool:
    clinic = clinic_of(db, user)
    start, end = day_bounds(clinic, clinic_today(clinic), clinic_today(clinic))
    return start <= a.starts_at < end


def _start(db: Session, user: User, v: Visit) -> None:
    busy = db.scalar(select(Visit).where(Visit.doctor_id == v.doctor_id, Visit.status == "in_consultation"))
    if busy:
        raise conflict(f"{v.doctor.full_name} is still with {busy.patient.full_name} (token {busy.token_number}).",
                       "doctor_busy")
    v.status, v.started_at = "in_consultation", utcnow()
    existing = db.scalar(select(Consultation).where(Consultation.visit_id == v.id))
    if existing is None:
        db.add(Consultation(clinic_id=v.clinic_id, visit_id=v.id, patient_id=v.patient_id, doctor_id=v.doctor_id))
    db.flush()
    audit(db, user, "queue.called", "visit", v.id, token=v.token_number)


def _may_run_queue(user: User, doctor_id: str) -> None:
    if user.role == "doctor" and user.id != doctor_id:
        raise forbidden("This patient is in another doctor's queue.")


@router.post("/queue/next", response_model=VisitOut)
def call_next(doctor_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Call the next waiting patient in a doctor's queue."""
    doctor = get_doctor(db, doctor_id, user)
    _may_run_queue(user, doctor.id)
    v = db.scalar(_line(db, doctor.id, clinic_today(clinic_of(db, user))).limit(1))
    if v is None:
        raise conflict("Nobody is waiting.", "queue_empty")
    _start(db, user, v)
    db.commit()
    return _one(db, user, v)


@router.post("/queue/{visit_id}/start", response_model=VisitOut)
def start(visit_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Call in one particular waiting patient."""
    v = get_owned(db, Visit, visit_id, user, "Visit")
    _may_run_queue(user, v.doctor_id)
    if v.status != "waiting":
        raise conflict("Only a waiting patient can be called in.")
    _start(db, user, v)
    db.commit()
    return _one(db, user, v)


def _draft_is_empty(c: Consultation | None) -> bool:
    if c is None:
        return True
    text = (c.chief_complaint, c.notes, c.assessment, c.plan, c.follow_up_advice)
    numbers = (c.bp_systolic, c.pulse, c.temperature, c.spo2, c.glucose, c.weight_kg, c.height_cm, c.respiratory_rate)
    return not any(text) and not any(n is not None for n in numbers) and c.prescription is None


@router.post("/queue/{visit_id}/return", response_model=VisitOut)
def return_to_waiting(visit_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Undo a call made by mistake. Refused once anything clinical has been written."""
    v = get_owned(db, Visit, visit_id, user, "Visit")
    _may_run_queue(user, v.doctor_id)
    if v.status != "in_consultation":
        raise conflict("Only a patient in consultation can go back to waiting.")
    c = db.scalar(select(Consultation).where(Consultation.visit_id == v.id))
    if not _draft_is_empty(c):
        raise conflict("Consultation notes have been started, so this visit has to be completed.")
    if c:
        db.delete(c)
    v.status, v.started_at = "waiting", None
    audit(db, user, "queue.returned", "visit", v.id)
    db.commit()
    return _one(db, user, v)


@router.patch("/queue/{visit_id}", response_model=VisitOut)
def correct(visit_id: str, body: VisitUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Fix a check-in. Moving to another doctor issues a new token in that doctor's queue."""
    v = get_owned(db, Visit, visit_id, user, "Visit")
    if v.status != "waiting":
        raise conflict("Only waiting visits can be changed.")
    if body.doctor_id and body.doctor_id != v.doctor_id:
        doctor = get_doctor(db, body.doctor_id, user)
        if db.scalar(select(Visit.id).where(Visit.patient_id == v.patient_id, Visit.doctor_id == doctor.id,
                                            Visit.queue_date == v.queue_date, Visit.status.in_(OPEN))):
            raise conflict("This patient is already in that doctor's queue.", "already_in_queue")
        old = v.token_number
        v.token_number = _new_token(db, doctor.id, v.queue_date)
        v.doctor_id = doctor.id
        audit(db, user, "queue.reassigned", "visit", v.id, old_token=old, token=v.token_number)
    if body.reason is not None:
        v.reason = body.reason
    if body.priority is not None and body.priority != v.priority:
        v.priority = body.priority
        audit(db, user, "queue.priority_changed", "visit", v.id, priority=v.priority)
    db.commit()
    db.refresh(v)
    return _one(db, user, v)


@router.post("/queue/{visit_id}/cancel", response_model=VisitOut)
def cancel_visit(visit_id: str, body: ReasonIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Cancel a waiting visit with a reason."""
    v = get_owned(db, Visit, visit_id, user, "Visit")
    if v.status != "waiting":
        raise conflict("Only a waiting visit can be cancelled.")
    if db.scalar(select(Invoice.id).where(Invoice.visit_id == v.id, Invoice.voided_at.is_(None))):
        raise conflict("This visit has a bill. Void the bill first.")
    v.status, v.cancel_reason = "cancelled", body.reason
    if v.appointment_id:
        a = db.get(Appointment, v.appointment_id)
        a.status, a.cancel_reason = "cancelled", body.reason
    audit(db, user, "queue.cancelled", "visit", v.id, reason=body.reason)
    db.commit()
    return _one(db, user, v)
