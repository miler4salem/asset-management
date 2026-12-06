from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import MAX_INSPECTIONS, enforce_row_limit
from app.schemas import (
    AssetInspectionCreate,
    AutoCreatedInspectionOut,
    InspectionCreate,
    InspectionListOut,
    InspectionOut,
    InspectionStatusLiteral,
    InspectionUpdate,
)
from app.services.saved_search_filters import (
    build_entity_filter_clauses,
    load_saved_search_filter,
)

router = APIRouter(tags=["Inspections"])

_INSPECTION_SELECT = """
    SELECT
        i.id,
        i.asset_id,
        a.asset_tag,
        a.name AS asset_name,
        i.inspector_name,
        i.assigned_user_id,
        au.full_name AS assigned_user_name,
        i.status,
        i.condition_score,
        i.notes,
        i.due_date,
        (i.status = 'scheduled' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE) AS is_overdue,
        i.inspected_at,
        i.result_code_id,
        rc.code AS result_code,
        rc.label AS result_code_label,
        rc.color AS result_code_color,
        i.schedule_id,
        ms.name AS schedule_name,
        i.triggered_by_inspection_id,
        i.created_at
    FROM public.inspections AS i
    JOIN gis.assets AS a
        ON a.id = i.asset_id
    LEFT JOIN public.inspection_result_codes AS rc
        ON rc.id = i.result_code_id
    LEFT JOIN public.maintenance_schedules AS ms
        ON ms.id = i.schedule_id
    LEFT JOIN public.users AS au
        ON au.id = i.assigned_user_id
"""


def _fetch_inspection_by_id(
    conn: psycopg.Connection,
    inspection_id: UUID,
) -> InspectionOut:
    query = _INSPECTION_SELECT + " WHERE i.id = %s;"
    with conn.cursor() as cur:
        cur.execute(query, (inspection_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inspection not found",
        )
    return InspectionOut.model_validate(row)


def _fetch_result_code_row(
    cur: psycopg.Cursor[Any],
    result_code_id: UUID,
) -> dict[str, Any]:
    cur.execute(
        """
        SELECT
            id,
            code,
            label,
            color,
            auto_create_inspection,
            followup_interval_days,
            followup_notes
        FROM public.inspection_result_codes
        WHERE id = %s;
        """,
        (result_code_id,),
    )
    row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inspection result code not found",
        )
    return row


