from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from .conftest import patient


def check_in(clinic, p, doctor=None, **kw):
    return clinic.desk.post("/queue", {"patient_id": p["id"], "doctor_id": (doctor or clinic.doctor).id, **kw})


def test_tokens_count_up_per_doctor(clinic):
    ps = [patient(clinic.desk, f"P {n}", f"900000020{n}") for n in range(3)]
    assert [check_in(clinic, p)["token_number"] for p in ps] == [1, 2, 3]
    assert check_in(clinic, ps[0], clinic.doctor2)["token_number"] == 1
    clinic.desk.post("/queue", {"patient_id": ps[0]["id"], "doctor_id": clinic.doctor.id}, 409)


def test_simultaneous_check_ins_get_different_tokens(clinic):
    ps = [patient(clinic.desk, f"P {n}", f"90000003{n:02d}") for n in range(16)]
    with ThreadPoolExecutor(8) as pool:
        tokens = list(pool.map(lambda p: check_in(clinic, p)["token_number"], ps))
    assert sorted(tokens) == list(range(1, 17))


def test_next_patient_order_and_one_at_a_time(clinic):
    a, b, c = (patient(clinic.desk, f"P {n}", f"900000040{n}") for n in range(3))
    check_in(clinic, a)
    check_in(clinic, b)
    check_in(clinic, c, priority=True)
    line = clinic.desk.get("/queue", status="waiting")
    assert [(v["patient"]["id"], v["position"]) for v in line] == [(c["id"], 1), (a["id"], 2), (b["id"], 3)]
    first = clinic.doctor.post("/queue/next", expect=200, doctor_id=clinic.doctor.id)
    assert first["patient"]["id"] == c["id"] and first["status"] == "in_consultation" and first["consultation_id"]
    err = clinic.desk.post("/queue/next", expect=409, doctor_id=clinic.doctor.id)
    assert err["error"]["code"] == "doctor_busy"
    clinic.doctor2.post("/queue/next", expect=403, doctor_id=clinic.doctor.id)


def test_corrections(clinic):
    a, b = patient(clinic.desk), patient(clinic.desk, "B Test", "9000000002")
    va, vb = check_in(clinic, a), check_in(clinic, b)
    moved = clinic.desk.patch(f"/queue/{va['id']}", {"doctor_id": clinic.doctor2.id, "reason": "Fever"})
    assert moved["doctor"]["id"] == clinic.doctor2.id and moved["token_number"] == 1
    clinic.desk.post(f"/queue/{vb['id']}/cancel", {"reason": ""}, 422)
    assert clinic.desk.post(f"/queue/{vb['id']}/cancel", {"reason": "Left early"}, 200)["status"] == "cancelled"
    clinic.doctor2.post(f"/queue/{va['id']}/start", expect=200)
    assert clinic.desk.post(f"/queue/{va['id']}/return", expect=200)["status"] == "waiting"
    clinic.doctor2.post("/queue/next", expect=200, doctor_id=clinic.doctor2.id)
    clinic.desk.post(f"/queue/{va['id']}/cancel", {"reason": "Too late"}, 409)


def test_search_and_filter(clinic):
    a, b = patient(clinic.desk), patient(clinic.desk, "Bina Test", "9000000002")
    check_in(clinic, a)
    check_in(clinic, b, clinic.doctor2)
    assert len(clinic.desk.get("/queue")) == 2
    assert [v["patient"]["id"] for v in clinic.desk.get("/queue", q="bina")] == [b["id"]]
    assert [v["patient"]["id"] for v in clinic.desk.get("/queue", doctor_id=clinic.doctor.id)] == [a["id"]]


def test_appointments(clinic):
    p, q = patient(clinic.desk), patient(clinic.desk, "Q Test", "9000000002")
    soon = datetime.now(timezone.utc) + timedelta(minutes=1)
    body = {"patient_id": p["id"], "doctor_id": clinic.doctor.id, "starts_at": soon.isoformat()}
    a = clinic.desk.post("/appointments", body)
    clash = {**body, "patient_id": q["id"], "starts_at": (soon + timedelta(minutes=10)).isoformat()}
    assert clinic.desk.post("/appointments", clash, 409)["error"]["code"] == "slot_taken"
    clinic.desk.post("/appointments", {**body, "starts_at": "2020-01-01T10:00:00Z"}, 422)
    clinic.desk.post("/appointments", {**body, "starts_at": "2030-01-01T10:00:00"}, 422)
    v = check_in(clinic, p, appointment_id=a["id"])
    assert v["appointment_id"] == a["id"]
    clinic.desk.post(f"/appointments/{a['id']}/cancel", {"reason": "Not needed"}, 409)
    later = clinic.desk.post("/appointments", {**body, "patient_id": q["id"], "starts_at": (soon + timedelta(days=2)).isoformat()})
    moved = clinic.desk.patch(f"/appointments/{later['id']}", {"starts_at": (soon + timedelta(days=3)).isoformat()})
    assert moved["starts_at"] != later["starts_at"]
    assert clinic.desk.post(f"/appointments/{later['id']}/cancel", {"reason": "Travelling"}, 200)["status"] == "cancelled"
