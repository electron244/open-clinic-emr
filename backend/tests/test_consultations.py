import pytest

from .conftest import patient

ITEM = {"medicine": "Amoxicillin (test)", "strength": "500 mg", "form": "Capsule", "dose": "1 capsule",
        "frequency": "Three times a day", "duration": "5 days", "instructions": "After food"}
BODY = {"version": 1, "chief_complaint": "Cough", "notes": "Clear chest", "assessment": "As entered", "plan": "Rest",
        "vitals": {"bp_systolic": 122, "bp_diastolic": 78, "pulse": 76, "temperature": 98.6, "spo2": 98,
                   "glucose": 5.4, "glucose_unit": "mmol/L", "glucose_context": "fasting"},
        "prescription": {"items": [ITEM], "notes": ""}}


@pytest.fixture
def consult(clinic):
    p = patient(clinic.doctor, clinical={"allergies": "Amoxicillin, dust"})
    clinic.desk.post("/queue", {"patient_id": p["id"], "doctor_id": clinic.doctor.id})
    v = clinic.doctor.post("/queue/next", expect=200, doctor_id=clinic.doctor.id)
    return clinic, p, v["consultation_id"], v["id"]


def test_save_complete_and_reload(consult):
    clinic, p, cid, vid = consult
    saved = clinic.doctor.put(f"/consultations/{cid}", BODY)
    assert saved["version"] == 2 and saved["vitals"]["temperature"] == 98.6 and saved["vitals"]["glucose_unit"] == "mmol/L"
    assert saved["prescription"]["number"] is None
    assert any("recorded allergy" in w for w in saved["warnings"])
    done = clinic.doctor.post(f"/consultations/{cid}/complete", {**BODY, "version": 2}, 200)
    assert done["status"] == "completed" and done["prescription"]["number"].startswith("RX-")
    again = clinic.doctor.get(f"/consultations/{cid}")
    assert again["prescription"]["items"] == [ITEM] and again["doctor"]["id"] == clinic.doctor.id and again["patient"]["id"] == p["id"]
    assert [v["status"] for v in clinic.desk.get("/queue") if v["id"] == vid] == ["completed"]
    history = clinic.doctor2.get(f"/patients/{p['id']}/consultations")
    assert history[0]["assessment"] == "As entered" and history[0]["medicines"] == ["Amoxicillin (test)"]


def test_only_the_responsible_doctor_can_write_or_prescribe(consult):
    clinic, p, cid, _ = consult
    for who in (clinic.desk, clinic.owner, clinic.doctor2):
        who.put(f"/consultations/{cid}", BODY, 403)
        who.post(f"/consultations/{cid}/complete", BODY, 403)
    clinic.desk.get(f"/consultations/{cid}", 403)
    clinic.doctor2.get(f"/consultations/{cid}", 403)  # drafts are private to their author
    assert clinic.desk.get("/queue")[0]["consultation_id"] is None


def test_other_clinic_cannot_read(consult, make_clinic):
    _, _, cid, _ = consult
    make_clinic().doctor.get(f"/consultations/{cid}", 404)


def test_stale_save_is_refused(consult):
    clinic, _, cid, _ = consult
    clinic.doctor.put(f"/consultations/{cid}", BODY)
    assert clinic.doctor.put(f"/consultations/{cid}", BODY, 409)["error"]["code"] == "stale_version"


@pytest.mark.parametrize("vitals", [
    {"bp_systolic": 120}, {"bp_systolic": 70, "bp_diastolic": 90}, {"spo2": 101}, {"pulse": 5},
    {"temperature": 37, "temperature_unit": "F"}, {"temperature": 98.6, "temperature_unit": "C"},
    {"glucose": 110, "glucose_unit": "mmol/L"}])
def test_impossible_vitals_are_refused(consult, vitals):
    clinic, _, cid, _ = consult
    clinic.doctor.put(f"/consultations/{cid}", {**BODY, "vitals": vitals}, 422)


def test_unusual_vitals_are_kept_with_a_warning(consult):
    clinic, _, cid, _ = consult
    out = clinic.doctor.put(f"/consultations/{cid}", {**BODY, "vitals": {"spo2": 85}, "prescription": {}})
    assert out["vitals"]["spo2"] == 85 and "SpO2 85%" in out["warnings"][0]


def test_amendment_keeps_the_original(consult):
    clinic, _, cid, _ = consult
    clinic.doctor.post(f"/consultations/{cid}/complete", BODY, 200)
    clinic.doctor.put(f"/consultations/{cid}", {**BODY, "version": 2}, 409)
    clinic.doctor.post(f"/consultations/{cid}/amend", {**BODY, "version": 2, "plan": "Changed"}, 422)
    out = clinic.doctor.post(f"/consultations/{cid}/amend", {**BODY, "version": 2, "plan": "Changed", "reason": "Typing error"}, 200)
    assert out["plan"] == "Changed"
    revs = clinic.doctor.get(f"/consultations/{cid}/revisions")
    assert revs[0]["snapshot"]["plan"] == "Rest" and revs[0]["reason"] == "Typing error"


def test_empty_consultation_cannot_be_completed(consult):
    clinic, _, cid, _ = consult
    clinic.doctor.post(f"/consultations/{cid}/complete", {"version": 1}, 422)
    # Once something is written, the call cannot be undone by reception.
    clinic.doctor.put(f"/consultations/{cid}", BODY)
    visit = clinic.desk.get("/queue")[0]
    clinic.desk.post(f"/queue/{visit['id']}/return", expect=409)


def test_audit_trail_has_events_but_no_clinical_text(consult):
    clinic, p, cid, _ = consult
    clinic.doctor.post(f"/consultations/{cid}/complete", BODY, 200)
    clinic.doctor2.get(f"/patients/{p['id']}/consultations")
    raw = clinic.owner.call("GET", "/audit", 200).text
    for action in ("patient.registered", "queue.called", "consultation.completed", "clinical.viewed"):
        assert action in raw
    assert "Clear chest" not in raw and "Amoxicillin" not in raw
    clinic.desk.get("/audit", 403)
