import os
import tempfile
from pathlib import Path

# Point at a throwaway database before the app is imported, so tests can never touch clinic data.
_tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp.name, 'test.db').as_posix()}"
os.environ["DEMO_MODE"] = "false"

import itertools  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, write_session  # noqa: E402
from app.models import Clinic, User  # noqa: E402
from app.security import hash_secret  # noqa: E402
from main import app  # noqa: E402

PASSWORD = "Correct-horse-9"
_n = itertools.count(1)


@pytest.fixture(scope="session")
def server():
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture(autouse=True)
def clean(server):
    with write_session() as db:
        for t in reversed(Base.metadata.sorted_tables):
            db.execute(t.delete())
        db.commit()


class Api:
    def __init__(self, client, token=None):
        self.c, self.h = client, {"Authorization": f"Bearer {token}"} if token else {}

    def call(self, method, path, expect=None, **kw):
        r = self.c.request(method, f"/api{path}", headers=self.h, **kw)
        if expect is not None:
            assert r.status_code == expect, f"{method} {path}: {r.status_code} {r.text}"
        return r

    def get(self, path, expect=200, **params):
        return self.call("GET", path, expect, params=params).json()

    def post(self, path, body=None, expect=201, **params):
        r = self.call("POST", path, expect, json=body, params=params)
        return r.json() if r.content else None

    def put(self, path, body, expect=200):
        r = self.call("PUT", path, expect, json=body)
        return r.json() if r.content else None

    def patch(self, path, body, expect=200):
        return self.call("PATCH", path, expect, json=body).json()


@pytest.fixture
def anon(server):
    return Api(server)


@pytest.fixture
def make_clinic(server):
    """Builds a clinic with an owner, two doctors and a receptionist, all signed in."""

    def build():
        k = next(_n)
        with write_session() as db:
            clinic = Clinic(name=f"Clinic {k}")
            db.add(clinic)
            db.flush()
            for who, role in [("owner", "owner"), ("doctor", "doctor"), ("doctor2", "doctor"), ("desk", "receptionist")]:
                db.add(User(clinic_id=clinic.id, email=f"{who}{k}@t.example", full_name=f"{who} {k}", role=role,
                            password_hash=hash_secret(PASSWORD)))
            db.commit()
        people = {}
        for who in ("owner", "doctor", "doctor2", "desk"):
            out = Api(server).post("/auth/login", {"email": f"{who}{k}@t.example", "password": PASSWORD}, 200)
            people[who] = Api(server, out["token"])
            people[who].id = out["user"]["id"]
        return type("ClinicFixture", (), people)

    return build


@pytest.fixture
def clinic(make_clinic):
    return make_clinic()


def patient(api, name="Asha Test", phone="9000000001", **kw):
    return api.post("/patients", {"full_name": name, "date_of_birth": "1990-04-02", "sex": "female", "phone": phone, **kw})
