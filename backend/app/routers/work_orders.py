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
    WorkOrderPriorityLiteral,
    WorkOrderStatusLiteral,
    WorkOrderUpdate,
)
from app.services.saved_search_filters import (
    build_entity_filter_clauses,
    load_saved_search_filter,
)

router = APIRouter(prefix="/api/work-orders", tags=["Work Orders"])

_WORK_ORDER_SELECT = """
    SELECT
        w.id,
        w.asset_id,
        a.asset_tag,
        a.name AS asset_name,
        at.code AS asset_type_code,
        at.label AS asset_type_label,
        w.inspection_id,
        w.schedule_id,
        ms.name AS schedule_name,
        w.assigned_user_id,
        au.full_name AS assigned_user_name,
        w.title,
        w.description,
        w.priority,
        w.status,
        w.estimated_cost::float AS estimated_cost,
        w.due_date,
        (w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress')) AS is_overdue,
        w.completed_at,
        w.site_address,
        w.longitude,
        w.latitude,
        w.created_at,
        w.updated_at
    FROM public.work_orders AS w
    LEFT JOIN gis.assets AS a
        ON a.id = w.asset_id
    LEFT JOIN gis.asset_types AS at
        ON at.id = a.asset_type_id
    LEFT JOIN public.maintenance_schedules AS ms
        ON ms.id = w.schedule_id
    LEFT JOIN public.users AS au
        ON au.id = w.assigned_user_id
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
    asset_id: UUID | None,
) -> None:
    if asset_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot link an inspection to a non-asset work order",
        )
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


def _validate_user_exists(cur: psycopg.Cursor[Any], user_id: UUID) -> None:
    cur.execute("SELECT 1 FROM public.users WHERE id = %s;", (user_id,))
    if cur.fetchone() is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Assigned user not found",
        )


@router.get("", response_model=WorkOrderListOut)
def list_work_orders(
    saved_search_id: UUID | None = Query(None, description="Apply a saved search filter"),
    status_filter: WorkOrderStatusLiteral | None = Query(
        None, alias="status", description="open, in_progress, completed, cancelled"
    ),
    statuses: str | None = Query(None, description="Comma-separated work order statuses"),
    priority: WorkOrderPriorityLiteral | None = Query(
        None, description="low, medium, high, critical"
    ),
    priorities: str | None = Query(None, description="Comma-separated priorities"),
    asset_id: UUID | None = Query(None, description="Filter by asset UUID"),
    has_asset: bool | None = Query(None, description="Filter asset-linked vs non-asset work orders"),
    assigned_to: str | None = Query(None, description="'me', 'unassigned', or user UUID"),
    overdue: bool | None = Query(None, description="Filter to overdue open/in_progress work orders"),
    search: str | None = Query(
        None, description="Search by title, description, address, asset tag, or asset name"
    ),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderListOut:
    """Return a paginated, filterable list of asset-linked and general work orders."""
    clauses: list[str] = []
    params: list[Any] = []

    with conn.cursor() as cur:
        if saved_search_id is not None:
            cfg = load_saved_search_filter(cur, saved_search_id, "work_orders")
            ss_clauses, ss_params = build_entity_filter_clauses(
                "work_orders", cfg, current_user.id
            )
            clauses.extend(ss_clauses)
            params.extend(ss_params)

    if status_filter is not None:
        clauses.append("w.status = %s")
        params.append(status_filter)
    elif statuses and statuses.strip():
        allowed = {"open", "in_progress", "completed", "cancelled"}
        parsed = [s.strip() for s in statuses.split(",") if s.strip() in allowed]
        if parsed:
            clauses.append("w.status = ANY(%s)")
            params.append(parsed)

    if priority is not None:
        clauses.append("w.priority = %s")
        params.append(priority)
    elif priorities and priorities.strip():
        allowed_p = {"low", "medium", "high", "critical"}
        parsed_p = [p.strip() for p in priorities.split(",") if p.strip() in allowed_p]
        if parsed_p:
            clauses.append("w.priority = ANY(%s)")
            params.append(parsed_p)

    if asset_id is not None:
        clauses.append("w.asset_id = %s")
        params.append(asset_id)

    if has_asset is True:
        clauses.append("w.asset_id IS NOT NULL")
    elif has_asset is False:
        clauses.append("w.asset_id IS NULL")

    if assigned_to and assigned_to.strip():
        cleaned_assigned = assigned_to.strip()
        if cleaned_assigned == "me":
            clauses.append("w.assigned_user_id = %s")
            params.append(current_user.id)
        elif cleaned_assigned == "unassigned":
            clauses.append("w.assigned_user_id IS NULL")
        else:
            try:
                clauses.append("w.assigned_user_id = %s")
                params.append(UUID(cleaned_assigned))
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Invalid assigned_to value",
                ) from exc

    if overdue is True:
        clauses.append(
            "w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress')"
        )
    elif overdue is False:
        clauses.append(
            "NOT (w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress'))"
        )

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        clauses.append(
            "(w.title ILIKE %s OR COALESCE(w.description, '') ILIKE %s OR COALESCE(w.site_address, '') ILIKE %s OR COALESCE(a.asset_tag, '') ILIKE %s OR COALESCE(a.name, '') ILIKE %s)"
        )
        params.extend([pattern, pattern, pattern, pattern, pattern])

    where_sql = " AND ".join(clauses) if clauses else "TRUE"

    count_query = f"""
        SELECT COUNT(*)::int AS total
        FROM public.work_orders AS w
        LEFT JOIN gis.assets AS a
            ON a.id = w.asset_id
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
    """Create a maintenance work order (asset-linked or standalone location/facility task)."""
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "work_orders", MAX_WORK_ORDERS, "work orders")
            if payload.asset_id is not None:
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

            if payload.assigned_user_id is not None:
                _validate_user_exists(cur, payload.assigned_user_id)

            cur.execute(
                """
                INSERT INTO public.work_orders (
                    asset_id,
                    inspection_id,
                    assigned_user_id,
                    title,
                    description,
                    priority,
                    status,
                    estimated_cost,
                    due_date,
                    completed_at,
                    site_address,
                    longitude,
                    latitude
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
                    %s,
                    CASE WHEN %s = 'completed' THEN now() ELSE NULL END,
                    %s,
                    %s,
                    %s
                )
                RETURNING id;
                """,
                (
                    payload.asset_id,
                    payload.inspection_id,
                    payload.assigned_user_id,
                    payload.title,
                    payload.description,
                    payload.priority,
                    payload.status,
                    payload.estimated_cost,
                    payload.due_date,
                    payload.status,
                    payload.site_address,
                    payload.longitude,
                    payload.latitude,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_work_order_by_id(conn, inserted["id"])
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    return result


@router.patch("/{work_order_id}", response_model=WorkOrderOut)
def update_work_order(
    work_order_id: UUID,
    payload: WorkOrderUpdate,
    _current_user: CurrentUser = Depends(require_permission("work_orders:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkOrderOut:
    """Partially update a work order's status, priority, assignee, location, or notes."""
    existing = _fetch_work_order_by_id(conn, work_order_id)

    effective_asset_id = (
        payload.asset_id if "asset_id" in payload.model_fields_set else existing.asset_id
    )

    assignments: list[str] = []
    params: list[Any] = []

    if "asset_id" in payload.model_fields_set:
        if payload.asset_id is not None:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT 1 FROM gis.assets WHERE id = %s;",
                    (payload.asset_id,),
                )
                if cur.fetchone() is None:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Asset not found",
                    )
        assignments.append("asset_id = %s")
        params.append(payload.asset_id)

    if "inspection_id" in payload.model_fields_set:
        if payload.inspection_id is not None:
            with conn.cursor() as cur:
                _validate_inspection_for_asset(
                    cur, payload.inspection_id, effective_asset_id
                )
        assignments.append("inspection_id = %s")
        params.append(payload.inspection_id)

    if "assigned_user_id" in payload.model_fields_set:
        if payload.assigned_user_id is not None:
            with conn.cursor() as cur:
                _validate_user_exists(cur, payload.assigned_user_id)
        assignments.append("assigned_user_id = %s")
        params.append(payload.assigned_user_id)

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

    if "site_address" in payload.model_fields_set:
        assignments.append("site_address = %s")
        params.append(payload.site_address)

    if "longitude" in payload.model_fields_set:
        assignments.append("longitude = %s")
        params.append(payload.longitude)
    if "latitude" in payload.model_fields_set:
        assignments.append("latitude = %s")
        params.append(payload.latitude)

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

    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE public.work_orders SET {', '.join(assignments)} WHERE id = %s;",
            [*params, work_order_id],
        )
    result = _fetch_work_order_by_id(conn, work_order_id)
    conn.commit()
    return result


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
