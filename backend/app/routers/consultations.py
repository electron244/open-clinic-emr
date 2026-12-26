"""Consultations, vitals and prescriptions."""
import re

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db, utcnow
from ..errors import conflict, forbidden, invalid
from ..models import Appointment, Clinic, Consultation, ConsultationRevision, Prescription, PrescriptionItem, User, Visit
from ..schemas import (AmendIn, ConsultationIn, ConsultationOut, DoctorOut, RxIn, RxOut, Vitals)
from ..security import clinician
from ..services import audit, audit_read, clinic_of, clinic_today, get_owned, next_number
from .patients import patient_out

router = APIRouter(prefix="/consultations", tags=["Consultations and prescriptions"])

TEXT_FIELDS = ("chief_complaint", "notes", "assessment", "plan", "follow_up_date", "follow_up_advice")


def warnings_for(c: Consultation) -> list[str]:
    """Prompts to double-check an entry. Values are never changed and nothing is diagnosed."""
    out = []

    def check(label, value, low, high, unit=""):
        if value is not None and not low <= value <= high:
            out.append(f"{label} {value:g}{unit} is outside the usual resting adult range. Check that it was entered correctly.")

    check("Systolic pressure", c.bp_systolic, 90, 180, " mmHg")
    check("Diastolic pressure", c.bp_diastolic, 50, 110, " mmHg")
    check("Pulse", c.pulse, 45, 130, " bpm")
    check("Respiratory rate", c.respiratory_rate, 8, 28, " /min")
    check("SpO2", c.spo2, 92, 100, "%")
    check("Temperature", c.temperature, *((35, 39.5) if c.temperature_unit == "C" else (95, 103.1)), f" °{c.temperature_unit}")
    check("Glucose", c.glucose, *((60, 300) if c.glucose_unit == "mg/dL" else (3.3, 16.7)), f" {c.glucose_unit}")
    if c.prescription and c.patient.allergies:
        allergens = [a.strip().lower() for a in re.split(r"[,;\n/]| and ", c.patient.allergies) if len(a.strip()) > 3]
        for item in c.prescription.items:
            for a in allergens:
                if a in item.medicine.lower() or item.medicine.lower() in a:
                    out.append(f"{item.medicine} matches a recorded allergy: {a}.")
    return out


def out(db: Session, c: Consultation, user: User) -> ConsultationOut:
    rx = c.prescription
    return ConsultationOut(
        id=c.id, visit_id=c.visit_id, token=f"{clinic_of(db, user).token_prefix}{c.visit.token_number}",
        status=c.status, version=c.version, patient=patient_out(c.patient, user),
        doctor=DoctorOut.model_validate(c.doctor), doctor_registration_no=c.doctor.registration_no,
        vitals=Vitals.model_validate(c), prescription=RxOut.model_validate(rx) if rx else None,
        warnings=warnings_for(c), can_edit=c.doctor_id == user.id, started_at=c.started_at, updated_at=c.updated_at,
        completed_at=c.completed_at, **{f: getattr(c, f) for f in TEXT_FIELDS})


def _mine(db, consultation_id, user) -> Consultation:
    c = get_owned(db, Consultation, consultation_id, user, "Consultation")
    if c.doctor_id != user.id:
        raise forbidden("Only the responsible doctor can change this consultation.")
    return c


def _write(db: Session, c: Consultation, body: ConsultationIn) -> None:
    if body.version != c.version:
        raise conflict("This consultation was changed somewhere else. Reload it before saving.", "stale_version")
    if body.follow_up_date and body.follow_up_date != c.follow_up_date and body.follow_up_date < c.started_at.date():
        raise invalid("The follow-up date cannot be before the consultation.")
    for f in TEXT_FIELDS:
        setattr(c, f, getattr(body, f))
    for k, v in body.vitals.model_dump().items():
        setattr(c, k, v)
    _write_rx(db, c, body.prescription)
    c.version += 1
    db.flush()


def _write_rx(db: Session, c: Consultation, body: RxIn) -> None:
    rx = c.prescription
    if not body.items and not body.notes:
        if rx and rx.number:
            raise conflict("An issued prescription cannot be emptied. Amend its medicines instead.")
        if rx:
            c.prescription = None
            db.delete(rx)
        return
    if rx is None:
        rx = Prescription(clinic_id=c.clinic_id, patient_id=c.patient_id, doctor_id=c.doctor_id, consultation_id=c.id)
        db.add(rx)
        c.prescription = rx
    rx.notes = body.notes
    rx.items = [PrescriptionItem(position=n, **i.model_dump()) for n, i in enumerate(body.items)]


