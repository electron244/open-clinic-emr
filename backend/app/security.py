"""Passwords, sessions, role checks."""
import hashlib
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db, utcnow
from .errors import APIError, forbidden
from .models import AuthSession, User

_hasher = PasswordHasher()
_DUMMY_HASH = _hasher.hash("no such account")


def hash_secret(value: str) -> str:
    return _hasher.hash(value)


def verify_secret(value: str, hashed: str | None) -> bool:
    """Spends the same time for unknown accounts, so replies do not reveal who exists."""
    try:
        return _hasher.verify(hashed or _DUMMY_HASH, value) and hashed is not None
    except (VerificationError, InvalidHashError):
        return False


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def temporary_password() -> str:
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
    return "-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(3))


def open_session(db: Session, user: User) -> tuple[str, AuthSession]:
    token = secrets.token_urlsafe(32)
    row = AuthSession(user_id=user.id, token_hash=_digest(token),
                      expires_at=utcnow() + timedelta(hours=settings.session_hours))
    db.add(row)
    return token, row


def revoke_sessions(db: Session, user_id: str, keep: str | None = None) -> None:
    for s in db.scalars(select(AuthSession).where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))):
        if s.id != keep:
            s.revoked_at = utcnow()


def current_session(authorization: str = Header(default=""), db: Session = Depends(get_db)) -> AuthSession:
    scheme, _, token = authorization.partition(" ")
    row = None
    if scheme.lower() == "bearer" and token:
        row = db.scalar(select(AuthSession).where(AuthSession.token_hash == _digest(token)))
    if row is None or row.revoked_at or row.expires_at <= utcnow():
        raise APIError(401, "session_expired" if row else "not_authenticated", "Sign in to continue.")
    return row


def any_user(session: AuthSession = Depends(current_session), db: Session = Depends(get_db)) -> User:
    """The signed-in user, even if a password change is still pending."""
    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        raise APIError(401, "account_disabled", "This account is no longer active.")
    return user


def current_user(user: User = Depends(any_user)) -> User:
    if user.must_change_password:
        raise APIError(403, "password_change_required", "Choose a new password before continuing.")
    return user


def owner(user: User = Depends(current_user)) -> User:
    if user.role != "owner":
        raise forbidden("Only the clinic owner can do this.")
    return user


def clinician(user: User = Depends(current_user)) -> User:
    if not user.is_clinician:
        raise forbidden("Only clinicians can open clinical records.")
    return user
