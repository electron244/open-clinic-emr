"""Database tables. Money is stored as integer minor units (paise)."""
from datetime import date, datetime

from sqlalchemy import (JSON, Boolean, CheckConstraint, Date, Float, ForeignKey, Index, Integer, String, Text,
                        UniqueConstraint, text)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base, UTCDateTime, new_id, utcnow


def pk():
    return mapped_column(String(32), primary_key=True, default=new_id)


def fk(target: str, **kw):
    return mapped_column(String(32), ForeignKey(target, ondelete=kw.pop("ondelete", "RESTRICT")), index=True, **kw)


def one_of(column: str, *values: str, name: str):
    quoted = ", ".join(f"'{v}'" for v in values)
    return CheckConstraint(f"{column} IN ({quoted})", name=name)


class Clinic(Base):
    __tablename__ = "clinics"
    id: Mapped[str] = pk()
    name: Mapped[str] = mapped_column(String(160))
    address: Mapped[str] = mapped_column(String(400), default="")
    phone: Mapped[str] = mapped_column(String(32), default="")
    email: Mapped[str] = mapped_column(String(254), default="")
    registration_no: Mapped[str] = mapped_column(String(80), default="")
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    token_prefix: Mapped[str] = mapped_column(String(4), default="")
    default_fee: Mapped[int] = mapped_column(Integer, default=0)
    reception_discount_pct: Mapped[int] = mapped_column(Integer, default=10)
    receipt_footer: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    __table_args__ = (CheckConstraint("reception_discount_pct BETWEEN 0 AND 100", name="discount_pct"),)


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    email: Mapped[str] = mapped_column(String(254), unique=True)
    full_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(16))
    practices: Mapped[bool] = mapped_column(Boolean, default=False)  # an owner who also sees patients
    specialization: Mapped[str] = mapped_column(String(120), default="")
    registration_no: Mapped[str] = mapped_column(String(80), default="")
    fee: Mapped[int | None] = mapped_column(Integer)
    password_hash: Mapped[str] = mapped_column(String(255))
    pin_hash: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    __table_args__ = (one_of("role", "owner", "doctor", "receptionist", name="role"),)

    @property
    def is_clinician(self) -> bool:
        return self.role == "doctor" or (self.role == "owner" and self.practices)


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = fk("users.id", ondelete="CASCADE")
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    pin_failures: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Counter(Base):
    """Gap-tolerant, duplicate-free sequences, incremented atomically in SQL."""

    __tablename__ = "counters"
    scope: Mapped[str] = mapped_column(String(120), primary_key=True)
    value: Mapped[int] = mapped_column(Integer)


class Patient(Base):
    __tablename__ = "patients"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    code: Mapped[str] = mapped_column(String(20))
    full_name: Mapped[str] = mapped_column(String(160))
    date_of_birth: Mapped[date] = mapped_column(Date)
    sex: Mapped[str] = mapped_column(String(10))
    phone: Mapped[str] = mapped_column(String(20))
    email: Mapped[str] = mapped_column(String(254), default="")
    address: Mapped[str] = mapped_column(String(400), default="")
    emergency_name: Mapped[str] = mapped_column(String(120), default="")
    emergency_phone: Mapped[str] = mapped_column(String(20), default="")
    # Clinical fields: only clinicians can read or write these.
    blood_group: Mapped[str] = mapped_column(String(3), default="")
    allergies: Mapped[str] = mapped_column(Text, default="")
    chronic_conditions: Mapped[str] = mapped_column(Text, default="")
    medical_history: Mapped[str] = mapped_column(Text, default="")
    archived_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint("clinic_id", "code"),
        one_of("sex", "female", "male", "other", name="sex"),
        Index("ix_patients_lookup", "clinic_id", "phone", "date_of_birth"),
    )


