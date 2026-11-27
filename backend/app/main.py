import os

import psycopg
from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

app = FastAPI(title="GIS Asset Management API", version="0.1.0")

default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
extra_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=default_origins + extra_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def read_root() -> dict[str, str]:
    """Return basic service metadata."""
    return {
        "service": "gis-asset-management-api",
        "status": "running",
    }


@app.get("/health")
def health_check() -> dict[str, object]:
    """Lightweight health check for Render and frontend wake-up pings."""
    return {
        "status": "ok",
        "database_configured": bool(os.getenv("DATABASE_URL")),
    }


@app.get("/health/db")
def database_health_check() -> JSONResponse:
    """Verify PostgreSQL connectivity and check whether PostGIS is enabled."""
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"status": "error", "detail": "DATABASE_URL is not set"},
        )

    try:
        with psycopg.connect(database_url, connect_timeout=5) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1;")
                cur.fetchone()

                postgis_version: str | None = None
                try:
                    cur.execute("SELECT gis.PostGIS_Version();")
                    row = cur.fetchone()
                    if row:
                        postgis_version = str(row[0])
                except psycopg.Error:
                    conn.rollback()
                    try:
                        cur.execute("SELECT PostGIS_Version();")
                        row = cur.fetchone()
                        if row:
                            postgis_version = str(row[0])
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
    except psycopg.Error as exc:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "error",
                "detail": f"Database connection failed: {type(exc).__name__}",
            },
        )
