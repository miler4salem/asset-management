from datetime import date
from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import (
    CurrentUser,
    get_current_user,
    require_any_permission,
    require_permission,
)
from app.db import get_db
from app.guardrails import (
    MAX_INSPECTIONS,
    MAX_SCHEDULES,
    MAX_WORK_ORDERS,
    enforce_row_limit,
    get_global_row_count,
)
from app.schemas import (
    MaintenanceScheduleCreate,
    MaintenanceScheduleOut,
    MaintenanceScheduleUpdate,
    ScheduleRunSummaryOut,
)

router = APIRouter(prefix="/api/schedules", tags=["Maintenance Schedules"])

_SCHEDULE_SELECT = """
    SELECT
        ms.id,
        ms.name,
        ms.asset_type_id,
        at.code AS asset_type_code,
        at.label AS asset_type_label,
        at.color AS asset_type_color,
        (
            SELECT COUNT(*)::int
            FROM gis.assets AS a
            WHERE a.asset_type_id = ms.asset_type_id
              AND a.status != 'retired'
        ) AS eligible_asset_count,
        ms.task_type,
        ms.interval_days,
        ms.next_run_date,
        ms.last_run_at,
        ms.default_title,
        ms.default_priority,
        ms.default_inspector_name,
        ms.default_notes,
        ms.is_active,
        ms.created_at,
        ms.updated_at
    FROM public.maintenance_schedules AS ms
    JOIN gis.asset_types AS at
        ON at.id = ms.asset_type_id
"""


