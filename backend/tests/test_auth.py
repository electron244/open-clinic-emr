from datetime import timedelta

from app.database import utcnow, write_session
from app.models import AuthSession, User
from app.routers.auth import setup_code_path
from app.security import hash_secret

from .conftest import PASSWORD, Api

SETUP = {"clinic_name": "First Clinic", "full_name": "Olive Owner", "email": "olive@t.example", "password": PASSWORD}


def test_setup_needs_the_code_and_works_once(server, anon):
    assert anon.get("/setup")["setup_required"] is True
    anon.post("/setup", {**SETUP, "setup_code": "WRONG"}, 403)
    code = setup_code_path().read_text()
    out = anon.post("/setup", {**SETUP, "setup_code": code})
    assert out["user"]["role"] == "owner"
    assert not setup_code_path().exists()
    assert anon.get("/setup")["setup_required"] is False
    anon.post("/setup", {**SETUP, "setup_code": code, "email": "b@t.example"}, 409)


def test_passwords_and_tokens_are_never_stored_in_plain_text(clinic):
    with write_session() as db:
        assert all(u.password_hash.startswith("$argon2id$") for u in db.query(User))
        token = clinic.desk.h["Authorization"].split()[1]
        assert all(s.token_hash != token for s in db.query(AuthSession))


def test_wrong_password_unknown_account_and_lockout(clinic, anon):
    with write_session() as db:
        email = db.get(User, clinic.desk.id).email
    a = anon.post("/auth/login", {"email": email, "password": "nope"}, 401)
    b = anon.post("/auth/login", {"email": "ghost@t.example", "password": "nope"}, 401)
    assert a == b  # replies do not reveal which accounts exist
    for _ in range(4):
        anon.post("/auth/login", {"email": email, "password": "nope"}, 401)
    anon.post("/auth/login", {"email": email, "password": PASSWORD}, 429)


def test_logout_and_expiry_end_the_session(clinic):
    clinic.desk.post("/auth/logout", expect=204)
    clinic.desk.get("/auth/me", 401)
    with write_session() as db:
        for s in db.query(AuthSession).filter_by(user_id=clinic.doctor.id):
            s.expires_at = utcnow() - timedelta(seconds=1)
        db.commit()
    assert clinic.doctor.get("/auth/me", 401)["error"]["code"] == "session_expired"


def test_every_endpoint_needs_a_session(anon):
    from main import app

    public = {"/api/setup", "/api/auth/login", "/api/demo/login/{role}"}
    checked = 0
    for path, methods in app.openapi()["paths"].items():
        if path.startswith("/api") and path not in public:
            for method in methods:
                url = path.removeprefix("/api").replace("{", "").replace("}", "")
                r = anon.call(method.upper(), url, json={} if method != "get" else None)
                assert r.status_code == 401, (method, path, r.status_code)
                checked += 1
    assert checked > 45


def test_staff_provisioning_and_forced_password_change(server, clinic, anon):
    new = {"email": "New.Desk@t.example", "full_name": "New Desk", "role": "receptionist"}
    clinic.desk.post("/staff", new, 403)
    clinic.doctor.post("/staff", new, 403)
    made = clinic.owner.post("/staff", new)
    clinic.owner.post("/staff", new, 409)
    temp = made["temporary_password"]
    api = Api(server, anon.post("/auth/login", {"email": "new.desk@t.example", "password": temp}, 200)["token"])
    assert api.get("/patients", 403)["error"]["code"] == "password_change_required"
    api.post("/auth/password", {"current_password": temp, "new_password": "short"}, 422)
    api.post("/auth/password", {"current_password": temp, "new_password": "A-better-one-77"}, 204)
    api.get("/patients")


def test_roles_cannot_be_raised(clinic):
    clinic.desk.patch(f"/staff/{clinic.desk.id}", {"role": "owner"}, 403)
    clinic.doctor.patch(f"/staff/{clinic.doctor.id}", {"role": "owner"}, 403)
    clinic.owner.patch(f"/staff/{clinic.owner.id}", {"role": "receptionist"}, 409)


def test_deactivated_staff_lose_access_at_once(clinic):
    clinic.owner.patch(f"/staff/{clinic.desk.id}", {"is_active": False})
    clinic.desk.get("/patients", 401)


def test_demo_login_does_not_exist_outside_demo_mode(clinic, anon):
    for role in ("owner", "doctor", "receptionist"):
        anon.post(f"/demo/login/{role}", expect=404)


def test_pin_only_unlocks_and_wrong_pins_end_the_session(clinic):
    clinic.desk.put("/auth/pin", {"password": "wrong", "pin": "2468"}, 422)
    clinic.desk.put("/auth/pin", {"password": PASSWORD, "pin": "2468"}, 204)
    clinic.desk.post("/auth/pin/verify", {"pin": "2468"}, 204)
    for _ in range(4):
        clinic.desk.post("/auth/pin/verify", {"pin": "0000"}, 422)
    clinic.desk.post("/auth/pin/verify", {"pin": "0000"}, 401)
    clinic.desk.get("/auth/me", 401)


def test_owner_who_practises_gets_clinical_access(clinic):
    assert clinic.owner.get("/doctors") and clinic.owner.id not in [d["id"] for d in clinic.owner.get("/doctors")]
    clinic.owner.patch(f"/staff/{clinic.owner.id}", {"practices": True})
    assert clinic.owner.id in [d["id"] for d in clinic.owner.get("/doctors")]
    assert hash_secret("x") != hash_secret("x")
