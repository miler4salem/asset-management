from collections.abc import Iterator

import psycopg
from fastapi import HTTPException, status
from psycopg.rows import dict_row

from app.config import get_database_url


def get_db() -> Iterator[psycopg.Connection]:
    """Yield a per-request PostgreSQL connection backed by Neon's server-side pooler."""
    database_url = get_database_url()
    if not database_url:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="DATABASE_URL is not configured",
        )

    try:
        conn = psycopg.connect(
            database_url,
            row_factory=dict_row,
            connect_timeout=10,
        )
    except psycopg.Error as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Database connection failed: {type(exc).__name__}",
        ) from exc

    with conn:
        yield conn
