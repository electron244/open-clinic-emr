"""Restart and migration behaviour, checked against real server processes."""
import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent


def _port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    def __init__(self, db, **env):
        self.port = _port()
        self.p = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "main:app", "--port", str(self.port), "--log-level", "warning"], cwd=BACKEND,
            env={**os.environ, "DATABASE_URL": f"sqlite:///{db.as_posix()}", **env})

    def __enter__(self):
        for _ in range(100):
            try:
                self.call("GET", "/health")
                return self
            except (urllib.error.URLError, ConnectionError):
                time.sleep(0.15)
        raise AssertionError("server did not start")

    def __exit__(self, *_):
        self.p.terminate()
        self.p.wait(10)

    def call(self, method, path, body=None, token=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", method=method,
                                     data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read() or b"null")


def test_records_and_sessions_survive_a_restart(tmp_path):
    db = tmp_path / "clinic.db"
    with Server(db) as s:
        code = (tmp_path / "setup-code.txt").read_text()
        token = s.call("POST", "/api/setup", {"setup_code": code, "clinic_name": "Restart Clinic", "full_name": "Olive Owner",
                                              "email": "o@t.example", "password": "Correct-horse-9"})["token"]
        p = s.call("POST", "/api/patients", {"full_name": "Stays Put", "date_of_birth": "1980-01-01", "sex": "male",
                                             "phone": "9000000001"}, token)
    with Server(db) as s:
        assert s.call("GET", f"/api/patients/{p['id']}", token=token)["full_name"] == "Stays Put"
        assert s.call("GET", "/api/setup")["setup_required"] is False


def test_demo_mode_refuses_a_real_database(tmp_path):
    r = subprocess.run([sys.executable, "-c", "import app.config"], cwd=BACKEND, capture_output=True, text=True,
                       env={**os.environ, "DEMO_MODE": "true", "DATABASE_URL": f"sqlite:///{(tmp_path / 'clinic.db').as_posix()}"})
    assert r.returncode != 0 and "DEMO_MODE" in r.stderr


def test_models_match_the_migrations():
    from alembic.autogenerate import compare_metadata
    from alembic.runtime.migration import MigrationContext

    from app.database import Base, engine

    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    assert diff == []


def test_cors_only_allows_listed_origins(server):
    ok = server.get("/health", headers={"Origin": "http://localhost:8081"})
    bad = server.get("/health", headers={"Origin": "https://evil.example"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:8081"
    assert "access-control-allow-origin" not in bad.headers
