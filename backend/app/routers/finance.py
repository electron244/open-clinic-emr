"""Reports, expenses, equipment and the home-screen numbers."""
from collections import defaultdict
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db, utcnow
from ..errors import conflict, forbidden, invalid
from ..models import Appointment, Asset, Expense, Invoice, Patient, Payment, User, Visit
from ..schemas import AssetIn, AssetOut, ExpenseIn, ExpenseOut, Page, ReasonIn
from ..security import current_user, owner
from ..services import audit, clinic_of, clinic_today, day_bounds, get_owned, paginate

router = APIRouter(tags=["Finance and reports"])


@router.get("/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Today's counts and collections for the home screens."""
    clinic = clinic_of(db, user)
    today = clinic_today(clinic)
    start, end = day_bounds(clinic, today, today)
    mine = user.role == "doctor"

    visits = select(Visit.status, func.count()).where(Visit.clinic_id == clinic.id, Visit.queue_date == today).group_by(Visit.status)
    appts = select(func.count(Appointment.id)).where(Appointment.clinic_id == clinic.id, Appointment.starts_at >= start,
                                                     Appointment.starts_at < end, Appointment.status == "scheduled")
    paid = select(func.coalesce(func.sum(Payment.amount), 0)).join(Payment.invoice).where(
        Payment.clinic_id == clinic.id, Payment.voided_at.is_(None), Payment.created_at >= start, Payment.created_at < end)
    due = select(func.coalesce(func.sum(Invoice.total - Invoice.paid), 0)).where(
        Invoice.clinic_id == clinic.id, Invoice.voided_at.is_(None))
    if mine:
        visits = visits.where(Visit.doctor_id == user.id)
        appts = appts.where(Appointment.doctor_id == user.id)
        paid = paid.where(Invoice.doctor_id == user.id)
        due = due.where(Invoice.doctor_id == user.id)
    counts = dict(db.execute(visits).all())
    return {
        "date": today, "waiting": counts.get("waiting", 0), "in_consultation": counts.get("in_consultation", 0),
        "completed": counts.get("completed", 0), "appointments_left": db.scalar(appts),
        "patients": db.scalar(select(func.count(Patient.id)).where(Patient.clinic_id == clinic.id, Patient.archived_at.is_(None))),
        "collected_today": db.scalar(paid), "outstanding": db.scalar(due),
    }


@router.get("/finance/summary")
def summary(start: date, end: date, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Owner: whole clinic. Doctor: only bills from their own visits, without expenses or profit."""
    if user.role == "receptionist":
        raise forbidden("Finance reports are for doctors and the clinic owner.")
    if end < start:
        raise invalid("The end date is before the start date.")
    if (end - start).days > 366:
        raise invalid("Choose a range of one year or less.")
    clinic = clinic_of(db, user)
    tz = ZoneInfo(clinic.timezone)
    lo, hi = day_bounds(clinic, start, end)
    full = user.role == "owner"

    inv_q = select(Invoice).where(Invoice.clinic_id == clinic.id, Invoice.voided_at.is_(None),
                                  Invoice.created_at >= lo, Invoice.created_at < hi)
    pay_q = select(Payment).join(Payment.invoice).where(Payment.clinic_id == clinic.id, Payment.voided_at.is_(None),
                                                        Payment.created_at >= lo, Payment.created_at < hi)
    due_q = select(func.coalesce(func.sum(Invoice.total - Invoice.paid), 0)).where(
        Invoice.clinic_id == clinic.id, Invoice.voided_at.is_(None))
    if not full:
        inv_q, pay_q, due_q = (s.where(Invoice.doctor_id == user.id) for s in (inv_q, pay_q, due_q))
    invoices, payments = db.scalars(inv_q).all(), db.scalars(pay_q).all()
    expenses = db.scalars(select(Expense).where(Expense.clinic_id == clinic.id, Expense.voided_at.is_(None),
                                                Expense.spent_on >= start, Expense.spent_on <= end)).all() if full else []

    days = {start + timedelta(days=n): {"billed": 0, "collected": 0, "expenses": 0} for n in range((end - start).days + 1)}
    methods, categories = defaultdict(int), defaultdict(int)
    for i in invoices:
        days[i.created_at.astimezone(tz).date()]["billed"] += i.total
    for p in payments:
        days[p.created_at.astimezone(tz).date()]["collected"] += p.amount
        methods[p.method] += p.amount
    for e in expenses:
        days[e.spent_on]["expenses"] += e.amount
        categories[e.category] += e.amount

    billed, collected, spent = (sum(i.total for i in invoices), sum(p.amount for p in payments), sum(e.amount for e in expenses))
    out = {
        "start": start, "end": end, "scope": "clinic" if full else "own_visits", "invoice_count": len(invoices),
        "gross": sum(i.subtotal for i in invoices), "discounts": sum(i.discount for i in invoices),
        "billed": billed, "collected": collected, "collected_by_method": dict(methods),
        "outstanding_in_period": sum(i.balance for i in invoices), "outstanding_total": db.scalar(due_q),
        "days": [{"date": d, **v} for d, v in days.items()],
    }
    if full:
        out |= {"expenses": spent, "expenses_by_category": dict(categories),
                "profit": billed - spent, "net_cash": collected - spent}
    return out


# ---- expenses
@router.get("/expenses", response_model=Page)
def list_expenses(start: date | None = None, end: date | None = None, category: str | None = None,
                  page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                  user: User = Depends(owner), db: Session = Depends(get_db)):
    """Expense ledger by date and category. Owner only."""
    stmt = select(Expense).where(Expense.clinic_id == user.clinic_id)
    if start:
        stmt = stmt.where(Expense.spent_on >= start)
    if end:
        stmt = stmt.where(Expense.spent_on <= end)
    if category:
        stmt = stmt.where(Expense.category == category)
    rows, total = paginate(db, stmt.order_by(Expense.spent_on.desc(), Expense.created_at.desc()), page, page_size)
    return {"items": [ExpenseOut.model_validate(e) for e in rows], "total": total, "page": page, "page_size": page_size}


@router.post("/expenses", response_model=ExpenseOut, status_code=201)
def add_expense(body: ExpenseIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Record an expense. Owner only."""
    earlier = db.scalar(select(Expense).where(Expense.clinic_id == user.clinic_id, Expense.idempotency_key == body.idempotency_key))
    if earlier:
        return earlier
    if body.spent_on > clinic_today(clinic_of(db, user)):
        raise invalid("The expense date cannot be in the future.")
    row = Expense(**body.model_dump(), clinic_id=user.clinic_id, recorded_by=user.id)
    db.add(row)
    db.flush()
    audit(db, user, "expense.recorded", "expense", row.id, amount=row.amount, category=row.category)
    db.commit()
    return row


@router.post("/expenses/{expense_id}/void", response_model=ExpenseOut)
def void_expense(expense_id: str, body: ReasonIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Void an expense with a reason. Owner only."""
    row = get_owned(db, Expense, expense_id, user, "Expense")
    if row.voided_at:
        raise conflict("This expense is already voided.")
    row.voided_at, row.void_reason = utcnow(), body.reason
    audit(db, user, "expense.voided", "expense", row.id, amount=row.amount, reason=body.reason)
    db.commit()
    return row


# ---- equipment
def _asset_out(a: Asset, today: date) -> AssetOut:
    """Straight-line depreciation from cost to salvage value over the useful life."""
    until = min(today, a.disposed_on or today)
    age_days = max(0, (until - a.purchased_on).days)
    life_days = a.useful_life_years * 365.25
    lost = round((a.cost - a.salvage_value) * min(1, age_days / life_days))
    data = {k: getattr(a, k) for k in AssetOut.model_fields if k != "book_value"}
    return AssetOut(**data, book_value=0 if a.disposed_on else a.cost - lost)


@router.get("/assets", response_model=list[AssetOut])
def list_assets(user: User = Depends(owner), db: Session = Depends(get_db)):
    """Equipment with today's estimated value. Owner only."""
    today = clinic_today(clinic_of(db, user))
    rows = db.scalars(select(Asset).where(Asset.clinic_id == user.clinic_id).order_by(Asset.disposed_on.is_not(None), Asset.name))
    return [_asset_out(a, today) for a in rows]


def _save_asset(db, user, row: Asset, action: str) -> AssetOut:
    today = clinic_today(clinic_of(db, user))
    if row.purchased_on > today:
        raise invalid("The purchase date cannot be in the future.")
    db.add(row)
    db.flush()
    audit(db, user, action, "asset", row.id)
    db.commit()
    return _asset_out(row, today)


@router.post("/assets", response_model=AssetOut, status_code=201)
def add_asset(body: AssetIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Record a piece of equipment. Owner only."""
    return _save_asset(db, user, Asset(**body.model_dump(), clinic_id=user.clinic_id), "asset.added")


@router.put("/assets/{asset_id}", response_model=AssetOut)
def update_asset(asset_id: str, body: AssetIn, user: User = Depends(owner), db: Session = Depends(get_db)):
    """Change or dispose of equipment. Owner only."""
    row = get_owned(db, Asset, asset_id, user, "Asset")
    for k, v in body.model_dump().items():
        setattr(row, k, v)
    return _save_asset(db, user, row, "asset.updated")
