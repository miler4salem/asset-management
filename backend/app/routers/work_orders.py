from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import MAX_WORK_ORDERS, enforce_row_limit
from app.schemas import (
    WorkOrderCreate,
    WorkOrderListOut,
    WorkOrderOut,
    WorkOrderUpdate,
)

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


def _fetch_work_order_by_id(
    conn: psycopg.Connection,
    work_order_id: UUID,
) -> WorkOrderOut:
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


def _validate_inspection_for_asset(
    cur: psycopg.Cursor[Any],
    inspection_id: UUID,
    asset_id: UUID,
) -> None:
    cur.execute(
        "SELECT asset_id FROM public.inspections WHERE id = %s;",
        (inspection_id,),
    )
    insp_row = cur.fetchone()
    if insp_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Linked inspection not found",
        )
    if insp_row["asset_id"] != asset_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Linked inspection does not belong to the specified asset",
        )


@router.get("", response_model=WorkOrderListOut)
def list_work_orders(
    status_filter: str | None = Query(None, alias="status", description="open, in_progress, completed, cancelled"),
    priority: str | None = Query(None, description="low, medium, high, critical"),
    asset_id: UUID | None = Query(None, description="Filter by asset UUID"),
    overdue: bool | None = Query(None, description="Filter to overdue open/in_progress work orders"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    _current_user: CurrentUser = Depends(get_current_user),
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
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderOut:
    """Return a single work order by UUID."""
    return _fetch_work_order_by_id(conn, work_order_id)


@router.post("", response_model=WorkOrderOut, status_code=status.HTTP_201_CREATED)
def create_work_order(
    payload: WorkOrderCreate,
    _current_user: CurrentUser = Depends(require_permission("work_orders:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderOut:
    """Create a maintenance work order for an existing spatial asset."""
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "work_orders", MAX_WORK_ORDERS, "work orders")
            cur.execute(
                "SELECT 1 FROM gis.assets WHERE id = %s;",
                (payload.asset_id,),
            )
            if cur.fetchone() is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Asset not found",
                )

            if payload.inspection_id is not None:
                _validate_inspection_for_asset(
                    cur, payload.inspection_id, payload.asset_id
                )

            cur.execute(
                """
                INSERT INTO public.work_orders (
                    asset_id,
                    inspection_id,
                    title,
                    description,
                    priority,
                    status,
                    estimated_cost,
                    due_date,
                    completed_at
                )
                VALUES (
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    CASE WHEN %s = 'completed' THEN now() ELSE NULL END
                )
                RETURNING id;
                """,
                (
                    payload.asset_id,
                    payload.inspection_id,
                    payload.title,
                    payload.description,
                    payload.priority,
                    payload.status,
                    payload.estimated_cost,
                    payload.due_date,
                    payload.status,
                ),
            )
            inserted = cur.fetchone()
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    return _fetch_work_order_by_id(conn, inserted["id"])


@router.patch("/{work_order_id}", response_model=WorkOrderOut)
def update_work_order(
    work_order_id: UUID,
    payload: WorkOrderUpdate,
    _current_user: CurrentUser = Depends(require_permission("work_orders:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderOut:
    """Partially update a work order's status, priority, schedule, or notes."""
    existing = _fetch_work_order_by_id(conn, work_order_id)

    assignments: list[str] = []
    params: list[Any] = []

    if "inspection_id" in payload.model_fields_set:
        if payload.inspection_id is not None:
            with conn.cursor() as cur:
                _validate_inspection_for_asset(
                    cur, payload.inspection_id, existing.asset_id
                )
        assignments.append("inspection_id = %s")
        params.append(payload.inspection_id)

    if "title" in payload.model_fields_set and payload.title is not None:
        assignments.append("title = %s")
        params.append(payload.title)

    if "description" in payload.model_fields_set:
        assignments.append("description = %s")
        params.append(payload.description)

    if "priority" in payload.model_fields_set and payload.priority is not None:
        assignments.append("priority = %s")
        params.append(payload.priority)

    if "estimated_cost" in payload.model_fields_set:
        assignments.append("estimated_cost = %s")
        params.append(payload.estimated_cost)

    if "due_date" in payload.model_fields_set:
        assignments.append("due_date = %s")
        params.append(payload.due_date)

    status_changed = "status" in payload.model_fields_set and payload.status is not None
    if status_changed and payload.status is not None:
        assignments.append("status = %s")
        params.append(payload.status)

    if "completed_at" in payload.model_fields_set:
        assignments.append("completed_at = %s")
        params.append(payload.completed_at)
    elif status_changed and payload.status is not None:
        if payload.status == "completed" and existing.status != "completed":
            assignments.append("completed_at = now()")
        elif payload.status != "completed" and existing.status == "completed":
            assignments.append("completed_at = NULL")

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE public.work_orders SET {', '.join(assignments)} WHERE id = %s;",
                [*params, work_order_id],
            )
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    return _fetch_work_order_by_id(conn, work_order_id)


@router.delete("/{work_order_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_work_order(
    work_order_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("work_orders:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete a work order."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.work_orders WHERE id = %s RETURNING id;",
            (work_order_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Work order not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
