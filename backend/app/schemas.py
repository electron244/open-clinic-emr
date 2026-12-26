"""Request and response shapes."""
from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import (AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator,
                      model_validator)


def _phone(v: str) -> str:
    compact = "".join(ch for ch in v if ch not in " -()")
    digits = compact.removeprefix("+")
    if not digits.isdigit() or not 7 <= len(digits) <= 15:
        raise ValueError("Enter a phone number with 7 to 15 digits.")
    return compact


def Text(max_length: int, min_length: int = 0):
    return Annotated[str, StringConstraints(strip_whitespace=True, max_length=max_length, min_length=min_length)]


Phone = Annotated[str, AfterValidator(_phone)]
OptionalPhone = Annotated[str, AfterValidator(lambda v: _phone(v) if v.strip() else "")]
OptionalEmail = Annotated[EmailStr | Literal[""], Field()]
Password = Annotated[str, StringConstraints(min_length=10, max_length=128)]
Money = Annotated[int, Field(ge=0, le=1_000_000_000)]  # paise
PositiveMoney = Annotated[int, Field(gt=0, le=1_000_000_000)]
Key = Annotated[str, StringConstraints(min_length=8, max_length=80)]
Reason = Text(300, 3)


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


def _password_strength(v: str) -> str:
    if v.lower() == v and v.isalpha():
        raise ValueError("Add a number, symbol or capital letter.")
    if len(set(v)) < 5:
        raise ValueError("Use a less repetitive password.")
    return v


NewPassword = Annotated[Password, AfterValidator(_password_strength)]


# ---- auth, clinic, staff
class ClinicIn(In):
    name: Text(160, 2)
    address: Text(400) = ""
    phone: OptionalPhone = ""
    email: OptionalEmail = ""
    registration_no: Text(80) = ""
    timezone: str = "Asia/Kolkata"
    token_prefix: Annotated[str, StringConstraints(pattern=r"^[A-Z]{0,4}$")] = ""
    default_fee: Money = 0
    reception_discount_pct: Annotated[int, Field(ge=0, le=100)] = 10
    receipt_footer: Text(300) = ""

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v):
        try:
            ZoneInfo(v)
        except Exception:
            raise ValueError("Use an IANA time zone such as Asia/Kolkata.")
        return v


class ClinicOut(Out):
    id: str
    name: str
    address: str
    phone: str
    email: str
    registration_no: str
    currency: str
    timezone: str
    token_prefix: str
    default_fee: int
    reception_discount_pct: int
    receipt_footer: str


class SetupIn(In):
    setup_code: str
    clinic_name: Text(160, 2)
    clinic_phone: OptionalPhone = ""
    clinic_address: Text(400) = ""
    full_name: Text(120, 2)
    email: EmailStr
    password: NewPassword
    practices: bool = True


class LoginIn(In):
    email: EmailStr
    password: Annotated[str, StringConstraints(max_length=128)]


class PasswordChangeIn(In):
    current_password: Annotated[str, StringConstraints(max_length=128)]
    new_password: NewPassword


class PinIn(In):
    pin: Annotated[str, StringConstraints(pattern=r"^\d{4,6}$")]


class PinSetIn(In):
    password: Annotated[str, StringConstraints(max_length=128)]
    pin: Annotated[str, StringConstraints(pattern=r"^(\d{4,6})?$")]  # empty removes the PIN


class UserOut(Out):
    id: str
    email: str
    full_name: str
    role: str
    practices: bool
    is_clinician: bool
    specialization: str
    registration_no: str
    fee: int | None
    is_active: bool
    must_change_password: bool
    created_at: datetime


class SessionOut(BaseModel):
    user: UserOut
    clinic: ClinicOut
    expires_at: datetime
    has_pin: bool
    demo_mode: bool


class LoginOut(SessionOut):
    token: str


class StaffIn(In):
    email: EmailStr
    full_name: Text(120, 2)
    role: Literal["owner", "doctor", "receptionist"]
    practices: bool = False
    specialization: Text(120) = ""
    registration_no: Text(80) = ""
    fee: Money | None = None


class StaffUpdate(In):
    full_name: Text(120, 2) | None = None
    role: Literal["owner", "doctor", "receptionist"] | None = None
    practices: bool | None = None
    specialization: Text(120) | None = None
    registration_no: Text(80) | None = None
    fee: Money | None = None
    is_active: bool | None = None


class StaffCreated(BaseModel):
    user: UserOut
    temporary_password: str


class DoctorOut(Out):
    id: str
    full_name: str
    specialization: str
    fee: int | None


