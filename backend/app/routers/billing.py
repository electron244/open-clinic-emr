"""Itemised bills and recorded payments. The server owns every total."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session, joinedload

from ..database import get_db, utcnow
from ..errors import APIError, conflict, forbidden, invalid
from ..models import Invoice, InvoiceItem, Patient, Payment, Service, User, Visit
from ..schemas import InvoiceIn, InvoiceItemOut, InvoiceOut, InvoiceSummary, Page, PaymentIn, PaymentOut, ReasonIn
from ..security import current_user, owner
from ..services import audit, clinic_of, clinic_today, get_owned, like, next_number, paginate

router = APIRouter(prefix="/invoices", tags=["Billing and payments"])


def payment_out(p: Payment) -> PaymentOut:
    return PaymentOut(id=p.id, amount=p.amount, method=p.method, reference=p.reference, receipt_number=p.receipt_number,
                      recorded_by=p.recorder.full_name, created_at=p.created_at, voided_at=p.voided_at,
                      void_reason=p.void_reason)


def invoice_out(db: Session, i: Invoice) -> InvoiceOut:
    doctor = db.get(User, i.doctor_id) if i.doctor_id else None
    base = InvoiceSummary.model_validate(i).model_dump()
    return InvoiceOut(**base, visit_id=i.visit_id, doctor_name=doctor.full_name if doctor else None,
                      items=[InvoiceItemOut.model_validate(x) for x in i.items],
                      payments=[payment_out(p) for p in i.payments], discount_reason=i.discount_reason,
                      void_reason=i.void_reason)


@router.get("", response_model=Page)
def list_invoices(q: str = "", status: str | None = Query(None, pattern="^(pending|partially_paid|paid|void|unpaid)$"),
                  patient_id: str | None = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Search and filter bills. Doctors see their own."""
    stmt = select(Invoice).join(Invoice.patient).options(joinedload(Invoice.patient)).where(Invoice.clinic_id == user.clinic_id)
    if user.role == "doctor":
        stmt = stmt.where(Invoice.doctor_id == user.id)
    live = Invoice.voided_at.is_(None)
    where = {
        "void": [Invoice.voided_at.is_not(None)],
        "paid": [live, Invoice.paid == Invoice.total],
        "pending": [live, Invoice.paid == 0, Invoice.total > 0],
        "partially_paid": [live, Invoice.paid > 0, Invoice.paid < Invoice.total],
        "unpaid": [live, Invoice.paid < Invoice.total],
    }
    stmt = stmt.where(*where.get(status, []))
    if patient_id:
        stmt = stmt.where(Invoice.patient_id == patient_id)
    if q.strip():
        t = like(q)
        stmt = stmt.where(or_(Invoice.number.ilike(t, escape="\\"), Patient.full_name.ilike(t, escape="\\"),
                              Patient.phone.like(t, escape="\\")))
    rows, total = paginate(db, stmt.order_by(Invoice.created_at.desc(), Invoice.id), page, page_size)
    return {"items": [InvoiceSummary.model_validate(i) for i in rows], "total": total, "page": page, "page_size": page_size}


