from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import MAX_RESULT_CODES, enforce_row_limit
from app.schemas import (
    InspectionResultCodeCreate,
    InspectionResultCodeOut,
    InspectionResultCodeUpdate,
)

router = APIRouter(
    prefix="/api/inspection-result-codes",
    tags=["Inspection Result Codes"],
)

_RESULT_CODE_SELECT = """
    SELECT
        id,
        code,
        label,
        description,
        color,
        auto_create_inspection,
        followup_interval_days,
        followup_notes,
        is_active,
        created_at,
        updated_at
    FROM public.inspection_result_codes
"""


def _fetch_result_code_by_id(
    conn: psycopg.Connection,
    code_id: UUID,
) -> InspectionResultCodeOut:
    query = _RESULT_CODE_SELECT + " WHERE id = %s;"
    with conn.cursor() as cur:
        cur.execute(query, (code_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inspection result code not found",
        )
    return InspectionResultCodeOut.model_validate(row)


@router.get("", response_model=list[InspectionResultCodeOut])
def list_result_codes(
    include_inactive: bool = Query(
        False,
        description="Include archived/inactive result codes.",
    ),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[InspectionResultCodeOut]:
    """List inspection result codes and their auto follow-up rules."""
    query = (
        _RESULT_CODE_SELECT
        + """
        WHERE (%s OR is_active = true)
        ORDER BY auto_create_inspection ASC, label ASC;
        """
    )
    with conn.cursor() as cur:
        cur.execute(query, (include_inactive,))
        rows = cur.fetchall()
    return [InspectionResultCodeOut.model_validate(row) for row in rows]


@router.post(
    "",
    response_model=InspectionResultCodeOut,
    status_code=status.HTTP_201_CREATED,
)
def create_result_code(
    payload: InspectionResultCodeCreate,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionResultCodeOut:
    """Create a new inspection result code with optional auto follow-up scheduling."""
    followup_days = (
        payload.followup_interval_days if payload.auto_create_inspection else None
    )
    followup_notes = (
        payload.followup_notes if payload.auto_create_inspection else None
    )

    try:
        with conn.cursor() as cur:
            enforce_row_limit(
                cur, "result_codes", MAX_RESULT_CODES, "inspection result codes"
            )
            cur.execute(
                """
                INSERT INTO public.inspection_result_codes (
                    code,
                    label,
                    description,
                    color,
                    auto_create_inspection,
                    followup_interval_days,
                    followup_notes,
                    is_active
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    payload.code,
                    payload.label,
                    payload.description,
                    payload.color,
                    payload.auto_create_inspection,
                    followup_days,
                    followup_notes,
                    payload.is_active,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_result_code_by_id(conn, inserted["id"])
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Result code '{payload.code}' already exists",
        ) from exc

    return result


@router.patch("/{code_id}", response_model=InspectionResultCodeOut)
def update_result_code(
    code_id: UUID,
    payload: InspectionResultCodeUpdate,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionResultCodeOut:
    """Update an inspection result code or its follow-up inspection rule."""
    existing = _fetch_result_code_by_id(conn, code_id)

    effective_auto = (
        payload.auto_create_inspection
        if "auto_create_inspection" in payload.model_fields_set
        and payload.auto_create_inspection is not None
        else existing.auto_create_inspection
    )
    effective_days = (
        payload.followup_interval_days
        if "followup_interval_days" in payload.model_fields_set
        else existing.followup_interval_days
    )
    if effective_auto and effective_days is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="followup_interval_days (1-3650) is required when auto_create_inspection is enabled",
        )

    assignments: list[str] = []
    params: list[Any] = []

    if "code" in payload.model_fields_set and payload.code is not None:
        assignments.append("code = %s")
        params.append(payload.code)

    if "label" in payload.model_fields_set and payload.label is not None:
        assignments.append("label = %s")
        params.append(payload.label)

    if "description" in payload.model_fields_set:
        assignments.append("description = %s")
        params.append(payload.description)

    if "color" in payload.model_fields_set and payload.color is not None:
        assignments.append("color = %s")
        params.append(payload.color)

    if (
        "auto_create_inspection" in payload.model_fields_set
        and payload.auto_create_inspection is not None
    ):
        assignments.append("auto_create_inspection = %s")
        params.append(payload.auto_create_inspection)

    if "followup_interval_days" in payload.model_fields_set:
        assignments.append("followup_interval_days = %s")
        params.append(payload.followup_interval_days if effective_auto else None)
    elif not effective_auto and existing.followup_interval_days is not None:
        assignments.append("followup_interval_days = %s")
        params.append(None)

    if "followup_notes" in payload.model_fields_set:
        assignments.append("followup_notes = %s")
        params.append(payload.followup_notes if effective_auto else None)

    if "is_active" in payload.model_fields_set and payload.is_active is not None:
        assignments.append("is_active = %s")
        params.append(payload.is_active)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE public.inspection_result_codes SET {', '.join(assignments)} WHERE id = %s;",
                [*params, code_id],
            )
        result = _fetch_result_code_by_id(conn, code_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Result code '{payload.code}' already exists",
        ) from exc

    return result


@router.delete("/{code_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_result_code(
    code_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete an inspection result code (existing inspections keep NULL result_code_id)."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.inspection_result_codes WHERE id = %s RETURNING id;",
            (code_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inspection result code not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