# ---- patients
class ClinicalProfile(In):
    model_config = ConfigDict(from_attributes=True, extra="forbid")
    blood_group: Literal["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] = ""
    allergies: Text(2000) = ""
    chronic_conditions: Text(2000) = ""
    medical_history: Text(8000) = ""


class PatientIn(In):
    full_name: Text(160, 2)
    date_of_birth: date
    sex: Literal["female", "male", "other"]
    phone: Phone
    email: OptionalEmail = ""
    address: Text(400) = ""
    emergency_name: Text(120) = ""
    emergency_phone: OptionalPhone = ""
    clinical: ClinicalProfile | None = None
    confirm_duplicate: bool = False

    @field_validator("date_of_birth")
    @classmethod
    def _dob(cls, v: date):
        if v > date.today():
            raise ValueError("Date of birth cannot be in the future.")
        if v.year < date.today().year - 125:
            raise ValueError("Check the year of birth.")
        return v


class PatientSummary(Out):
    id: str
    code: str
    full_name: str
    date_of_birth: date
    sex: str
    phone: str
    archived_at: datetime | None


class PatientOut(PatientSummary):
    email: str
    address: str
    emergency_name: str
    emergency_phone: str
    created_at: datetime
    updated_at: datetime
    clinical: ClinicalProfile | None = None  # null for staff without clinical access


class Page(BaseModel):
    items: list
    total: int
    page: int
    page_size: int


# ---- appointments and queue
class AppointmentIn(In):
    patient_id: str
    doctor_id: str
    starts_at: datetime
    duration_min: Annotated[int, Field(ge=5, le=240)] = 15
    reason: Text(300) = ""

    @field_validator("starts_at")
    @classmethod
    def _aware(cls, v: datetime):
        if v.tzinfo is None:
            raise ValueError("Include a time zone offset.")
        return v


class AppointmentUpdate(In):
    doctor_id: str | None = None
    starts_at: datetime | None = None
    duration_min: Annotated[int, Field(ge=5, le=240)] | None = None
    reason: Text(300) | None = None

    @field_validator("starts_at")
    @classmethod
    def _aware(cls, v):
        if v is not None and v.tzinfo is None:
            raise ValueError("Include a time zone offset.")
        return v


class ReasonIn(In):
    reason: Reason


class AppointmentOut(Out):
    id: str
    patient: PatientSummary
    doctor: DoctorOut
    starts_at: datetime
    duration_min: int
    reason: str
    status: str
    cancel_reason: str


class CheckInIn(In):
    patient_id: str
    doctor_id: str
    appointment_id: str | None = None
    reason: Text(300) = ""
    priority: bool = False


class VisitUpdate(In):
    doctor_id: str | None = None
    reason: Text(300) | None = None
    priority: bool | None = None


class VisitOut(BaseModel):
    id: str
    token: str
    token_number: int
    queue_date: date
    status: str
    priority: bool
    reason: str
    cancel_reason: str
    position: int | None  # place in line, 1 = next; null unless waiting
    checked_in_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    appointment_id: str | None
    patient: PatientSummary
    doctor: DoctorOut
    consultation_id: str | None
    invoice_id: str | None
    invoice_status: str | None


# ---- consultations
class Vitals(In):
    """Limits reject impossible readings (typing slips). Unusual but possible
    readings are kept as entered and come back with a warning."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")
    bp_systolic: Annotated[int, Field(ge=40, le=320)] | None = None
    bp_diastolic: Annotated[int, Field(ge=20, le=220)] | None = None
    pulse: Annotated[int, Field(ge=20, le=300)] | None = None
    respiratory_rate: Annotated[int, Field(ge=4, le=100)] | None = None
    temperature: float | None = None
    temperature_unit: Literal["C", "F"] = "F"
    spo2: Annotated[int, Field(ge=30, le=100)] | None = None
    glucose: float | None = None
    glucose_unit: Literal["mg/dL", "mmol/L"] = "mg/dL"
    glucose_context: Literal["", "fasting", "post_meal", "random"] = ""
    weight_kg: Annotated[float, Field(ge=0.3, le=500)] | None = None
    height_cm: Annotated[float, Field(ge=20, le=260)] | None = None

    @model_validator(mode="after")
    def _units(self):
        if (self.bp_systolic is None) != (self.bp_diastolic is None):
            raise ValueError("Enter both systolic and diastolic pressure.")
        if self.bp_systolic is not None and self.bp_systolic <= self.bp_diastolic:
            raise ValueError("Systolic pressure must be higher than diastolic.")
        if self.temperature is not None:
            low, high = (25, 45) if self.temperature_unit == "C" else (77, 113)
            if not low <= self.temperature <= high:
                raise ValueError(f"Temperature must be {low} to {high} °{self.temperature_unit}. Check the unit.")
        if self.glucose is not None:
            low, high = (10, 1500) if self.glucose_unit == "mg/dL" else (0.6, 83)
            if not low <= self.glucose <= high:
                raise ValueError(f"Glucose must be {low} to {high} {self.glucose_unit}. Check the unit.")
        return self


class RxItem(In):
    model_config = ConfigDict(from_attributes=True, extra="forbid")
    medicine: Text(160, 2)
    strength: Text(60) = ""
    form: Text(40) = ""
    dose: Text(80, 1)
    frequency: Text(80, 1)
    duration: Text(80, 1)
    instructions: Text(300) = ""


class RxIn(In):
    items: Annotated[list[RxItem], Field(max_length=40)] = []
    notes: Text(2000) = ""


class ConsultationIn(In):
    version: int  # the version the clinician was editing; stale saves are refused
    chief_complaint: Text(4000) = ""
    notes: Text(20000) = ""
    assessment: Text(8000) = ""
    plan: Text(8000) = ""
    follow_up_date: date | None = None
    follow_up_advice: Text(2000) = ""
    vitals: Vitals = Vitals()
    prescription: RxIn = RxIn()


class AmendIn(ConsultationIn):
    reason: Reason


class RxOut(Out):
    id: str
    number: str | None
    issued_at: datetime | None
    notes: str
    items: list[RxItem]


class ConsultationOut(BaseModel):
    id: str
    visit_id: str
    token: str
    status: str
    version: int
    patient: PatientOut
    doctor: DoctorOut
    doctor_registration_no: str
    chief_complaint: str
    notes: str
    assessment: str
    plan: str
    follow_up_date: date | None
    follow_up_advice: str
    vitals: Vitals
    prescription: RxOut | None
    warnings: list[str]
    can_edit: bool
    started_at: datetime
    updated_at: datetime
    completed_at: datetime | None


# ---- billing and finance
class ServiceIn(In):
    name: Text(160, 2)
    price: Money
    is_active: bool = True


class ServiceOut(Out):
    id: str
    name: str
    price: int
    is_active: bool


class InvoiceItemIn(In):
    """Give a service_id to use the clinic's price, or a description and unit_price."""

    service_id: str | None = None
    description: Text(160) = ""
    quantity: Annotated[int, Field(ge=1, le=999)] = 1
    unit_price: Money | None = None

    @model_validator(mode="after")
    def _one_source(self):
        if self.service_id:
            if self.unit_price is not None:
                raise ValueError("A listed service uses the clinic's price.")
        elif len(self.description) < 2 or self.unit_price is None:
            raise ValueError("Enter a description and a price.")
        return self


class InvoiceIn(In):
    patient_id: str
    visit_id: str | None = None
    items: Annotated[list[InvoiceItemIn], Field(min_length=1, max_length=50)]
    discount: Money = 0
    discount_reason: Text(300) = ""
    idempotency_key: Key


class PaymentIn(In):
    amount: PositiveMoney
    method: Literal["cash", "card", "upi"]
    reference: Text(80) = ""
    idempotency_key: Key


class PaymentOut(BaseModel):
    id: str
    amount: int
    method: str
    reference: str
    receipt_number: str
    recorded_by: str
    created_at: datetime
    voided_at: datetime | None
    void_reason: str


class InvoiceItemOut(Out):
    description: str
    quantity: int
    unit_price: int
    amount: int


class InvoiceSummary(Out):
    id: str
    number: str
    status: str
    patient: PatientSummary
    subtotal: int
    discount: int
    total: int
    paid: int
    balance: int
    created_at: datetime


class InvoiceOut(InvoiceSummary):
    visit_id: str | None
    doctor_name: str | None
    items: list[InvoiceItemOut]
    payments: list[PaymentOut]
    discount_reason: str
    void_reason: str


ExpenseCategory = Literal["rent", "salaries", "supplies", "utilities", "equipment", "maintenance", "marketing", "other"]


class ExpenseIn(In):
    category: ExpenseCategory
    description: Text(200, 2)
    vendor: Text(120) = ""
    amount: PositiveMoney
    method: Literal["cash", "card", "upi", "bank"]
    spent_on: date
    idempotency_key: Key


class ExpenseOut(Out):
    id: str
    category: str
    description: str
    vendor: str
    amount: int
    method: str
    spent_on: date
    voided_at: datetime | None
    void_reason: str


class AssetIn(In):
    name: Text(160, 2)
    category: Text(60) = ""
    serial_no: Text(80) = ""
    purchased_on: date
    cost: PositiveMoney
    salvage_value: Money = 0
    useful_life_years: Annotated[int, Field(ge=1, le=50)]
    disposed_on: date | None = None

    @model_validator(mode="after")
    def _check(self):
        if self.salvage_value > self.cost:
            raise ValueError("Salvage value cannot be more than the cost.")
        if self.disposed_on and self.disposed_on < self.purchased_on:
            raise ValueError("Disposal cannot be before purchase.")
        return self


class AssetOut(Out):
    id: str
    name: str
    category: str
    serial_no: str
    purchased_on: date
    cost: int
    salvage_value: int
    useful_life_years: int
    disposed_on: date | None
    book_value: int