class Appointment(Base):
    __tablename__ = "appointments"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    patient_id: Mapped[str] = fk("patients.id")
    doctor_id: Mapped[str] = fk("users.id")
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    duration_min: Mapped[int] = mapped_column(Integer, default=15)
    reason: Mapped[str] = mapped_column(String(300), default="")
    status: Mapped[str] = mapped_column(String(16), default="scheduled")
    cancel_reason: Mapped[str] = mapped_column(String(300), default="")
    created_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    patient: Mapped[Patient] = relationship()
    doctor: Mapped[User] = relationship(foreign_keys=[doctor_id])
    __table_args__ = (
        one_of("status", "scheduled", "checked_in", "completed", "cancelled", "no_show", name="status"),
        CheckConstraint("duration_min BETWEEN 5 AND 240", name="duration"),
    )


class Visit(Base):
    """One place in one doctor's queue on one clinic day."""

    __tablename__ = "visits"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    patient_id: Mapped[str] = fk("patients.id")
    doctor_id: Mapped[str] = fk("users.id")
    appointment_id: Mapped[str | None] = mapped_column(ForeignKey("appointments.id", ondelete="RESTRICT"), unique=True)
    queue_date: Mapped[date] = mapped_column(Date, index=True)
    token_number: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="waiting")
    priority: Mapped[bool] = mapped_column(Boolean, default=False)
    reason: Mapped[str] = mapped_column(String(300), default="")
    cancel_reason: Mapped[str] = mapped_column(String(300), default="")
    checked_in_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_by: Mapped[str] = fk("users.id")
    patient: Mapped[Patient] = relationship()
    doctor: Mapped[User] = relationship(foreign_keys=[doctor_id])
    __table_args__ = (
        UniqueConstraint("doctor_id", "queue_date", "token_number", name="uq_visits_token"),
        one_of("status", "waiting", "in_consultation", "completed", "cancelled", name="status"),
        # A patient can hold only one open place per doctor and day, and a doctor sees one patient at a time.
        Index("uq_visits_open_patient", "patient_id", "doctor_id", "queue_date", unique=True,
              sqlite_where=text("status IN ('waiting', 'in_consultation')"),
              postgresql_where=text("status IN ('waiting', 'in_consultation')")),
        Index("uq_visits_active_doctor", "doctor_id", unique=True,
              sqlite_where=text("status = 'in_consultation'"),
              postgresql_where=text("status = 'in_consultation'")),
    )


class Consultation(Base):
    __tablename__ = "consultations"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    visit_id: Mapped[str] = mapped_column(ForeignKey("visits.id", ondelete="RESTRICT"), unique=True)
    patient_id: Mapped[str] = fk("patients.id")
    doctor_id: Mapped[str] = fk("users.id")
    status: Mapped[str] = mapped_column(String(12), default="draft")
    version: Mapped[int] = mapped_column(Integer, default=1)
    chief_complaint: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    assessment: Mapped[str] = mapped_column(Text, default="")
    plan: Mapped[str] = mapped_column(Text, default="")
    follow_up_date: Mapped[date | None] = mapped_column(Date)
    follow_up_advice: Mapped[str] = mapped_column(Text, default="")
    # Vitals, exactly as entered, with the unit the clinician chose.
    bp_systolic: Mapped[int | None] = mapped_column(Integer)
    bp_diastolic: Mapped[int | None] = mapped_column(Integer)
    pulse: Mapped[int | None] = mapped_column(Integer)
    respiratory_rate: Mapped[int | None] = mapped_column(Integer)
    temperature: Mapped[float | None] = mapped_column(Float)
    temperature_unit: Mapped[str] = mapped_column(String(1), default="F")
    spo2: Mapped[int | None] = mapped_column(Integer)
    glucose: Mapped[float | None] = mapped_column(Float)
    glucose_unit: Mapped[str] = mapped_column(String(6), default="mg/dL")
    glucose_context: Mapped[str] = mapped_column(String(12), default="")
    weight_kg: Mapped[float | None] = mapped_column(Float)
    height_cm: Mapped[float | None] = mapped_column(Float)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    patient: Mapped[Patient] = relationship()
    doctor: Mapped[User] = relationship()
    visit: Mapped[Visit] = relationship()
    prescription: Mapped["Prescription | None"] = relationship(back_populates="consultation", uselist=False)
    __table_args__ = (
        one_of("status", "draft", "completed", name="status"),
        one_of("temperature_unit", "C", "F", name="temperature_unit"),
        one_of("glucose_unit", "mg/dL", "mmol/L", name="glucose_unit"),
    )


