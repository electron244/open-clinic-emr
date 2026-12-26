"""First-run setup, sign-in, sessions, PIN lock and demo sign-in."""
import hmac
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import BACKEND_DIR, settings
from ..database import get_db, utcnow
from ..errors import APIError, conflict, invalid, not_found
from ..models import AuthSession, Clinic, User
from ..schemas import (ClinicOut, LoginIn, LoginOut, PasswordChangeIn, PinIn, PinSetIn, SessionOut, SetupIn, UserOut)
from ..security import (any_user, current_session, current_user, hash_secret, open_session, revoke_sessions,
                        verify_secret)
from ..services import audit

router = APIRouter(tags=["Authentication"])


def setup_code_path():
    base = settings.sqlite_path.parent if settings.sqlite_path else BACKEND_DIR / "data"
    return base / "setup-code.txt"


def ensure_setup_code(db: Session) -> str | None:
    """A one-time code only someone with access to the server can read."""
    path = setup_code_path()
    if db.scalar(select(func.count(Clinic.id))):
        path.unlink(missing_ok=True)
        return None
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_hex(4).upper(), encoding="utf-8")
    return path.read_text(encoding="utf-8").strip()


def _session_out(db: Session, user: User, session: AuthSession) -> dict:
    return {
        "user": UserOut.model_validate(user),
        "clinic": ClinicOut.model_validate(db.get(Clinic, user.clinic_id)),
        "expires_at": session.expires_at,
        "has_pin": user.pin_hash is not None,
        "demo_mode": settings.demo_mode,
    }


def _sign_in(db: Session, user: User) -> dict:
    token, session = open_session(db, user)
    db.flush()
    out = {"token": token, **_session_out(db, user, session)}
    db.commit()
    return out


@router.get("/setup")
def setup_status(db: Session = Depends(get_db)):
    """Whether the clinic still needs its first-run setup."""
    needed = not db.scalar(select(func.count(Clinic.id)))
    return {"setup_required": needed, "demo_mode": settings.demo_mode}


@router.post("/setup", response_model=LoginOut, status_code=201)
def setup(body: SetupIn, db: Session = Depends(get_db)):
    """Creates the clinic and its first owner. Works once, on an empty database."""
    code = ensure_setup_code(db)
    if code is None:
        raise conflict("This clinic is already set up. Sign in instead.", "already_set_up")
    if not hmac.compare_digest(body.setup_code.strip().upper().encode(), code.encode()):
        raise APIError(403, "bad_setup_code", "That setup code is not right. It is in the API window and in backend/data/setup-code.txt.")
    clinic = Clinic(name=body.clinic_name, phone=body.clinic_phone, address=body.clinic_address)
    db.add(clinic)
    db.flush()
    user = User(clinic_id=clinic.id, email=body.email.lower(), full_name=body.full_name, role="owner",
                practices=body.practices, password_hash=hash_secret(body.password))
    db.add(user)
    db.flush()
    audit(db, user, "clinic.created", "clinic", clinic.id)
    out = _sign_in(db, user)
    setup_code_path().unlink(missing_ok=True)
    return out


@router.post("/auth/login", response_model=LoginOut)
def login(body: LoginIn, db: Session = Depends(get_db)):
    """Sign in with email and password. Returns a session token."""
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if user and user.locked_until and user.locked_until > utcnow():
        raise APIError(429, "locked_out", f"Too many attempts. Try again in {settings.lockout_minutes} minutes.")
    if not verify_secret(body.password, user.password_hash if user else None):
        if user:
            user.failed_logins += 1
            if user.failed_logins >= settings.max_failed_logins:
                user.failed_logins = 0
                user.locked_until = utcnow() + timedelta(minutes=settings.lockout_minutes)
                audit(db, user, "auth.locked_out", "user", user.id)
            db.commit()
        raise APIError(401, "bad_credentials", "The email or password is not right.")
    if not user.is_active:
        raise APIError(403, "account_disabled", "This account is no longer active. Ask the clinic owner.")
    user.failed_logins, user.locked_until = 0, None
    audit(db, user, "auth.signed_in", "user", user.id)
    return _sign_in(db, user)


@router.get("/auth/me", response_model=SessionOut)
def me(user: User = Depends(any_user), session: AuthSession = Depends(current_session), db: Session = Depends(get_db)):
    """The signed-in person, their clinic and when the session ends."""
    return _session_out(db, user, session)


@router.post("/auth/logout", status_code=204)
def logout(session: AuthSession = Depends(current_session), db: Session = Depends(get_db)):
    """End this session."""
    session.revoked_at = utcnow()
    db.commit()


@router.post("/auth/password", status_code=204)
def change_password(body: PasswordChangeIn, user: User = Depends(any_user),
                    session: AuthSession = Depends(current_session), db: Session = Depends(get_db)):
    """Change your own password and sign out your other devices."""
    if not verify_secret(body.current_password, user.password_hash):
        raise invalid("The current password is not right.", "bad_credentials")
    if body.new_password == body.current_password:
        raise invalid("Choose a password you have not just used.")
    user.password_hash = hash_secret(body.new_password)
    user.must_change_password = False
    revoke_sessions(db, user.id, keep=session.id)
    audit(db, user, "auth.password_changed", "user", user.id)
    db.commit()


@router.put("/auth/pin", status_code=204)
def set_pin(body: PinSetIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """The PIN only unlocks a screen that is already signed in. It cannot sign anyone in."""
    if not verify_secret(body.password, user.password_hash):
        raise invalid("The password is not right.", "bad_credentials")
    user.pin_hash = hash_secret(body.pin) if body.pin else None
    db.commit()


@router.post("/auth/pin/verify", status_code=204)
def verify_pin(body: PinIn, user: User = Depends(current_user), session: AuthSession = Depends(current_session),
               db: Session = Depends(get_db)):
    """Unlock the screen. Five wrong PINs end the session."""
    if verify_secret(body.pin, user.pin_hash):
        session.pin_failures = 0
        db.commit()
        return
    session.pin_failures += 1
    signed_out = session.pin_failures >= settings.max_failed_logins
    if signed_out:
        session.revoked_at = utcnow()
    db.commit()
    if signed_out:
        raise APIError(401, "session_expired", "Too many wrong PINs. Sign in with your password.")
    raise invalid("That PIN is not right.", "bad_pin")


@router.post("/demo/login/{role}", response_model=LoginOut)
def demo_login(role: str, db: Session = Depends(get_db)):
    """Behind the demo role switcher. Does not exist unless DEMO_MODE is on."""
    if not settings.demo_mode:
        raise not_found("Page")
    user = db.scalar(select(User).where(User.email == f"{role}@demo.example"))
    if user is None:
        raise not_found("Demo account")
    return _sign_in(db, user)