def _maybe_auto_create_followup(
    cur: psycopg.Cursor[Any],
    asset_id: UUID,
    parent_inspection_id: UUID,
    result_code_row: dict[str, Any] | None,
) -> AutoCreatedInspectionOut | None:
    """Insert a scheduled follow-up inspection when a result code triggers one."""
    if not result_code_row or not result_code_row["auto_create_inspection"]:
        return None
    interval_days = result_code_row.get("followup_interval_days")
    if interval_days is None:
        return None

    # Idempotency guard: do not create duplicate follow-ups for the same inspection
    cur.execute(
        "SELECT 1 FROM public.inspections WHERE triggered_by_inspection_id = %s;",
        (parent_inspection_id,),
    )
    if cur.fetchone() is not None:
        return None

    # Respect free-tier row limit gracefully without blocking completion of the parent inspection
    cur.execute("SELECT COUNT(*)::int AS cnt FROM public.inspections;")
    cnt_row = cur.fetchone()
    if cnt_row and int(cnt_row["cnt"]) >= MAX_INSPECTIONS:
        return None

    followup_notes = (
        (result_code_row.get("followup_notes") or "").strip()
        or f"Auto-scheduled follow-up ({result_code_row['label']})"
    )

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
            triggered_by_inspection_id
        )
        VALUES (
            %s,
            'Unassigned',
            'scheduled',
            NULL,
            %s,
            CURRENT_DATE + %s,
            NULL,
            %s
        )
        RETURNING id, asset_id, due_date, notes, triggered_by_inspection_id;
        """,
        (asset_id, followup_notes, int(interval_days), parent_inspection_id),
    )
    created = cur.fetchone()
    return AutoCreatedInspectionOut.model_validate(created)


def _create_inspection(
    conn: psycopg.Connection,
    asset_id: UUID,
    payload: AssetInspectionCreate,
    current_user: CurrentUser,
) -> InspectionOut:
    inspector_name = (
        (payload.inspector_name or "").strip()
        or ("Unassigned" if payload.status == "scheduled" else current_user.full_name)
    )

    auto_created: AutoCreatedInspectionOut | None = None
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "inspections", MAX_INSPECTIONS, "inspections")
            cur.execute(
                "SELECT id FROM gis.assets WHERE id = %s;",
                (asset_id,),
            )
            if cur.fetchone() is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Asset not found",
                )

            result_code_row: dict[str, Any] | None = None
            if payload.result_code_id is not None:
                result_code_row = _fetch_result_code_row(
                    cur, payload.result_code_id
                )

            if payload.assigned_user_id is not None:
                cur.execute(
                    "SELECT 1 FROM public.users WHERE id = %s;",
                    (payload.assigned_user_id,),
                )
                if cur.fetchone() is None:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Assigned user not found",
                    )

            if payload.status == "completed":
                cur.execute(
                    """
                    INSERT INTO public.inspections (
                        asset_id,
                        inspector_name,
                        assigned_user_id,
                        status,
                        condition_score,
                        notes,
                        due_date,
                        inspected_at,
                        result_code_id
                    )
                    VALUES (%s, %s, %s, 'completed', %s, %s, %s, COALESCE(%s, now()), %s)
                    RETURNING id;
                    """,
                    (
                        asset_id,
                        inspector_name,
                        payload.assigned_user_id,
                        payload.condition_score,
                        payload.notes,
                        payload.due_date,
                        payload.inspected_at,
                        payload.result_code_id,
                    ),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO public.inspections (
                        asset_id,
                        inspector_name,
                        assigned_user_id,
                        status,
                        condition_score,
                        notes,
                        due_date,
                        inspected_at,
                        result_code_id
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING id;
                    """,
                    (
                        asset_id,
                        inspector_name,
                        payload.assigned_user_id,
                        payload.status,
                        payload.condition_score,
                        payload.notes,
                        payload.due_date,
                        payload.inspected_at,
                        payload.result_code_id,
                    ),
                )
            inserted_id = cur.fetchone()["id"]

            if payload.status == "completed":
                auto_created = _maybe_auto_create_followup(
                    cur, asset_id, inserted_id, result_code_row
                )
        out = _fetch_inspection_by_id(conn, inserted_id)
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    out.auto_created_inspection = auto_created
    return out


