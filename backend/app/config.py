import os
from functools import lru_cache


@lru_cache(maxsize=1)
def get_database_url() -> str | None:
    """Return the configured PostgreSQL connection string, if present."""
    value = os.getenv("DATABASE_URL", "").strip()
    return value or None


def get_cors_origins() -> list[str]:
    """Return allowed CORS origins for local Vite dev and configured deployments."""
    default_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    extra_origins = [
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "").split(",")
        if origin.strip()
    ]
    return list(dict.fromkeys(default_origins + extra_origins))


def get_jwt_secret() -> str | None:
    """Return the HS256 signing secret from JWT_SECRET, if configured."""
    value = os.getenv("JWT_SECRET", "").strip()
    return value or None


def get_jwt_expire_minutes() -> int:
    """Return access token lifetime in minutes, clamped between 5 and 10080."""
    raw = os.getenv("JWT_EXPIRE_MINUTES", "480").strip()
    try:
        minutes = int(raw)
    except ValueError:
        minutes = 480
    return max(5, min(minutes, 10080))


def is_docs_enabled() -> bool:
    """Return True only when interactive OpenAPI/Swagger endpoints are explicitly enabled."""
    return os.getenv("ENABLE_DOCS", "").strip().lower() in (
        "1",
        "true",
        "yes",
        "on",
    )
