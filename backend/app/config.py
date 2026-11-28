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
