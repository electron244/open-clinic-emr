"""Settings read from environment variables or backend/.env."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str = "sqlite:///./data/clinic.db"
    cors_origins: str = "http://localhost:8081,http://127.0.0.1:8081,http://localhost:19006"
    session_hours: int = 12
    auto_migrate: bool = True
    demo_mode: bool = False
    max_failed_logins: int = 5
    lockout_minutes: int = 15

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def resolved_database_url(self) -> str:
        """Anchor relative SQLite paths to backend/, whatever the working directory."""
        prefix = "sqlite:///./"
        if self.database_url.startswith(prefix):
            return f"sqlite:///{(BACKEND_DIR / self.database_url[len(prefix):]).as_posix()}"
        return self.database_url

    @property
    def sqlite_path(self) -> Path | None:
        url = self.resolved_database_url
        if url.startswith("sqlite:///") and ":memory:" not in url:
            return Path(url[len("sqlite:///"):])
        return None


settings = Settings()

if settings.demo_mode and "demo" not in settings.resolved_database_url.rsplit("/", 1)[-1]:
    raise RuntimeError(
        "DEMO_MODE is on but DATABASE_URL does not point at a demo database. "
        "Use a database whose name contains 'demo', or turn DEMO_MODE off."
    )
