from collections.abc import Iterator
import threading

import psycopg
from fastapi import HTTPException, status
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool, PoolTimeout

from app.config import get_database_url

_pool_lock = threading.Lock()
_pool: ConnectionPool | None = None


def init_db_pool() -> ConnectionPool | None:
    """Initialize the shared psycopg connection pool (`min_size=0` for Neon scale-to-zero)."""
    global _pool
    database_url = get_database_url()
    if not database_url:
        return None

    with _pool_lock:
        if _pool is None:
            pool = ConnectionPool(
                conninfo=database_url,
                min_size=0,
                max_size=4,
                max_idle=45.0,
                max_lifetime=300.0,
                timeout=15.0,
                open=False,
                kwargs={
                    "row_factory": dict_row,
                    "connect_timeout": 10,
                },
            )
            pool.open(wait=False)
            _pool = pool
        return _pool


def close_db_pool() -> None:
    """Close the shared psycopg connection pool on FastAPI shutdown."""
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.close(timeout=5.0)
            _pool = None


def get_db_pool() -> ConnectionPool:
    """Return the active connection pool, initializing lazily if needed."""
    pool = _pool or init_db_pool()
    if pool is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="DATABASE_URL is not configured",
        )
    return pool


def get_db() -> Iterator[psycopg.Connection]:
    """Yield a pooled PostgreSQL connection backed by Neon's server-side pooler."""
    pool = get_db_pool()
    try:
        with pool.connection() as conn:
            yield conn
    except HTTPException:
        raise
    except (psycopg.Error, PoolTimeout) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Database connection failed: {type(exc).__name__}",
        ) from exc
