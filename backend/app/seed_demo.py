"""Fictional records for demonstrations. Refuses any database not named 'demo' or not empty."""
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from .config import settings
from .database import new_id, utcnow, write_session
from .models import (Appointment, Asset, Clinic, Consultation, Expense, Invoice, InvoiceItem, Patient, Payment,
                     Prescription, PrescriptionItem, Service, User, Visit)
from .security import hash_secret
from .services import clinic_today, next_number

DEMO_PASSWORD = "Demo-clinic-2026"

PEOPLE = [
    ("Aarohi Demo", 1988, "female", "Penicillin", "Hypertension"), ("Bhavin Sample", 1975, "male", "", "Type 2 diabetes"),
    ("Charu Example", 1996, "female", "", ""), ("Devang Testwala", 1962, "male", "Sulfa drugs", "Hypertension"),
    ("Esha Placeholder", 2017, "female", "", "Asthma"), ("Farhan Mockwell", 1991, "male", "", ""),
    ("Gauri Fictional", 1984, "female", "Peanuts", ""), ("Harsh Demoson", 2003, "male", "", ""),
    ("Isha Samplekar", 1970, "female", "", "Hypothyroidism"), ("Jignesh Trialbhai", 1958, "male", "Aspirin", "Osteoarthritis"),
    ("Kavya Notreal", 1999, "female", "", ""), ("Laksh Inventado", 2012, "male", "", ""),
]
NOTES = [
    ("Sore throat for three days", "Throat mildly red. No difficulty swallowing.", "Recorded by clinician: viral sore throat", "Fluids and rest. Return if fever lasts beyond three days."),
    ("Routine blood pressure review", "Feeling well. Home readings discussed.", "Recorded by clinician: blood pressure review", "Continue current plan. Home log twice a week."),
    ("Low back pain after lifting", "No leg weakness. Pain on bending.", "Recorded by clinician: mechanical back pain", "Activity advice given. Physiotherapy referral discussed."),
    ("Follow-up visit", "Symptoms settled since last visit.", "Recorded by clinician: resolved", "No further visits needed unless symptoms return."),
]


