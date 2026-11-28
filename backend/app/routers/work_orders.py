from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import get_db
from app.schemas import WorkOrderListOut, WorkOrderOut

router = APIRouter(prefix="/api/work-orders", tags=["Work Orders"])

_ALLOWED_WO_STATUSES = ("open", "in_progress", "completed", "cancelled")
_ALLOWED_WO_PRIORITIES = ("low", "medium", "high", "critical")

_WORK_ORDER_SELECT = """
    SELECT
        w.id,
        w.asset_id,
        a.asset_tag,
        a.name AS asset_name,
        at.code AS asset_type_code,
        at.label AS asset_type_label,
        w.inspection_id,
        w.title,
        w.description,
        w.priority,
        w.status,
        w.estimated_cost::float AS estimated_cost,
        w.due_date,
        (w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress')) AS is_overdue,
        w.completed_at,
        w.created_at,
        w.updated_at
    FROM public.work_orders AS w
    JOIN gis.assets AS a
        ON a.id = w.asset_id
    JOIN gis.asset_types AS at
        ON at.id = a.asset_type_id
"""


@router.get("", response_model=WorkOrderListOut)
def list_work_orders(
    status_filter: str | None = Query(None, alias="status", description="open, in_progress, completed, cancelled"),
    priority: str | None = Query(None, description="low, medium, high, critical"),
    asset_id: UUID | None = Query(None, description="Filter by asset UUID"),
    overdue: bool | None = Query(None, description="Filter to overdue open/in_progress work orders"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderListOut:
    """Return a paginated, filterable list of work orders."""
    clauses: list[str] = []
    params: list[Any] = []

    if status_filter and status_filter.strip():
        normalized_status = status_filter.strip()
        if normalized_status not in _ALLOWED_WO_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"status must be one of: {', '.join(_ALLOWED_WO_STATUSES)}",
            )
        clauses.append("w.status = %s")
        params.append(normalized_status)

    if priority and priority.strip():
        normalized_priority = priority.strip()
        if normalized_priority not in _ALLOWED_WO_PRIORITIES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"priority must be one of: {', '.join(_ALLOWED_WO_PRIORITIES)}",
            )
        clauses.append("w.priority = %s")
        params.append(normalized_priority)

    if asset_id is not None:
        clauses.append("w.asset_id = %s")
        params.append(asset_id)

    if overdue is True:
        clauses.append(
            "w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress')"
        )
    elif overdue is False:
        clauses.append(
            "NOT (w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress'))"
        )

    where_sql = " AND ".join(clauses) if clauses else "TRUE"

    count_query = f"""
        SELECT COUNT(*)::int AS total
        FROM public.work_orders AS w
        WHERE {where_sql};
    """
    list_query = (
        _WORK_ORDER_SELECT
        + f"""
        WHERE {where_sql}
        ORDER BY
            CASE w.status
                WHEN 'open' THEN 1
                WHEN 'in_progress' THEN 2
                WHEN 'completed' THEN 3
                ELSE 4
            END,
            CASE w.priority
                WHEN 'critical' THEN 1
                WHEN 'high' THEN 2
                WHEN 'medium' THEN 3
                ELSE 4
            END,
            w.due_date ASC NULLS LAST,
            w.created_at DESC
        LIMIT %s OFFSET %s;
        """
    )

    with conn.cursor() as cur:
        cur.execute(count_query, params)
        total_row = cur.fetchone()
        total = int(total_row["total"]) if total_row else 0

        cur.execute(list_query, [*params, limit, offset])
        rows = cur.fetchall()

    return WorkOrderListOut(
        items=[WorkOrderOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{work_order_id}", response_model=WorkOrderOut)
def get_work_order(
    work_order_id: UUID,
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderOut:
    """Return a single work order by UUID."""
    query = _WORK_ORDER_SELECT + " WHERE w.id = %s;"
    with conn.cursor() as cur:
        cur.execute(query, (work_order_id,))
        row = cur.fetchone()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Work order not found",
        )
    return WorkOrderOut.model_validate(row)
