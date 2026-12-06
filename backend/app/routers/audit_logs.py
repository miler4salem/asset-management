from typing import Any

import psycopg
from fastapi import APIRouter, Depends, Query

from app.auth import CurrentUser, require_permission
from app.db import get_db
from app.permitting_schemas import (
    AuditActionLiteral,
    AuditLogListOut,
    AuditLogOut,
)

router = APIRouter(prefix="/api/audit-logs", tags=["Audit Logs"])


@router.get("", response_model=AuditLogListOut)
def list_audit_logs(
    schema_name: str | None = Query(None, max_length=64),
    table_name: str | None = Query(None, max_length=64),
    record_id: str | None = Query(None, max_length=128),
    action: AuditActionLiteral | None = Query(None),
    current_domain_only: bool = Query(
        False, description="Scope audit log entries to the active department domain"
    ),
    search: str | None = Query(None, max_length=120),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: CurrentUser = Depends(require_permission("audit:view")),
    conn: psycopg.Connection = Depends(get_db),
) -> AuditLogListOut:
    """List unified cross-module audit trail entries with optional filters."""
    conditions: list[str] = []
    params: list[Any] = []

    if current_domain_only and current_user.active_domain_id is not None:
        conditions.append("a.domain_id = %s")
        params.append(current_user.active_domain_id)

    if schema_name and schema_name.strip():
        conditions.append("a.schema_name = %s")
        params.append(schema_name.strip().lower())

    if table_name and table_name.strip():
        conditions.append("a.table_name = %s")
        params.append(table_name.strip().lower())

    if record_id and record_id.strip():
        conditions.append("a.record_id = %s")
        params.append(record_id.strip())

    if action:
        conditions.append("a.action = %s")
        params.append(action)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        conditions.append(
            """
            (
                a.schema_name ILIKE %s
                OR a.table_name ILIKE %s
                OR COALESCE(a.record_id, '') ILIKE %s
                OR COALESCE(u.full_name, '') ILIKE %s
                OR COALESCE(u.email, '') ILIKE %s
            )
            """
        )
        params.extend([pattern, pattern, pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT COUNT(*)::int AS total
            FROM public.audit_log AS a
            LEFT JOIN public.users AS u
                ON u.id = a.changed_by
            {where_sql};
            """,
            params,
        )
        total = int(cur.fetchone()["total"])

        cur.execute(
            f"""
            SELECT
                a.id,
                a.schema_name,
                a.table_name,
                a.record_id,
                a.action,
                a.changed_by,
                u.full_name AS changed_by_name,
                u.email AS changed_by_email,
                a.domain_id,
                a.changed_at,
                a.old_data,
                a.new_data
            FROM public.audit_log AS a
            LEFT JOIN public.users AS u
                ON u.id = a.changed_by
            {where_sql}
            ORDER BY a.changed_at DESC, a.id DESC
            LIMIT %s OFFSET %s;
            """,
            [*params, limit, offset],
        )
        rows = cur.fetchall()

    return AuditLogListOut(
        items=[AuditLogOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )
