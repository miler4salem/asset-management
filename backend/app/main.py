from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import psycopg
from fastapi import Depends, FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg_pool import PoolTimeout

from app.auth import CurrentUser, require_admin_role
from app.config import get_cors_origins, get_database_url, is_docs_enabled
from app.db import close_db_pool, get_db_pool, init_db_pool
from app.routers import (
    asset_types,
    assets,
    audit_logs,
    auth,
    dashboard,
    domains,
    inspections,
    metrics,
    permits,
    permitting_config,
    permitting_parties,
    result_codes,
    roles,
    saved_searches,
    schedules,
    users,
    work_orders,
)

docs_enabled = is_docs_enabled()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db_pool()
    try:
        yield
    finally:
        close_db_pool()


app = FastAPI(
    title="GIS Asset Management API",
    version="0.6.0",
    description="FastAPI + PostGIS REST API for municipal GIS asset management, operations, and permitting.",
    lifespan=lifespan,
    docs_url="/docs" if docs_enabled else None,
    redoc_url="/redoc" if docs_enabled else None,
    openapi_url="/openapi.json" if docs_enabled else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(domains.router)
app.include_router(saved_searches.router)
app.include_router(dashboard.router)
app.include_router(asset_types.router)
app.include_router(assets.router)
app.include_router(inspections.router)
app.include_router(work_orders.router)
app.include_router(result_codes.router)
app.include_router(schedules.router)
app.include_router(roles.router)
app.include_router(users.router)
app.include_router(metrics.router)
app.include_router(audit_logs.router)
app.include_router(permitting_config.router)
app.include_router(permitting_parties.router)
app.include_router(permits.router)


@app.get("/api/admin/openapi.json", include_in_schema=False)
def get_admin_openapi_schema(
    _current_user: CurrentUser = Depends(require_admin_role),
) -> JSONResponse:
    """Return the OpenAPI schema exclusively to authenticated System Administrators."""
    return JSONResponse(content=app.openapi())


@app.get("/", tags=["System"])
def read_root() -> dict[str, str]:
    """Return basic service metadata."""
    return {
        "service": "gis-asset-management-api",
        "status": "running",
    }


@app.get("/health", tags=["System"])
def health_check() -> dict[str, object]:
    """Lightweight health check for Render and frontend wake-up pings."""
    return {
        "status": "ok",
        "database_configured": bool(get_database_url()),
    }


@app.get("/health/db", tags=["System"])
def database_health_check() -> JSONResponse:
    """Verify PostgreSQL connectivity and check whether PostGIS is enabled."""
    database_url = get_database_url()
    if not database_url:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "error", "detail": "DATABASE_URL is not set"},
        )

    try:
        pool = get_db_pool()
        with pool.connection() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1;")
                cur.fetchone()

                postgis_version: str | None = None
                for query in (
                    "SELECT extensions.PostGIS_Version() AS v;",
                    "SELECT gis.PostGIS_Version() AS v;",
                    "SELECT PostGIS_Version() AS v;",
                ):
                    try:
                        cur.execute(query)
                        row = cur.fetchone()
                        if row:
                            postgis_version = str(row["v"])
                            break
                    except psycopg.Error:
                        conn.rollback()

        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={
                "status": "ok",
                "database": "connected",
                "postgis_version": postgis_version,
            },
        )
    except (psycopg.Error, PoolTimeout) as exc:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "error",
                "detail": f"Database connection failed: {type(exc).__name__}",
            },
        )
