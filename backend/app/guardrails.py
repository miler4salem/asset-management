import json
from typing import Any

import psycopg
from fastapi import HTTPException, status

MAX_ASSET_TYPES = 50
MAX_ASSETS = 500
MAX_INSPECTIONS = 2000
MAX_WORK_ORDERS = 1000
MAX_USERS = 50
MAX_ROLES = 30
MAX_RESULT_CODES = 50
MAX_SCHEDULES = 50
MAX_PERMIT_TYPES = 30
MAX_PERMIT_SUBTYPES = 50
MAX_TASK_TEMPLATES = 150
MAX_FEE_SCHEDULES = 150
MAX_PEOPLE = 300
MAX_LICENSES = 300
MAX_PERSON_LICENSES = 500
MAX_PERMITS = 500
MAX_PERMIT_TASKS = 2000
MAX_PERMIT_FEES = 2000
MAX_PERMIT_PAYMENTS = 2000

MAX_FIELD_SCHEMA_ITEMS = 25
MAX_ATTRIBUTES_KEYS = 40
MAX_FIELD_SCHEMA_BYTES = 8192
MAX_ATTRIBUTES_BYTES = 8192

_ALLOWED_COUNT_QUERIES: dict[str, str] = {
    "asset_types": "SELECT COUNT(*)::int AS cnt FROM gis.asset_types;",
    "assets": "SELECT COUNT(*)::int AS cnt FROM gis.assets;",
    "inspections": "SELECT COUNT(*)::int AS cnt FROM public.inspections;",
    "work_orders": "SELECT COUNT(*)::int AS cnt FROM public.work_orders;",
    "users": "SELECT COUNT(*)::int AS cnt FROM public.users;",
    "roles": "SELECT COUNT(*)::int AS cnt FROM public.roles;",
    "result_codes": "SELECT COUNT(*)::int AS cnt FROM public.inspection_result_codes;",
    "schedules": "SELECT COUNT(*)::int AS cnt FROM public.maintenance_schedules;",
    "permit_types": "SELECT COUNT(*)::int AS cnt FROM permitting.permit_types;",
    "permit_subtypes": "SELECT COUNT(*)::int AS cnt FROM permitting.permit_subtypes;",
    "workflow_task_templates": "SELECT COUNT(*)::int AS cnt FROM permitting.workflow_task_templates;",
    "fee_schedules": "SELECT COUNT(*)::int AS cnt FROM permitting.fee_schedules;",
    "people": "SELECT COUNT(*)::int AS cnt FROM permitting.people;",
    "licenses": "SELECT COUNT(*)::int AS cnt FROM permitting.licenses;",
    "person_licenses": "SELECT COUNT(*)::int AS cnt FROM permitting.person_licenses;",
    "permits": "SELECT COUNT(*)::int AS cnt FROM permitting.permits;",
    "permit_tasks": "SELECT COUNT(*)::int AS cnt FROM permitting.permit_tasks;",
    "permit_fees": "SELECT COUNT(*)::int AS cnt FROM permitting.permit_fees;",
    "permit_payments": "SELECT COUNT(*)::int AS cnt FROM permitting.permit_payments;",
}


def enforce_row_limit(
    cur: psycopg.Cursor[Any],
    resource_key: str,
    max_rows: int,
    resource_label: str,
) -> None:
    """Abort inserts with 409 Conflict once a table reaches its free-tier ceiling."""
    query = _ALLOWED_COUNT_QUERIES.get(resource_key)
    if query is None:
        raise ValueError(f"Unsupported resource key for row limit: {resource_key}")

    cur.execute(query)
    row = cur.fetchone()
    count = int(row["cnt"]) if row else 0
    if count >= max_rows:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Storage limit reached: maximum {max_rows} {resource_label} allowed.",
        )


def validate_json_byte_size(
    value: Any,
    max_bytes: int,
    field_name: str,
) -> None:
    """Validate serialized UTF-8 JSON size against a strict byte cap."""
    encoded = json.dumps(
        value,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    ).encode("utf-8")
    if len(encoded) > max_bytes:
        raise ValueError(
            f"{field_name} exceeds maximum serialized size of {max_bytes} bytes"
        )