@router.get("/api/inspections", response_model=InspectionListOut)
def list_inspections(
    saved_search_id: UUID | None = Query(None, description="Apply a saved search filter"),
    asset_id: UUID | None = Query(None, description="Filter by asset UUID"),
    status_filter: InspectionStatusLiteral | None = Query(
        None, alias="status", description="scheduled, completed, cancelled"
    ),
    statuses: str | None = Query(None, description="Comma-separated inspection statuses"),
    result_code_id: UUID | None = Query(
        None, description="Filter by inspection result code UUID"
    ),
    overdue: bool | None = Query(None, description="Filter to overdue scheduled inspections"),
    assigned_to: str | None = Query(None, description="'me', 'unassigned', or user UUID"),
    min_score: int | None = Query(None, ge=1, le=5),
    max_score: int | None = Query(None, ge=1, le=5),
    inspector: str | None = Query(
        None, description="Case-insensitive inspector name search"
    ),
    search: str | None = Query(
        None, description="Search by asset tag, asset name, inspector, or notes"
    ),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionListOut:
    """Return a paginated, filterable inspection log joined with asset and rule metadata."""
    clauses: list[str] = []
    params: list[Any] = []

    with conn.cursor() as cur:
        if saved_search_id is not None:
            cfg = load_saved_search_filter(cur, saved_search_id, "inspections")
            ss_clauses, ss_params = build_entity_filter_clauses(
                "inspections", cfg, current_user.id
            )
            clauses.extend(ss_clauses)
            params.extend(ss_params)

    if asset_id is not None:
        clauses.append("i.asset_id = %s")
        params.append(asset_id)

    if status_filter is not None:
        clauses.append("i.status = %s")
        params.append(status_filter)
    elif statuses and statuses.strip():
        allowed = {"scheduled", "completed", "cancelled"}
        parsed = [s.strip() for s in statuses.split(",") if s.strip() in allowed]
        if parsed:
            clauses.append("i.status = ANY(%s)")
            params.append(parsed)

    if result_code_id is not None:
        clauses.append("i.result_code_id = %s")
        params.append(result_code_id)

    if overdue is True:
        clauses.append(
            "i.status = 'scheduled' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE"
        )
    elif overdue is False:
        clauses.append(
            "NOT (i.status = 'scheduled' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE)"
        )

    if assigned_to and assigned_to.strip():
        cleaned_assigned = assigned_to.strip()
        if cleaned_assigned == "me":
            clauses.append("i.assigned_user_id = %s")
            params.append(current_user.id)
        elif cleaned_assigned == "unassigned":
            clauses.append("i.assigned_user_id IS NULL")
        else:
            try:
                clauses.append("i.assigned_user_id = %s")
                params.append(UUID(cleaned_assigned))
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Invalid assigned_to value",
                ) from exc

    if min_score is not None:
        clauses.append("i.condition_score >= %s")
        params.append(min_score)

    if max_score is not None:
        clauses.append("i.condition_score <= %s")
        params.append(max_score)

    if inspector and inspector.strip():
        clauses.append("i.inspector_name ILIKE %s")
        params.append(f"%{inspector.strip()}%")

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        clauses.append(
            "(a.asset_tag ILIKE %s OR a.name ILIKE %s OR i.inspector_name ILIKE %s OR COALESCE(i.notes, '') ILIKE %s)"
        )
        params.extend([pattern, pattern, pattern, pattern])

    where_sql = " AND ".join(clauses) if clauses else "TRUE"

    count_query = f"""
        SELECT COUNT(*)::int AS total
        FROM public.inspections AS i
        JOIN gis.assets AS a
            ON a.id = i.asset_id
        WHERE {where_sql};
    """
    list_query = (
        _INSPECTION_SELECT
        + f"""
        WHERE {where_sql}
        ORDER BY
            CASE i.status
                WHEN 'scheduled' THEN 0
                WHEN 'completed' THEN 1
                ELSE 2
            END,
            i.due_date ASC NULLS LAST,
            i.inspected_at DESC NULLS LAST,
            i.created_at DESC
        LIMIT %s OFFSET %s;
        """
    )
    with conn.cursor() as cur:
        cur.execute(count_query, params)
        total_row = cur.fetchone()
        total = int(total_row["total"]) if total_row else 0

        cur.execute(list_query, [*params, limit, offset])
        rows = cur.fetchall()

    return InspectionListOut(
        items=[InspectionOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/api/assets/{asset_id}/inspections", response_model=list[InspectionOut])
def list_asset_inspections(
    asset_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[InspectionOut]:
    """Return full inspection history (including scheduled items) for a single asset."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT 1 FROM gis.assets WHERE id = %s;",
            (asset_id,),
        )
        if cur.fetchone() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Asset not found",
            )

        query = (
            _INSPECTION_SELECT
            + """
            WHERE i.asset_id = %s
            ORDER BY
                CASE i.status
                    WHEN 'scheduled' THEN 0
                    WHEN 'completed' THEN 1
                    ELSE 2
                END,
                i.due_date ASC NULLS LAST,
                i.inspected_at DESC NULLS LAST,
                i.created_at DESC;
            """
        )
        cur.execute(query, (asset_id,))
        rows = cur.fetchall()

    return [InspectionOut.model_validate(row) for row in rows]


@router.post(
    "/api/inspections",
    response_model=InspectionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_inspection(
    payload: InspectionCreate,
    current_user: CurrentUser = Depends(require_permission("inspections:create")),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionOut:
    """Log or schedule an inspection and trigger result-code follow-ups if applicable."""
    return _create_inspection(conn, payload.asset_id, payload, current_user)


@router.post(
    "/api/assets/{asset_id}/inspections",
    response_model=InspectionOut,
    status_code=status.HTTP_201_CREATED,
)
def create_asset_inspection(
    asset_id: UUID,
    payload: AssetInspectionCreate,
    current_user: CurrentUser = Depends(require_permission("inspections:create")),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionOut:
    """Log or schedule an inspection for a specific asset."""
    return _create_inspection(conn, asset_id, payload, current_user)


@router.patch("/api/inspections/{inspection_id}", response_model=InspectionOut)
def update_inspection(
    inspection_id: UUID,
    payload: InspectionUpdate,
    current_user: CurrentUser = Depends(require_permission("inspections:create")),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionOut:
    """Complete or update a scheduled/existing inspection, syncing score and follow-ups."""
    existing = _fetch_inspection_by_id(conn, inspection_id)

    effective_status = (
        payload.status
        if "status" in payload.model_fields_set and payload.status is not None
        else existing.status
    )
    effective_score = (
        payload.condition_score
        if "condition_score" in payload.model_fields_set
        else existing.condition_score
    )
    if effective_status == "completed" and effective_score is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="condition_score (1-5) is required to mark an inspection completed",
        )

    effective_result_code_id = (
        payload.result_code_id
        if "result_code_id" in payload.model_fields_set
        else existing.result_code_id
    )

    assignments: list[str] = []
    params: list[Any] = []

    if "status" in payload.model_fields_set and payload.status is not None:
        assignments.append("status = %s")
        params.append(payload.status)

    if "condition_score" in payload.model_fields_set:
        assignments.append("condition_score = %s")
        params.append(payload.condition_score)

    if "inspector_name" in payload.model_fields_set:
        cleaned_inspector = payload.inspector_name or current_user.full_name
        assignments.append("inspector_name = %s")
        params.append(cleaned_inspector)
    elif (
        effective_status == "completed"
        and existing.inspector_name == "Unassigned"
    ):
        assignments.append("inspector_name = %s")
        params.append(current_user.full_name)

    if "notes" in payload.model_fields_set:
        assignments.append("notes = %s")
        params.append(payload.notes)

    if "due_date" in payload.model_fields_set:
        assignments.append("due_date = %s")
        params.append(payload.due_date)

    if "inspected_at" in payload.model_fields_set:
        assignments.append("inspected_at = %s")
        params.append(payload.inspected_at)
    elif (
        effective_status == "completed"
        and existing.inspected_at is None
    ):
        assignments.append("inspected_at = now()")

    if "result_code_id" in payload.model_fields_set:
        assignments.append("result_code_id = %s")
        params.append(payload.result_code_id)

    if "assigned_user_id" in payload.model_fields_set:
        if payload.assigned_user_id is not None:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT 1 FROM public.users WHERE id = %s;",
                    (payload.assigned_user_id,),
                )
                if cur.fetchone() is None:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Assigned user not found",
                    )
        assignments.append("assigned_user_id = %s")
        params.append(payload.assigned_user_id)

    if not assignments:
        return existing

    auto_created: AutoCreatedInspectionOut | None = None
    try:
        with conn.cursor() as cur:
            result_code_row: dict[str, Any] | None = None
            if effective_result_code_id is not None:
                result_code_row = _fetch_result_code_row(
                    cur, effective_result_code_id
                )

            cur.execute(
                f"UPDATE public.inspections SET {', '.join(assignments)} WHERE id = %s;",
                [*params, inspection_id],
            )

            if effective_status == "completed":
                auto_created = _maybe_auto_create_followup(
                    cur, existing.asset_id, inspection_id, result_code_row
                )
        out = _fetch_inspection_by_id(conn, inspection_id)
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    out.auto_created_inspection = auto_created
    return out


@router.delete(
    "/api/inspections/{inspection_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_inspection(
    inspection_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("inspections:create")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete an inspection record (recomputing asset condition score via trigger)."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.inspections WHERE id = %s RETURNING id;",
            (inspection_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inspection not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
