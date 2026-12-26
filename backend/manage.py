"""Maintenance commands.

python manage.py migrate                 create or update the database
python manage.py create-clinic           create a clinic and its owner from the terminal
python manage.py reset-password EMAIL    give a locked-out person a temporary password
python manage.py seed-demo               fill an empty *demo* database with fictional records
"""
import argparse
import getpass
import sys

from sqlalchemy import select

from app.database import write_session
from app.migrate import migrate
from app.models import Clinic, User
from app.schemas import SetupIn
from app.security import hash_secret, revoke_sessions, temporary_password


def create_clinic() -> None:
    body = SetupIn(
        setup_code="", clinic_name=input("Clinic name: "), full_name=input("Owner's full name: "),
        email=input("Owner's email: "), password=getpass.getpass("Password (10+ characters): "),
        practices=input("Does the owner also see patients? [Y/n] ").strip().lower() != "n",
    )
    with write_session() as db:
        clinic = Clinic(name=body.clinic_name)
        db.add(clinic)
        db.flush()
        db.add(User(clinic_id=clinic.id, email=body.email.lower(), full_name=body.full_name, role="owner",
                    practices=body.practices, password_hash=hash_secret(body.password)))
        db.commit()
    print("Created. Sign in with that email and password.")


def reset_password(email: str) -> None:
    with write_session() as db:
        user = db.scalar(select(User).where(User.email == email.lower()))
        if user is None:
            sys.exit("No account uses that email.")
        temp = temporary_password()
        user.password_hash, user.must_change_password = hash_secret(temp), True
        user.failed_logins, user.locked_until, user.pin_hash = 0, None, None
        revoke_sessions(db, user.id)
        db.commit()
    print(f"Temporary password: {temp}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["migrate", "create-clinic", "reset-password", "seed-demo"])
    parser.add_argument("email", nargs="?")
    args = parser.parse_args()
    migrate()
    if args.command == "create-clinic":
        create_clinic()
    elif args.command == "reset-password":
        reset_password(args.email or sys.exit("Give the email address."))
    elif args.command == "seed-demo":
        from app.seed_demo import seed

        seed()
    else:
        print("Database is up to date.")
