"""Bring the database up to date. Never drops data; backs up a SQLite file first."""
import logging
import sqlite3
from datetime import datetime

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory

from .config import BACKEND_DIR, settings
from .database import engine

log = logging.getLogger("clinic")


def _config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return cfg


def pending() -> tuple[str | None, str | None]:
    with engine.connect() as conn:
        current = MigrationContext.configure(conn).get_current_revision()
    return current, ScriptDirectory.from_config(_config()).get_current_head()


def migrate() -> None:
    current, head = pending()
    if current == head:
        return
    path = settings.sqlite_path
    if current and path and path.exists():
        backup = path.with_name(f"{path.stem}-backup-{datetime.now():%Y%m%d-%H%M%S}.db")
        source, target = sqlite3.connect(path), sqlite3.connect(backup)
        with target:
            source.backup(target)
        source.close()
        target.close()
        log.warning("Backed up the database to %s before migrating.", backup.name)
    command.upgrade(_config(), "head")