class ConsultationRevision(Base):
    """What a completed consultation said before each amendment."""

    __tablename__ = "consultation_revisions"
    id: Mapped[str] = pk()
    consultation_id: Mapped[str] = fk("consultations.id")
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSON)
    reason: Mapped[str] = mapped_column(String(300))
    changed_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("consultation_id", "version"),)


class Prescription(Base):
    __tablename__ = "prescriptions"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    consultation_id: Mapped[str] = mapped_column(ForeignKey("consultations.id", ondelete="RESTRICT"), unique=True)
    patient_id: Mapped[str] = fk("patients.id")
    doctor_id: Mapped[str] = fk("users.id")
    number: Mapped[str | None] = mapped_column(String(24))
    notes: Mapped[str] = mapped_column(Text, default="")
    issued_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    consultation: Mapped[Consultation] = relationship(back_populates="prescription")
    items: Mapped[list["PrescriptionItem"]] = relationship(
        order_by="PrescriptionItem.position", cascade="all, delete-orphan")
    __table_args__ = (UniqueConstraint("clinic_id", "number"),)


class PrescriptionItem(Base):
    __tablename__ = "prescription_items"
    id: Mapped[str] = pk()
    prescription_id: Mapped[str] = fk("prescriptions.id", ondelete="CASCADE")
    position: Mapped[int] = mapped_column(Integer)
    medicine: Mapped[str] = mapped_column(String(160))
    strength: Mapped[str] = mapped_column(String(60), default="")
    form: Mapped[str] = mapped_column(String(40), default="")
    dose: Mapped[str] = mapped_column(String(80))
    frequency: Mapped[str] = mapped_column(String(80))
    duration: Mapped[str] = mapped_column(String(80))
    instructions: Mapped[str] = mapped_column(String(300), default="")