def _fetch_schedule_by_id(
    conn: psycopg.Connection,
    schedule_id: UUID,
) -> MaintenanceScheduleOut:
    query = _SCHEDULE_SELECT + " WHERE ms.id = %s;"
    with conn.cursor() as cur:
        cur.execute(query, (schedule_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Maintenance schedule not found",
        )
    return MaintenanceScheduleOut.model_validate(row)


def _execute_schedule(
    cur: psycopg.Cursor[Any],
    schedule_row: dict[str, Any],
    *,
    force_run: bool,
) -> tuple[int, int, int, bool]:
    """Generate due inspections or work orders in a single set-based INSERT without duplicating open tasks."""
    schedule_id = schedule_row["id"]
    asset_type_id = schedule_row["asset_type_id"]
    task_type = schedule_row["task_type"]
    interval_days = int(schedule_row["interval_days"])
    today = date.today()
    due_date_value = (
        max(schedule_row["next_run_date"], today)
        if force_run
        else schedule_row["next_run_date"]
    )

    cur.execute(
        """
        SELECT COUNT(*)::int AS cnt
        FROM gis.assets
        WHERE asset_type_id = %s
          AND status != 'retired';
        """,
        (asset_type_id,),
    )
    eligible_row = cur.fetchone()
    eligible_total = int(eligible_row["cnt"]) if eligible_row else 0

    inspections_created = 0
    work_orders_created = 0
    skipped_existing = 0
    limit_reached = False

    if task_type == "inspection":
        current_count = get_global_row_count(cur, "inspections")
        remaining = max(0, MAX_INSPECTIONS - current_count)

        cur.execute(
            """
            SELECT COUNT(*)::int AS cnt
            FROM gis.assets AS a
            WHERE a.asset_type_id = %s
              AND a.status != 'retired'
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.inspections AS i
                  WHERE i.asset_id = a.id
                    AND i.schedule_id = %s
                    AND i.status = 'scheduled'
              );
            """,
            (asset_type_id, schedule_id),
        )
        pending_count = int(cur.fetchone()["cnt"])
        skipped_existing = max(0, eligible_total - pending_count)

        inspector_name = (
            (schedule_row.get("default_inspector_name") or "").strip()
            or "Unassigned"
        )
        notes = (
            schedule_row.get("default_notes")
            or f"Scheduled recurring inspection: {schedule_row['name']}"
        )

        if remaining > 0 and pending_count > 0:
            cur.execute(
                """
                INSERT INTO public.inspections (
                    asset_id,
                    inspector_name,
                    status,
                    condition_score,
                    notes,
                    due_date,
                    inspected_at,
                    schedule_id
                )
                SELECT
                    a.id,
                    %s,
                    'scheduled',
                    NULL,
                    %s,
                    %s,
                    NULL,
                    %s
                FROM gis.assets AS a
                WHERE a.asset_type_id = %s
                  AND a.status != 'retired'
                  AND NOT EXISTS (
                      SELECT 1
                      FROM public.inspections AS i
                      WHERE i.asset_id = a.id
                        AND i.schedule_id = %s
                        AND i.status = 'scheduled'
                  )
                ORDER BY a.asset_tag ASC
                LIMIT %s;
                """,
                (
                    inspector_name,
                    notes,
                    due_date_value,
                    schedule_id,
                    asset_type_id,
                    schedule_id,
                    remaining,
                ),
            )
            inspections_created = max(0, cur.rowcount)

        limit_reached = pending_count > remaining

    else:
        current_count = get_global_row_count(cur, "work_orders")
        remaining = max(0, MAX_WORK_ORDERS - current_count)

        cur.execute(
            """
            SELECT COUNT(*)::int AS cnt
            FROM gis.assets AS a
            WHERE a.asset_type_id = %s
              AND a.status != 'retired'
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.work_orders AS w
                  WHERE w.asset_id = a.id
                    AND w.schedule_id = %s
                    AND w.status IN ('open', 'in_progress')
              );
            """,
            (asset_type_id, schedule_id),
        )
        pending_count = int(cur.fetchone()["cnt"])
        skipped_existing = max(0, eligible_total - pending_count)

        wo_title = (
            (schedule_row.get("default_title") or "").strip()
            or schedule_row["name"]
        )
        wo_description = schedule_row.get("default_notes")
        wo_priority = schedule_row.get("default_priority") or "medium"

        if remaining > 0 and pending_count > 0:
            cur.execute(
                """
                INSERT INTO public.work_orders (
                    asset_id,
                    schedule_id,
                    title,
                    description,
                    priority,
                    status,
                    due_date
                )
                SELECT
                    a.id,
                    %s,
                    %s,
                    %s,
                    %s,
                    'open',
                    %s
                FROM gis.assets AS a
                WHERE a.asset_type_id = %s
                  AND a.status != 'retired'
                  AND NOT EXISTS (
                      SELECT 1
                      FROM public.work_orders AS w
                      WHERE w.asset_id = a.id
                        AND w.schedule_id = %s
                        AND w.status IN ('open', 'in_progress')
                  )
                ORDER BY a.asset_tag ASC
                LIMIT %s;
                """,
                (
                    schedule_id,
                    wo_title,
                    wo_description,
                    wo_priority,
                    due_date_value,
                    asset_type_id,
                    schedule_id,
                    remaining,
                ),
            )
            work_orders_created = max(0, cur.rowcount)

        limit_reached = pending_count > remaining

    cur.execute(
        """
        UPDATE public.maintenance_schedules
        SET last_run_at = now(),
            next_run_date = GREATEST(next_run_date, CURRENT_DATE) + %s
        WHERE id = %s;
        """,
        (interval_days, schedule_id),
    )

    return inspections_created, work_orders_created, skipped_existing, limit_reached


@router.get("", response_model=list[MaintenanceScheduleOut])
def list_schedules(
    include_inactive: bool = Query(
        False, description="Include paused/inactive schedules."
    ),
    asset_type_id: UUID | None = Query(
        None, description="Filter by asset type UUID."
    ),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[MaintenanceScheduleOut]:
    """List recurring maintenance schedules across asset types."""
    clauses = ["(%s OR ms.is_active = true)"]
    params: list[Any] = [include_inactive]

    if asset_type_id is not None:
        clauses.append("ms.asset_type_id = %s")
        params.append(asset_type_id)

    where_sql = " AND ".join(clauses)
    query = (
        _SCHEDULE_SELECT
        + f"""
        WHERE {where_sql}
        ORDER BY ms.is_active DESC, ms.next_run_date ASC, ms.name ASC;
        """
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [MaintenanceScheduleOut.model_validate(row) for row in rows]


@router.post(
    "",
    response_model=MaintenanceScheduleOut,
    status_code=status.HTTP_201_CREATED,
)
def create_schedule(
    payload: MaintenanceScheduleCreate,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> MaintenanceScheduleOut:
    """Create a recurring inspection or work-order schedule for an asset type."""
    try:
        with conn.cursor() as cur:
            enforce_row_limit(
                cur, "schedules", MAX_SCHEDULES, "maintenance schedules"
            )
            cur.execute(
                "SELECT 1 FROM gis.asset_types WHERE id = %s;",
                (payload.asset_type_id,),
            )
            if cur.fetchone() is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Asset type not found",
                )

            cur.execute(
                """
                INSERT INTO public.maintenance_schedules (
                    name,
                    asset_type_id,
                    task_type,
                    interval_days,
                    next_run_date,
                    default_title,
                    default_priority,
                    default_inspector_name,
                    default_notes,
                    is_active
                )
                VALUES (
                    %s,
                    %s,
                    %s,
                    %s,
                    COALESCE(%s, CURRENT_DATE),
                    %s,
                    %s,
                    %s,
                    %s,
                    %s
                )
                RETURNING id;
                """,
                (
                    payload.name,
                    payload.asset_type_id,
                    payload.task_type,
                    payload.interval_days,
                    payload.next_run_date,
                    payload.default_title,
                    payload.default_priority,
                    payload.default_inspector_name,
                    payload.default_notes,
                    payload.is_active,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_schedule_by_id(conn, inserted["id"])
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    return result


@router.post("/run-due", response_model=ScheduleRunSummaryOut)
def run_due_schedules(
    _current_user: CurrentUser = Depends(
        require_any_permission(
            "asset_types:manage",
            "inspections:create",
            "work_orders:manage",
        )
    ),
    conn: psycopg.Connection = Depends(get_db),
) -> ScheduleRunSummaryOut:
    """Evaluate all active due schedules (`next_run_date <= CURRENT_DATE`) and materialize tasks."""
    schedules_processed = 0
    inspections_created = 0
    work_orders_created = 0
    skipped_existing = 0
    limit_reached = False

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                id,
                name,
                asset_type_id,
                task_type,
                interval_days,
                next_run_date,
                default_title,
                default_priority,
                default_inspector_name,
                default_notes
            FROM public.maintenance_schedules
            WHERE is_active = true
              AND next_run_date <= CURRENT_DATE
            ORDER BY next_run_date ASC, name ASC;
            """
        )
        due_rows = cur.fetchall()

        for row in due_rows:
            ins_c, wo_c, skip_c, hit_cap = _execute_schedule(
                cur, row, force_run=False
            )
            schedules_processed += 1
            inspections_created += ins_c
            work_orders_created += wo_c
            skipped_existing += skip_c
            limit_reached = limit_reached or hit_cap
    conn.commit()

    return ScheduleRunSummaryOut(
        schedules_processed=schedules_processed,
        inspections_created=inspections_created,
        work_orders_created=work_orders_created,
        skipped_existing=skipped_existing,
        limit_reached=limit_reached,
    )


@router.post("/{schedule_id}/run", response_model=ScheduleRunSummaryOut)
def run_schedule_now(
    schedule_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> ScheduleRunSummaryOut:
    """Immediately execute a specific maintenance schedule across its asset type."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                id,
                name,
                asset_type_id,
                task_type,
                interval_days,
                next_run_date,
                default_title,
                default_priority,
                default_inspector_name,
                default_notes
            FROM public.maintenance_schedules
            WHERE id = %s;
            """,
            (schedule_id,),
        )
        row = cur.fetchone()
        if row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Maintenance schedule not found",
            )
        ins_c, wo_c, skip_c, hit_cap = _execute_schedule(cur, row, force_run=True)
    conn.commit()

    return ScheduleRunSummaryOut(
        schedules_processed=1,
        inspections_created=ins_c,
        work_orders_created=wo_c,
        skipped_existing=skip_c,
        limit_reached=hit_cap,
    )


@router.patch("/{schedule_id}", response_model=MaintenanceScheduleOut)
def update_schedule(
    schedule_id: UUID,
    payload: MaintenanceScheduleUpdate,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> MaintenanceScheduleOut:
    """Update a recurring maintenance schedule."""
    existing = _fetch_schedule_by_id(conn, schedule_id)

    assignments: list[str] = []
    params: list[Any] = []

    if "name" in payload.model_fields_set and payload.name is not None:
        assignments.append("name = %s")
        params.append(payload.name)

    if (
        "asset_type_id" in payload.model_fields_set
        and payload.asset_type_id is not None
    ):
        with conn.cursor() as cur:
            cur.execute(
                "SELECT 1 FROM gis.asset_types WHERE id = %s;",
                (payload.asset_type_id,),
            )
            if cur.fetchone() is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Asset type not found",
                )
        assignments.append("asset_type_id = %s")
        params.append(payload.asset_type_id)

    if "task_type" in payload.model_fields_set and payload.task_type is not None:
        assignments.append("task_type = %s")
        params.append(payload.task_type)

    if (
        "interval_days" in payload.model_fields_set
        and payload.interval_days is not None
    ):
        assignments.append("interval_days = %s")
        params.append(payload.interval_days)

    if (
        "next_run_date" in payload.model_fields_set
        and payload.next_run_date is not None
    ):
        assignments.append("next_run_date = %s")
        params.append(payload.next_run_date)

    if "default_title" in payload.model_fields_set:
        assignments.append("default_title = %s")
        params.append(payload.default_title)

    if (
        "default_priority" in payload.model_fields_set
        and payload.default_priority is not None
    ):
        assignments.append("default_priority = %s")
        params.append(payload.default_priority)

    if "default_inspector_name" in payload.model_fields_set:
        assignments.append("default_inspector_name = %s")
        params.append(payload.default_inspector_name)

    if "default_notes" in payload.model_fields_set:
        assignments.append("default_notes = %s")
        params.append(payload.default_notes)

    if "is_active" in payload.model_fields_set and payload.is_active is not None:
        assignments.append("is_active = %s")
        params.append(payload.is_active)

    if not assignments:
        return existing

    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE public.maintenance_schedules SET {', '.join(assignments)} WHERE id = %s;",
            [*params, schedule_id],
        )
    result = _fetch_schedule_by_id(conn, schedule_id)
    conn.commit()

    return result


@router.delete("/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(
    schedule_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete a maintenance schedule (existing generated inspections/work orders stay intact)."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.maintenance_schedules WHERE id = %s RETURNING id;",
            (schedule_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Maintenance schedule not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