def _issue(db: Session, c: Consultation) -> None:
    rx = c.prescription
    if rx and rx.items and not rx.number:
        year = clinic_today(db.get(Clinic, c.clinic_id)).year
        rx.number = f"RX-{year}-{next_number(db, f'{c.clinic_id}:rx:{year}'):05d}"
        rx.issued_at = utcnow()


@router.get("/{consultation_id}", response_model=ConsultationOut)
def read(consultation_id: str, user: User = Depends(clinician), db: Session = Depends(get_db)):
    """One consultation with vitals, notes, prescription and warnings."""
    c = get_owned(db, Consultation, consultation_id, user, "Consultation")
    if c.status == "draft" and c.doctor_id != user.id:
        raise forbidden("This consultation is still being written by its doctor.")
    audit_read(user, "consultation.viewed", "consultation", c.id)
    return out(db, c, user)


@router.put("/{consultation_id}", response_model=ConsultationOut)
def save(consultation_id: str, body: ConsultationIn, user: User = Depends(clinician), db: Session = Depends(get_db)):
    """Save a draft. Refused if a newer version exists."""
    c = _mine(db, consultation_id, user)
    if c.status != "draft":
        raise conflict("This consultation is complete. Amend it with a reason instead.")
    _write(db, c, body)
    audit(db, user, "consultation.saved", "consultation", c.id, version=c.version)
    db.commit()
    return out(db, c, user)


@router.post("/{consultation_id}/complete", response_model=ConsultationOut)
def complete(consultation_id: str, body: ConsultationIn, user: User = Depends(clinician), db: Session = Depends(get_db)):
    """Save, close the visit and issue the prescription in one transaction."""
    c = _mine(db, consultation_id, user)
    if c.status != "draft":
        raise conflict("This consultation is already complete.")
    _write(db, c, body)
    if not (c.chief_complaint or c.notes):
        raise invalid("Write the complaint or notes before completing.")
    if c.prescription and not c.prescription.items:
        raise invalid("Add a medicine, or clear the prescription notes.")
    c.status, c.completed_at = "completed", utcnow()
    visit = db.get(Visit, c.visit_id)
    visit.status, visit.completed_at = "completed", utcnow()
    if visit.appointment_id:
        db.get(Appointment, visit.appointment_id).status = "completed"
    _issue(db, c)
    audit(db, user, "consultation.completed", "consultation", c.id, prescription=c.prescription.number if c.prescription else None)
    db.commit()
    return out(db, c, user)


@router.post("/{consultation_id}/amend", response_model=ConsultationOut)
def amend(consultation_id: str, body: AmendIn, user: User = Depends(clinician), db: Session = Depends(get_db)):
    """Change a completed consultation. The earlier wording is kept as a revision."""
    c = _mine(db, consultation_id, user)
    if c.status != "completed":
        raise conflict("Only a completed consultation can be amended.")
    snapshot = out(db, c, user).model_dump(mode="json", include={*TEXT_FIELDS, "vitals", "prescription"})
    db.add(ConsultationRevision(consultation_id=c.id, version=c.version, snapshot=snapshot, reason=body.reason,
                                changed_by=user.id))
    _write(db, c, body)
    _issue(db, c)
    audit(db, user, "consultation.amended", "consultation", c.id, version=c.version, reason=body.reason)
    db.commit()
    return out(db, c, user)


@router.get("/{consultation_id}/revisions")
def revisions(consultation_id: str, user: User = Depends(clinician), db: Session = Depends(get_db)):
    """Earlier wording of an amended consultation."""
    c = get_owned(db, Consultation, consultation_id, user, "Consultation")
    rows = db.execute(select(ConsultationRevision, User.full_name).join(User, User.id == ConsultationRevision.changed_by)
                      .where(ConsultationRevision.consultation_id == c.id).order_by(ConsultationRevision.version.desc()))
    return [{"version": r.version, "reason": r.reason, "changed_by": name, "created_at": r.created_at,
             "snapshot": r.snapshot} for r, name in rows]