def seed() -> None:
    if "demo" not in settings.resolved_database_url.rsplit("/", 1)[-1]:
        sys.exit("Refusing: DATABASE_URL must point at a database whose name contains 'demo'.")
    rng = random.Random(7)
    with write_session() as db:
        if db.scalar(select(func.count(Clinic.id))):
            print("The demo database already has data. Nothing changed.")
            return
        c = Clinic(name="Neem Tree Family Clinic (demo)", address="12 Example Road, Sampletown", phone="+910000000000",
                   email="hello@demo.example", registration_no="DEMO-0001", token_prefix="N", default_fee=50000,
                   receipt_footer="Demonstration receipt. Not valid for claims.")
        db.add(c)
        db.flush()
        pw = hash_secret(DEMO_PASSWORD)

        def member(slug, name, role, **kw):
            u = User(clinic_id=c.id, email=f"{slug}@demo.example", full_name=name, role=role, password_hash=pw, **kw)
            db.add(u)
            db.flush()
            return u

        boss = member("owner", "Meera Demo-Owner", "owner")
        d1 = member("doctor", "Dr. Rohan Demo", "doctor", specialization="General medicine", registration_no="DEMO-G-101", fee=50000)
        d2 = member("doctor2", "Dr. Nisha Sample", "doctor", specialization="Paediatrics", registration_no="DEMO-P-202", fee=60000)
        desk = member("receptionist", "Tara Demo-Desk", "receptionist")

        services = [Service(clinic_id=c.id, name=n, price=p) for n, p in [
            ("Consultation, general", 50000), ("Consultation, paediatric", 60000), ("Follow-up consultation", 30000),
            ("ECG", 40000), ("Dressing", 15000), ("Nebulisation", 20000), ("Blood glucose test", 10000)]]
        db.add_all(services)
        db.flush()

        patients = []
        for n, (name, year, sex, allergy, chronic) in enumerate(PEOPLE):
            patients.append(Patient(
                clinic_id=c.id, code=f"P-{next_number(db, f'{c.id}:patient'):05d}", full_name=name,
                date_of_birth=date(year, rng.randint(1, 12), rng.randint(1, 28)), sex=sex, phone=f"+91000000{n + 1001}",
                address=f"{n + 3} Example Lane, Sampletown", allergies=allergy, chronic_conditions=chronic,
                blood_group=rng.choice(["A+", "B+", "O+", "AB+", "O-"]), created_by=desk.id, created_at=utcnow() - timedelta(days=60 - n)))
        db.add_all(patients)
        db.flush()

        tz, today = ZoneInfo(c.timezone), clinic_today(c)
        year = today.year

        def visit(p, d, day, status, hour, reason):
            token = next_number(db, f"token:{d.id}:{day.isoformat()}")
            at = datetime.combine(day, time(hour, rng.randint(0, 59)), tz).astimezone(timezone.utc)
            v = Visit(id=new_id(), clinic_id=c.id, patient_id=p.id, doctor_id=d.id, queue_date=day, token_number=token,
                      status=status, reason=reason, checked_in_at=at, created_by=desk.id,
                      started_at=at + timedelta(minutes=12) if status != "waiting" else None,
                      completed_at=at + timedelta(minutes=25) if status == "completed" else None)
            db.add(v)
            db.flush()
            return v, at

        def done(p, d, day, hour):
            complaint, notes, assessment, plan = rng.choice(NOTES)
            v, at = visit(p, d, day, "completed", hour, complaint)
            con = Consultation(
                id=new_id(), clinic_id=c.id, visit_id=v.id, patient_id=p.id, doctor_id=d.id, status="completed", version=2,
                chief_complaint=complaint, notes=notes, assessment=assessment, plan=plan, bp_systolic=rng.randint(112, 142),
                bp_diastolic=rng.randint(70, 88), pulse=rng.randint(64, 92), temperature=round(rng.uniform(97.6, 99.4), 1),
                spo2=rng.randint(96, 99), weight_kg=rng.randint(48, 84), started_at=v.started_at, completed_at=v.completed_at,
                follow_up_date=day + timedelta(days=14) if rng.random() < .4 else None)
            db.add(con)
            db.flush()
            if rng.random() < .6:
                rx = Prescription(id=new_id(), clinic_id=c.id, consultation_id=con.id, patient_id=p.id, doctor_id=d.id,
                                  number=f"RX-{year}-{next_number(db, f'{c.id}:rx:{year}'):05d}", issued_at=v.completed_at)
                rx.items = [PrescriptionItem(position=0, medicine="Demo medicine A", strength="10 mg", form="Tablet", dose="1 tablet",
                                             frequency="Twice a day", duration="5 days", instructions="After food. Demo entry only.")]
                db.add(rx)
            lines = [services[1] if d is d2 else services[0]] + rng.sample(services[3:], rng.randint(0, 2))
            sub = sum(s.price for s in lines)
            disc = 5000 if rng.random() < .15 else 0
            total = sub - disc
            paid = total if rng.random() < .82 else rng.choice([0, total // 2])
            when = v.completed_at + timedelta(minutes=5)
            inv = Invoice(id=new_id(), clinic_id=c.id, number=f"INV-{year}-{next_number(db, f'{c.id}:invoice:{year}'):05d}",
                          patient_id=p.id, visit_id=v.id, doctor_id=d.id, subtotal=sub, discount=disc,
                          discount_reason="Demo courtesy discount" if disc else "", discount_by=desk.id if disc else None, total=total,
                          paid=paid, idempotency_key=new_id(), created_by=desk.id, created_at=when)
            inv.items = [InvoiceItem(position=i, service_id=s.id, description=s.name, quantity=1, unit_price=s.price, amount=s.price)
                         for i, s in enumerate(lines)]
            db.add(inv)
            db.flush()
            if paid:
                db.add(Payment(clinic_id=c.id, invoice_id=inv.id, amount=paid, method=rng.choice(["cash", "upi", "upi", "card"]),
                               receipt_number=f"RCT-{year}-{next_number(db, f'{c.id}:receipt:{year}'):05d}",
                               idempotency_key=new_id(), recorded_by=desk.id, created_at=when + timedelta(minutes=2)))

        for back in range(24, 0, -1):
            day = today - timedelta(days=back)
            if day.weekday() == 6:
                continue
            for n, p in enumerate(rng.sample(patients, rng.randint(3, 5))):
                done(p, d2 if p.date_of_birth.year > 2008 else d1, day, 10 + n)

        # Today: some finished, some waiting, one booked for later.
        hour = max(0, min(datetime.now(tz).hour - 2, 20))
        done(patients[0], d1, today, hour)
        done(patients[4], d2, today, hour)
        for p, d, why in [(patients[1], d1, "Sugar review"), (patients[2], d1, "Headache"), (patients[3], d1, "BP check"),
                          (patients[11], d2, "Cough"), (patients[6], d1, "Skin rash")]:
            v, _ = visit(p, d, today, "waiting", hour, why)
            v.checked_in_at = utcnow() - timedelta(minutes=rng.randint(4, 40))
        for n, p in enumerate([patients[7], patients[8], patients[9]]):
            db.add(Appointment(clinic_id=c.id, patient_id=p.id, doctor_id=d1.id, reason="Booked by phone", created_by=desk.id,
                               starts_at=(utcnow() + timedelta(days=1 if n else 0, minutes=30 + n * 30)).replace(second=0, microsecond=0)))

        for back, cat, what, amount in [(22, "rent", "Clinic rent", 2500000), (20, "supplies", "Gloves and syringes", 420000),
                                        (15, "utilities", "Electricity", 310000), (9, "maintenance", "Air conditioner service", 180000),
                                        (4, "supplies", "Dressing material", 150000)]:
            db.add(Expense(clinic_id=c.id, category=cat, description=what, amount=amount, method="bank", vendor="Demo vendor",
                           spent_on=today - timedelta(days=back), idempotency_key=new_id(), recorded_by=boss.id))
        db.add_all([
            Asset(clinic_id=c.id, name="ECG machine", category="Diagnostics", serial_no="DEMO-ECG-1", purchased_on=today - timedelta(days=700),
                  cost=8500000, salvage_value=850000, useful_life_years=7),
            Asset(clinic_id=c.id, name="Examination couch", category="Furniture", purchased_on=today - timedelta(days=1100),
                  cost=2200000, salvage_value=200000, useful_life_years=10),
            Asset(clinic_id=c.id, name="Nebuliser", category="Treatment", purchased_on=today - timedelta(days=240), cost=450000, useful_life_years=4)])
        db.commit()
    print("Demo data added. Accounts: owner@, doctor@, doctor2@, receptionist@demo.example")
    print(f"Password for all of them: {DEMO_PASSWORD}")