@router.post("", response_model=InvoiceOut, status_code=201)
def create(body: InvoiceIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Make an itemised bill. The server calculates the total."""
    earlier = db.scalar(select(Invoice).where(Invoice.clinic_id == user.clinic_id, Invoice.idempotency_key == body.idempotency_key))
    if earlier:
        return invoice_out(db, earlier)
    clinic = clinic_of(db, user)
    patient = get_owned(db, Patient, body.patient_id, user, "Patient")
    doctor_id = user.id if user.role == "doctor" else None
    if body.visit_id:
        visit = get_owned(db, Visit, body.visit_id, user, "Visit")
        if visit.patient_id != patient.id:
            raise invalid("That visit belongs to another patient.")
        if user.role == "doctor" and visit.doctor_id != user.id:
            raise forbidden("This visit belongs to another doctor.")
        if visit.status == "cancelled":
            raise conflict("A cancelled visit cannot be billed.")
        if db.scalar(select(Invoice.id).where(Invoice.visit_id == visit.id, Invoice.voided_at.is_(None))):
            raise conflict("This visit already has a bill.", "already_billed")
        doctor_id = visit.doctor_id

    lines, subtotal = [], 0
    for n, item in enumerate(body.items):
        description, price = item.description, item.unit_price
        if item.service_id:
            service = get_owned(db, Service, item.service_id, user, "Service")
            if not service.is_active:
                raise invalid(f"{service.name} is no longer offered.")
            description, price = service.name, service.price
        amount = price * item.quantity
        subtotal += amount
        lines.append(InvoiceItem(position=n, service_id=item.service_id, description=description,
                                 quantity=item.quantity, unit_price=price, amount=amount))
    if subtotal > 1_000_000_000:
        raise invalid("This bill is too large.")

    if body.discount > subtotal:
        raise invalid("The discount cannot be more than the bill.")
    if body.discount:
        if len(body.discount_reason) < 3:
            raise invalid("Give a reason for the discount.")
        if user.role == "receptionist" and body.discount * 100 > subtotal * clinic.reception_discount_pct:
            raise APIError(403, "discount_limit",
                           f"Reception can discount up to {clinic.reception_discount_pct}%. Ask a doctor or the owner to make this bill.")
    year = clinic_today(clinic).year
    inv = Invoice(clinic_id=clinic.id, patient_id=patient.id, visit_id=body.visit_id, doctor_id=doctor_id,
                  number=f"INV-{year}-{next_number(db, f'{clinic.id}:invoice:{year}'):05d}", subtotal=subtotal,
                  discount=body.discount, discount_reason=body.discount_reason if body.discount else "",
                  discount_by=user.id if body.discount else None, total=subtotal - body.discount,
                  idempotency_key=body.idempotency_key, created_by=user.id, items=lines)
    db.add(inv)
    db.flush()
    audit(db, user, "invoice.created", "invoice", inv.id, total=inv.total, discount=inv.discount)
    db.commit()
    return invoice_out(db, inv)


def _visible(db, invoice_id, user) -> Invoice:
    inv = get_owned(db, Invoice, invoice_id, user, "Bill")
    if user.role == "doctor" and inv.doctor_id != user.id:
        raise forbidden("This bill belongs to another doctor.")
    return inv


@router.get("/{invoice_id}", response_model=InvoiceOut)
def read(invoice_id: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """One bill with its items and payments."""
    return invoice_out(db, _visible(db, invoice_id, user))


@router.post("/{invoice_id}/payments", response_model=InvoiceOut, status_code=201)
def record_payment(invoice_id: str, body: PaymentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Record money already received. Repeating a request with the same key records it once."""
    inv = _visible(db, invoice_id, user)
    earlier = db.scalar(select(Payment).where(Payment.clinic_id == user.clinic_id, Payment.idempotency_key == body.idempotency_key))
    if earlier:
        if earlier.invoice_id != inv.id or earlier.amount != body.amount or earlier.method != body.method:
            raise conflict("This payment key was already used for a different payment.", "key_reused")
        return invoice_out(db, inv)
    # The balance check and the update are one SQL statement, so concurrent payments cannot overpay.
    changed = db.execute(update(Invoice).where(
        Invoice.id == inv.id, Invoice.voided_at.is_(None), Invoice.paid + body.amount <= Invoice.total,
    ).values(paid=Invoice.paid + body.amount).execution_options(synchronize_session=False))
    if changed.rowcount != 1:
        if inv.voided_at:
            raise conflict("This bill was voided.")
        raise conflict("This is more than the balance due.", "over_balance", {"balance": inv.balance})
    year = clinic_today(clinic_of(db, user)).year
    pay = Payment(clinic_id=user.clinic_id, invoice_id=inv.id, recorded_by=user.id, **body.model_dump(),
                  receipt_number=f"RCT-{year}-{next_number(db, f'{user.clinic_id}:receipt:{year}'):05d}")
    db.add(pay)
    db.flush()
    audit(db, user, "payment.recorded", "invoice", inv.id, amount=pay.amount, method=pay.method, receipt=pay.receipt_number)
    db.commit()
    db.refresh(inv)
    return invoice_out(db, inv)


@router.post("/{invoice_id}/payments/{payment_id}/void", response_model=InvoiceOut)
def void_payment(invoice_id: str, payment_id: str, body: ReasonIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Void a payment with a reason. Owner only."""
    inv = _visible(db, invoice_id, user)
    pay = get_owned(db, Payment, payment_id, user, "Payment")
    if pay.invoice_id != inv.id or pay.voided_at:
        raise conflict("This payment is already voided or belongs to another bill.")
    pay.voided_at, pay.void_reason = utcnow(), body.reason
    db.execute(update(Invoice).where(Invoice.id == inv.id).values(paid=Invoice.paid - pay.amount)
               .execution_options(synchronize_session=False))
    audit(db, user, "payment.voided", "invoice", inv.id, amount=pay.amount, receipt=pay.receipt_number, reason=body.reason)
    db.commit()
    db.refresh(inv)
    return invoice_out(db, inv)


@router.post("/{invoice_id}/void", response_model=InvoiceOut)
def void_invoice(invoice_id: str, body: ReasonIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Void a bill that has no payments. Owner only."""
    inv = _visible(db, invoice_id, user)
    if inv.voided_at:
        raise conflict("This bill is already voided.")
    if inv.paid:
        raise conflict("Void the recorded payments first.")
    inv.voided_at, inv.void_reason = utcnow(), body.reason
    audit(db, user, "invoice.voided", "invoice", inv.id, total=inv.total, reason=body.reason)
    db.commit()
    return invoice_out(db, inv)
