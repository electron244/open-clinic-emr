from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from .conftest import patient

TODAY = datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()


def key(n):
    return f"test-key-{n}"


def bill(api, p, n=1, expect=201, **kw):
    body = {"patient_id": p["id"], "idempotency_key": key(f"inv{n}"),
            "items": [{"description": "Consultation", "unit_price": 50000}, {"description": "Dressing", "unit_price": 15000, "quantity": 2}]}
    return api.post("/invoices", {**body, **kw}, expect)


def pay(api, inv, amount, n=1, expect=201, method="cash"):
    return api.post(f"/invoices/{inv['id']}/payments", {"amount": amount, "method": method, "idempotency_key": key(f"pay{n}")}, expect)


def test_server_calculates_totals(clinic):
    inv = bill(clinic.desk, patient(clinic.desk))
    assert (inv["subtotal"], inv["total"], inv["balance"], inv["status"]) == (80000, 80000, 80000, "pending")
    bill(clinic.desk, inv["patient"], 2, 422, total=1)  # a total sent by the client is refused
    bill(clinic.desk, inv["patient"], 3, 422, items=[{"description": "Refund", "unit_price": -500}])
    bill(clinic.desk, inv["patient"], 4, 422, items=[])


def test_listed_services_use_the_clinic_price(clinic):
    clinic.desk.post("/services", {"name": "ECG", "price": 40000}, 403)
    s = clinic.owner.post("/services", {"name": "ECG", "price": 40000})
    p = patient(clinic.desk)
    assert bill(clinic.desk, p, items=[{"service_id": s["id"], "quantity": 2}])["total"] == 80000
    bill(clinic.desk, p, 2, 422, items=[{"service_id": s["id"], "unit_price": 1}])


def test_partial_then_full_payment(clinic):
    inv = bill(clinic.desk, patient(clinic.desk))
    half = pay(clinic.desk, inv, 30000, 1)
    assert (half["status"], half["balance"]) == ("partially_paid", 50000)
    assert pay(clinic.desk, inv, 50001, 2, 409)["error"]["details"]["balance"] == 50000
    full = pay(clinic.desk, inv, 50000, 3, method="upi")
    assert (full["status"], full["balance"]) == ("paid", 0)
    receipts = [x["receipt_number"] for x in full["payments"]]
    assert len(set(receipts)) == 2
    for bad in (0, -100):
        pay(clinic.desk, inv, bad, 9, 422)


def test_repeated_submission_is_recorded_once(clinic):
    p = patient(clinic.desk)
    a, b = bill(clinic.desk, p), bill(clinic.desk, p)
    assert a["id"] == b["id"]
    pay(clinic.desk, a, 10000)
    again = pay(clinic.desk, a, 10000)
    assert again["paid"] == 10000 and len(again["payments"]) == 1
    assert pay(clinic.desk, a, 20000, 1, 409)["error"]["code"] == "key_reused"


def test_simultaneous_payments_cannot_overpay(clinic):
    inv = bill(clinic.desk, patient(clinic.desk))

    def attempt(n):
        return clinic.desk.call("POST", f"/invoices/{inv['id']}/payments",
                                json={"amount": 30000, "method": "cash", "idempotency_key": key(f"race{n}")}).status_code

    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(attempt, range(8)))
    assert sorted(codes) == [201, 201] + [409] * 6
    assert clinic.desk.get(f"/invoices/{inv['id']}")["paid"] == 60000


def test_discount_needs_a_reason_and_authority(clinic):
    p = patient(clinic.desk)
    bill(clinic.desk, p, 1, 422, discount=5000)
    bill(clinic.desk, p, 2, 403, discount=8001, discount_reason="Over ten percent")
    assert bill(clinic.desk, p, 3, discount=8000, discount_reason="Senior citizen")["total"] == 72000
    assert bill(clinic.owner, p, 4, discount=80000, discount_reason="Charity care")["status"] == "paid"
    bill(clinic.owner, p, 5, 422, discount=80001, discount_reason="Too much")


def test_voiding(clinic):
    inv = bill(clinic.desk, patient(clinic.desk))
    paid = pay(clinic.desk, inv, 30000)
    path = f"/invoices/{inv['id']}/payments/{paid['payments'][0]['id']}/void"
    clinic.desk.post(path, {"reason": "Mistake"}, 403)
    clinic.owner.post(f"/invoices/{inv['id']}/void", {"reason": "Mistake"}, 409)
    assert clinic.owner.post(path, {"reason": "Mistake"}, 200)["balance"] == 80000
    clinic.owner.post(path, {"reason": "Mistake"}, 409)
    assert clinic.owner.post(f"/invoices/{inv['id']}/void", {"reason": "Mistake"}, 200)["status"] == "void"
    pay(clinic.desk, inv, 100, 5, 409)


