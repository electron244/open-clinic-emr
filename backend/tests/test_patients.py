from .conftest import patient

CLINICAL = {"blood_group": "O+", "allergies": "Penicillin", "chronic_conditions": "Asthma", "medical_history": "None"}


def test_register_update_search(clinic):
    a = patient(clinic.desk)
    b = patient(clinic.desk, "Bina Test", "+91 90000-00002")
    assert (a["code"], b["code"]) == ("P-00001", "P-00002")
    assert b["phone"] == "+919000000002"
    assert [p["id"] for p in clinic.desk.get("/patients", q="bina")["items"]] == [b["id"]]
    assert [p["id"] for p in clinic.desk.get("/patients", q="90000 00001")["items"]] == [a["id"]]
    assert clinic.desk.get("/patients", q="%")["total"] == 0  # wildcards are not interpreted
    body = {"full_name": "Asha Renamed", "date_of_birth": "1990-04-02", "sex": "female", "phone": "9000000001"}
    clinic.desk.put(f"/patients/{a['id']}", body)
    assert clinic.desk.get(f"/patients/{a['id']}")["full_name"] == "Asha Renamed"


def test_pagination(clinic):
    for n in range(5):
        patient(clinic.desk, f"Person {n}", f"900000010{n}")
    page = clinic.desk.get("/patients", page=2, page_size=2)
    assert page["total"] == 5 and [p["full_name"] for p in page["items"]] == ["Person 2", "Person 3"]
    clinic.desk.get("/patients", 422, page=0)


def test_duplicate_warning_can_be_confirmed(clinic):
    first = patient(clinic.desk)
    dup = {"full_name": "ASHA TEST", "date_of_birth": "1990-04-02", "sex": "female", "phone": "9111111111"}
    err = clinic.desk.post("/patients", dup, 409)["error"]
    assert err["code"] == "possible_duplicate" and err["details"]["patients"][0]["id"] == first["id"]
    clinic.desk.post("/patients", {**dup, "confirm_duplicate": True})


def test_reception_never_receives_or_writes_clinical_details(clinic):
    p = patient(clinic.doctor, clinical=CLINICAL)
    assert p["clinical"]["allergies"] == "Penicillin"
    assert clinic.desk.get(f"/patients/{p['id']}")["clinical"] is None
    assert "Penicillin" not in clinic.desk.call("GET", "/patients").text
    clinic.desk.get(f"/patients/{p['id']}/consultations", 403)
    body = {"full_name": "Asha Test", "date_of_birth": "1990-04-02", "sex": "female", "phone": "9000000001"}
    clinic.desk.put(f"/patients/{p['id']}", {**body, "clinical": CLINICAL}, 403)
    clinic.desk.put(f"/patients/{p['id']}", {**body, "address": "New street"})
    assert clinic.doctor.get(f"/patients/{p['id']}")["clinical"]["allergies"] == "Penicillin"  # untouched


def test_non_practising_owner_has_no_clinical_access(clinic):
    p = patient(clinic.doctor, clinical=CLINICAL)
    assert clinic.owner.get(f"/patients/{p['id']}")["clinical"] is None
    clinic.owner.get(f"/patients/{p['id']}/consultations", 403)


def test_another_clinic_cannot_see_the_patient(clinic, make_clinic):
    p = patient(clinic.desk)
    other = make_clinic()
    for who in (other.owner, other.doctor, other.desk):
        who.get(f"/patients/{p['id']}", 404)
        assert who.get("/patients")["total"] == 0
    other.doctor.get(f"/patients/{p['id']}/consultations", 404)
    other.desk.post("/queue", {"patient_id": p["id"], "doctor_id": other.doctor.id}, 404)


def test_archive_and_restore(clinic):
    p = patient(clinic.desk)
    clinic.desk.post(f"/patients/{p['id']}/archive", {"reason": "Moved away"}, 403)
    clinic.doctor.post(f"/patients/{p['id']}/archive", {"reason": "Moved away"}, 200)
    assert clinic.desk.get("/patients")["total"] == 0
    assert clinic.desk.get("/patients", archived=True)["total"] == 1
    clinic.desk.post("/queue", {"patient_id": p["id"], "doctor_id": clinic.doctor.id}, 409)
    clinic.doctor.post(f"/patients/{p['id']}/restore", expect=200)
    assert clinic.desk.get("/patients")["total"] == 1


def test_invalid_input_is_explained_without_echoing_values(clinic):
    bad = {"full_name": "A", "date_of_birth": "2999-01-01", "sex": "x", "phone": "12-secret"}
    err = clinic.desk.post("/patients", bad, 422)["error"]
    assert {f["field"] for f in err["fields"]} == {"full_name", "date_of_birth", "sex", "phone"}
    assert "secret" not in str(err)
    clinic.desk.post("/patients", {"unexpected": 1}, 422)