class Service(Base):
    __tablename__ = "services"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    name: Mapped[str] = mapped_column(String(160))
    price: Mapped[int] = mapped_column(Integer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    __table_args__ = (UniqueConstraint("clinic_id", "name"), CheckConstraint("price >= 0", name="price"))


class Invoice(Base):
    __tablename__ = "invoices"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    number: Mapped[str] = mapped_column(String(24))
    patient_id: Mapped[str] = fk("patients.id")
    visit_id: Mapped[str | None] = fk("visits.id", nullable=True)
    doctor_id: Mapped[str | None] = fk("users.id", nullable=True)
    subtotal: Mapped[int] = mapped_column(Integer)
    discount: Mapped[int] = mapped_column(Integer, default=0)
    discount_reason: Mapped[str] = mapped_column(String(300), default="")
    discount_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    total: Mapped[int] = mapped_column(Integer)
    paid: Mapped[int] = mapped_column(Integer, default=0)
    idempotency_key: Mapped[str] = mapped_column(String(80))
    voided_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    void_reason: Mapped[str] = mapped_column(String(300), default="")
    created_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    patient: Mapped[Patient] = relationship()
    items: Mapped[list["InvoiceItem"]] = relationship(order_by="InvoiceItem.position")
    payments: Mapped[list["Payment"]] = relationship(order_by="Payment.created_at", back_populates="invoice")
    __table_args__ = (
        UniqueConstraint("clinic_id", "number"),
        UniqueConstraint("clinic_id", "idempotency_key", name="uq_invoices_idempotency"),
        CheckConstraint("subtotal >= 0 AND discount >= 0 AND discount <= subtotal", name="discount"),
        CheckConstraint("total = subtotal - discount", name="total"),
        CheckConstraint("paid >= 0 AND paid <= total", name="paid"),
        Index("uq_invoices_open_visit", "visit_id", unique=True,
              sqlite_where=text("voided_at IS NULL AND visit_id IS NOT NULL"),
              postgresql_where=text("voided_at IS NULL AND visit_id IS NOT NULL")),
    )

    @property
    def balance(self) -> int:
        return 0 if self.voided_at else self.total - self.paid

    @property
    def status(self) -> str:
        if self.voided_at:
            return "void"
        if self.paid >= self.total:
            return "paid"
        return "partially_paid" if self.paid else "pending"


class InvoiceItem(Base):
    __tablename__ = "invoice_items"
    id: Mapped[str] = pk()
    invoice_id: Mapped[str] = fk("invoices.id")
    position: Mapped[int] = mapped_column(Integer)
    service_id: Mapped[str | None] = fk("services.id", nullable=True)
    description: Mapped[str] = mapped_column(String(160))
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price: Mapped[int] = mapped_column(Integer)
    amount: Mapped[int] = mapped_column(Integer)
    __table_args__ = (
        CheckConstraint("quantity > 0 AND unit_price >= 0 AND amount = quantity * unit_price", name="amount"),)


class Payment(Base):
    """Money received and recorded by staff. No payment gateway is involved."""

    __tablename__ = "payments"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    invoice_id: Mapped[str] = fk("invoices.id")
    amount: Mapped[int] = mapped_column(Integer)
    method: Mapped[str] = mapped_column(String(8))
    reference: Mapped[str] = mapped_column(String(80), default="")
    receipt_number: Mapped[str] = mapped_column(String(24))
    idempotency_key: Mapped[str] = mapped_column(String(80))
    recorded_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    voided_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    void_reason: Mapped[str] = mapped_column(String(300), default="")
    invoice: Mapped[Invoice] = relationship(back_populates="payments")
    recorder: Mapped[User] = relationship()
    __table_args__ = (
        UniqueConstraint("clinic_id", "receipt_number"),
        UniqueConstraint("clinic_id", "idempotency_key", name="uq_payments_idempotency"),
        CheckConstraint("amount > 0", name="amount"),
        one_of("method", "cash", "card", "upi", name="method"),
    )


class Expense(Base):
    __tablename__ = "expenses"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    category: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(200))
    vendor: Mapped[str] = mapped_column(String(120), default="")
    amount: Mapped[int] = mapped_column(Integer)
    method: Mapped[str] = mapped_column(String(8))
    spent_on: Mapped[date] = mapped_column(Date, index=True)
    idempotency_key: Mapped[str] = mapped_column(String(80))
    recorded_by: Mapped[str] = fk("users.id")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    voided_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    void_reason: Mapped[str] = mapped_column(String(300), default="")
    __table_args__ = (
        UniqueConstraint("clinic_id", "idempotency_key", name="uq_expenses_idempotency"),
        CheckConstraint("amount > 0", name="amount"),
        one_of("method", "cash", "card", "upi", "bank", name="method"),
    )


class Asset(Base):
    __tablename__ = "assets"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(60), default="")
    serial_no: Mapped[str] = mapped_column(String(80), default="")
    purchased_on: Mapped[date] = mapped_column(Date)
    cost: Mapped[int] = mapped_column(Integer)
    salvage_value: Mapped[int] = mapped_column(Integer, default=0)
    useful_life_years: Mapped[int] = mapped_column(Integer)
    disposed_on: Mapped[date | None] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    __table_args__ = (
        CheckConstraint("cost > 0 AND salvage_value >= 0 AND salvage_value <= cost", name="value"),
        CheckConstraint("useful_life_years BETWEEN 1 AND 50", name="life"),
    )


class AuditEvent(Base):
    """Append-only. Holds what happened and to which record, never clinical text."""

    __tablename__ = "audit_events"
    id: Mapped[str] = pk()
    clinic_id: Mapped[str] = fk("clinics.id")
    actor_id: Mapped[str | None] = fk("users.id", nullable=True)
    action: Mapped[str] = mapped_column(String(60), index=True)
    entity_type: Mapped[str] = mapped_column(String(30))
    entity_id: Mapped[str] = mapped_column(String(32), index=True)
    detail: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    actor: Mapped[User | None] = relationship()