def test_one_live_bill_per_visit(clinic):
    p = patient(clinic.desk)
    v = clinic.desk.post("/queue", {"patient_id": p["id"], "doctor_id": clinic.doctor.id})
    inv = bill(clinic.desk, p, 1, visit_id=v["id"])
    bill(clinic.desk, p, 2, 409, visit_id=v["id"])
    clinic.desk.post(f"/queue/{v['id']}/cancel", {"reason": "Left"}, 409)
    clinic.doctor.get(f"/invoices/{inv['id']}")
    clinic.doctor2.get(f"/invoices/{inv['id']}", 403)
    clinic.owner.post(f"/invoices/{inv['id']}/void", {"reason": "Wrong items"}, 200)
    bill(clinic.desk, p, 3, visit_id=v["id"])


def test_summary_separates_every_figure(clinic):
    p = patient(clinic.desk)
    v = clinic.desk.post("/queue", {"patient_id": p["id"], "doctor_id": clinic.doctor.id})
    a = bill(clinic.desk, p, 1, visit_id=v["id"], discount=8000, discount_reason="Senior citizen")
    pay(clinic.desk, a, 30000, 1)
    b = bill(clinic.owner, p, 2)
    pay(clinic.owner, b, 80000, 2, method="upi")
    e = {"category": "rent", "description": "Rent", "amount": 20000, "method": "bank", "spent_on": TODAY, "idempotency_key": key("e1")}
    clinic.owner.post("/expenses", e)
    clinic.owner.post("/expenses", e)  # same key, counted once
    void = clinic.owner.post("/expenses", {**e, "idempotency_key": key("e2"), "amount": 999})
    clinic.owner.post(f"/expenses/{void['id']}/void", {"reason": "Typed twice"}, 200)
    s = clinic.owner.get("/finance/summary", start=TODAY, end=TODAY)
    assert {k: s[k] for k in ("gross", "discounts", "billed", "collected", "outstanding_total", "expenses", "profit", "net_cash")} == {
        "gross": 160000, "discounts": 8000, "billed": 152000, "collected": 110000, "outstanding_total": 42000,
        "expenses": 20000, "profit": 132000, "net_cash": 90000}
    assert s["collected_by_method"] == {"cash": 30000, "upi": 80000}
    assert s["days"] == [{"date": TODAY, "billed": 152000, "collected": 110000, "expenses": 20000}]
    mine = clinic.doctor.get("/finance/summary", start=TODAY, end=TODAY)
    assert mine["billed"] == 72000 and mine["scope"] == "own_visits" and "profit" not in mine
    clinic.desk.get("/finance/summary", 403, start=TODAY, end=TODAY)
    clinic.owner.get("/finance/summary", 422, start=TODAY, end="2020-01-01")


def test_dashboard_reflects_records(clinic):
    zero = clinic.desk.get("/dashboard")
    assert (zero["waiting"], zero["patients"], zero["collected_today"]) == (0, 0, 0)
    p = patient(clinic.desk)
    clinic.desk.post("/queue", {"patient_id": p["id"], "doctor_id": clinic.doctor.id})
    pay(clinic.desk, bill(clinic.desk, p), 30000)
    d = clinic.desk.get("/dashboard")
    assert (d["waiting"], d["patients"], d["collected_today"], d["outstanding"]) == (1, 1, 30000, 50000)


@pytest.mark.parametrize("who", ["desk", "doctor"])
def test_expenses_and_equipment_are_owner_only(clinic, who):
    getattr(clinic, who).get("/expenses", 403)
    getattr(clinic, who).get("/assets", 403)


def test_equipment_value(clinic):
    bought = (date.today() - timedelta(days=731)).isoformat()
    a = clinic.owner.post("/assets", {"name": "ECG machine", "purchased_on": bought, "cost": 1000000, "salvage_value": 200000, "useful_life_years": 4})
    assert 598000 <= a["book_value"] <= 602000  # two of four years used
    clinic.owner.post("/assets", {"name": "Bad", "purchased_on": bought, "cost": 100, "salvage_value": 200, "useful_life_years": 4}, 422)
