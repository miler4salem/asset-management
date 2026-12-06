from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import (
    MAX_FEE_SCHEDULES,
    MAX_PERMIT_SUBTYPES,
    MAX_PERMIT_TYPES,
    MAX_TASK_TEMPLATES,
    enforce_row_limit,
)
from app.permitting_schemas import (
    FeeScheduleCreate,
    FeeScheduleOut,
    FeeScheduleUpdate,
    PermitSubtypeCreate,
    PermitSubtypeOut,
    PermitSubtypeUpdate,
    PermitTypeCreate,
    PermitTypeOut,
    PermitTypeUpdate,
    WorkflowTaskTemplateCreate,
    WorkflowTaskTemplateOut,
    WorkflowTaskTemplateUpdate,
)

router = APIRouter(prefix="/api/permitting", tags=["Permitting Config"])

_PERMIT_TYPE_SELECT = """
    SELECT
        pt.id,
        pt.code,
        pt.name,
        pt.description,
        pt.is_active,
        pt.created_at,
        pt.updated_at,
        COUNT(ps.id)::int AS subtype_count
    FROM permitting.permit_types AS pt
    LEFT JOIN permitting.permit_subtypes AS ps
        ON ps.permit_type_id = pt.id
"""

_PERMIT_SUBTYPE_SELECT = """
    SELECT
        ps.id,
        ps.permit_type_id,
        pt.code AS permit_type_code,
        pt.name AS permit_type_name,
        ps.code,
        ps.name,
        ps.prefix,
        ps.description,
        ps.default_expiration_days,
        ps.requires_licensed_contractor,
        ps.requires_design_professional,
        ps.is_active,
        ps.created_at,
        ps.updated_at,
        COALESCE(wt.cnt, 0)::int AS task_template_count,
        COALESCE(fs.cnt, 0)::int AS fee_schedule_count,
        COALESCE(pr.cnt, 0)::int AS permit_count
    FROM permitting.permit_subtypes AS ps
    JOIN permitting.permit_types AS pt
        ON pt.id = ps.permit_type_id
    LEFT JOIN (
        SELECT permit_subtype_id, COUNT(*)::int AS cnt
        FROM permitting.workflow_task_templates
        GROUP BY permit_subtype_id
    ) AS wt
        ON wt.permit_subtype_id = ps.id
    LEFT JOIN (
        SELECT permit_subtype_id, COUNT(*)::int AS cnt
        FROM permitting.fee_schedules
        GROUP BY permit_subtype_id
    ) AS fs
        ON fs.permit_subtype_id = ps.id
    LEFT JOIN (
        SELECT permit_subtype_id, COUNT(*)::int AS cnt
        FROM permitting.permits
        GROUP BY permit_subtype_id
    ) AS pr
        ON pr.permit_subtype_id = ps.id
"""


def _fetch_type_by_id(conn: psycopg.Connection, type_id: UUID) -> PermitTypeOut:
    with conn.cursor() as cur:
        cur.execute(_PERMIT_TYPE_SELECT + " WHERE pt.id = %s GROUP BY pt.id;", (type_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Permit type not found")
    return PermitTypeOut.model_validate(row)


def _fetch_subtype_by_id(conn: psycopg.Connection, subtype_id: UUID) -> PermitSubtypeOut:
    with conn.cursor() as cur:
        cur.execute(_PERMIT_SUBTYPE_SELECT + " WHERE ps.id = %s;", (subtype_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Permit subtype not found",
        )
    return PermitSubtypeOut.model_validate(row)


def _fetch_task_template_by_id(
    conn: psycopg.Connection, template_id: UUID
) -> WorkflowTaskTemplateOut:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, permit_subtype_id, step_order, task_name, assigned_role_code,
                   is_blocking, default_due_days, is_active, created_at, updated_at
            FROM permitting.workflow_task_templates
            WHERE id = %s;
            """,
            (template_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Workflow task template not found",
        )
    return WorkflowTaskTemplateOut.model_validate(row)


def _fetch_fee_schedule_by_id(
    conn: psycopg.Connection, schedule_id: UUID
) -> FeeScheduleOut:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, permit_subtype_id, fee_code, description, calculation_type,
                   base_amount::float AS base_amount, is_required, is_active, created_at, updated_at
            FROM permitting.fee_schedules
            WHERE id = %s;
            """,
            (schedule_id,),
        )
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Fee schedule not found",
        )
    return FeeScheduleOut.model_validate(row)


# ---------------------------------------------------------------------------
# Permit Types
# ---------------------------------------------------------------------------


@router.get("/types", response_model=list[PermitTypeOut])
def list_permit_types(
    active_only: bool = Query(False),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[PermitTypeOut]:
    where_sql = "WHERE pt.is_active = true" if active_only else ""
    query = _PERMIT_TYPE_SELECT + f" {where_sql} GROUP BY pt.id ORDER BY pt.name ASC;"
    with conn.cursor() as cur:
        cur.execute(query)
        rows = cur.fetchall()
    return [PermitTypeOut.model_validate(row) for row in rows]


@router.post("/types", response_model=PermitTypeOut, status_code=status.HTTP_201_CREATED)
def create_permit_type(
    payload: PermitTypeCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitTypeOut:
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "permit_types", MAX_PERMIT_TYPES, "permit types")
            cur.execute(
                """
                INSERT INTO permitting.permit_types (code, name, description, is_active)
                VALUES (%s, %s, %s, %s)
                RETURNING id;
                """,
                (payload.code, payload.name, payload.description, payload.is_active),
            )
            inserted = cur.fetchone()
        result = _fetch_type_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Permit type code '{payload.code}' already exists",
        ) from exc
    return result


@router.patch("/types/{type_id}", response_model=PermitTypeOut)
def update_permit_type(
    type_id: UUID,
    payload: PermitTypeUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitTypeOut:
    existing = _fetch_type_by_id(conn, type_id)
    assignments: list[str] = []
    params: list[Any] = []

    for field in ("code", "name", "description", "is_active"):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field in ("code", "name", "is_active") and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.permit_types SET {', '.join(assignments)} WHERE id = %s;",
                [*params, type_id],
            )
        result = _fetch_type_by_id(conn, type_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Permit type code '{payload.code}' already exists",
        ) from exc
    return result


@router.delete("/types/{type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_permit_type(
    type_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_type_by_id(conn, type_id)
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM permitting.permit_types WHERE id = %s;", (type_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete permit type that still has permit subtypes",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Permit Subtypes
# ---------------------------------------------------------------------------


@router.get("/subtypes", response_model=list[PermitSubtypeOut])
def list_permit_subtypes(
    permit_type_id: UUID | None = Query(None),
    active_only: bool = Query(False),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[PermitSubtypeOut]:
    conditions: list[str] = []
    params: list[Any] = []
    if permit_type_id is not None:
        conditions.append("ps.permit_type_id = %s")
        params.append(permit_type_id)
    if active_only:
        conditions.append("ps.is_active = true AND pt.is_active = true")

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = _PERMIT_SUBTYPE_SELECT + f" {where_sql} ORDER BY pt.name ASC, ps.name ASC;"
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [PermitSubtypeOut.model_validate(row) for row in rows]


@router.post("/subtypes", response_model=PermitSubtypeOut, status_code=status.HTTP_201_CREATED)
def create_permit_subtype(
    payload: PermitSubtypeCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitSubtypeOut:
    _fetch_type_by_id(conn, payload.permit_type_id)
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "permit_subtypes", MAX_PERMIT_SUBTYPES, "permit subtypes")
            cur.execute(
                """
                INSERT INTO permitting.permit_subtypes (
                    permit_type_id, code, name, prefix, description,
                    default_expiration_days, requires_licensed_contractor,
                    requires_design_professional, is_active
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    payload.permit_type_id,
                    payload.code,
                    payload.name,
                    payload.prefix,
                    payload.description,
                    payload.default_expiration_days,
                    payload.requires_licensed_contractor,
                    payload.requires_design_professional,
                    payload.is_active,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_subtype_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Permit subtype code '{payload.code}' already exists",
        ) from exc
    return result


@router.patch("/subtypes/{subtype_id}", response_model=PermitSubtypeOut)
def update_permit_subtype(
    subtype_id: UUID,
    payload: PermitSubtypeUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitSubtypeOut:
    existing = _fetch_subtype_by_id(conn, subtype_id)
    if "permit_type_id" in payload.model_fields_set and payload.permit_type_id is not None:
        _fetch_type_by_id(conn, payload.permit_type_id)

    assignments: list[str] = []
    params: list[Any] = []
    for field in (
        "permit_type_id",
        "code",
        "name",
        "prefix",
        "description",
        "default_expiration_days",
        "requires_licensed_contractor",
        "requires_design_professional",
        "is_active",
    ):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field != "description" and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.permit_subtypes SET {', '.join(assignments)} WHERE id = %s;",
                [*params, subtype_id],
            )
        result = _fetch_subtype_by_id(conn, subtype_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Permit subtype code '{payload.code}' already exists",
        ) from exc
    return result


@router.delete("/subtypes/{subtype_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_permit_subtype(
    subtype_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_subtype_by_id(conn, subtype_id)
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM permitting.permit_subtypes WHERE id = %s;", (subtype_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete permit subtype that has existing permits",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Workflow Task Templates
# ---------------------------------------------------------------------------


@router.get(
    "/subtypes/{subtype_id}/task-templates",
    response_model=list[WorkflowTaskTemplateOut],
)
def list_task_templates(
    subtype_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[WorkflowTaskTemplateOut]:
    _fetch_subtype_by_id(conn, subtype_id)
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, permit_subtype_id, step_order, task_name, assigned_role_code,
                   is_blocking, default_due_days, is_active, created_at, updated_at
            FROM permitting.workflow_task_templates
            WHERE permit_subtype_id = %s
            ORDER BY step_order ASC, created_at ASC;
            """,
            (subtype_id,),
        )
        rows = cur.fetchall()
    return [WorkflowTaskTemplateOut.model_validate(row) for row in rows]


@router.post(
    "/subtypes/{subtype_id}/task-templates",
    response_model=WorkflowTaskTemplateOut,
    status_code=status.HTTP_201_CREATED,
)
def create_task_template(
    subtype_id: UUID,
    payload: WorkflowTaskTemplateCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkflowTaskTemplateOut:
    _fetch_subtype_by_id(conn, subtype_id)
    try:
        with conn.cursor() as cur:
            enforce_row_limit(
                cur,
                "workflow_task_templates",
                MAX_TASK_TEMPLATES,
                "workflow task templates",
            )
            cur.execute(
                """
                INSERT INTO permitting.workflow_task_templates (
                    permit_subtype_id, step_order, task_name, assigned_role_code,
                    is_blocking, default_due_days, is_active
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    subtype_id,
                    payload.step_order,
                    payload.task_name,
                    payload.assigned_role_code,
                    payload.is_blocking,
                    payload.default_due_days,
                    payload.is_active,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_task_template_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Assigned role code '{payload.assigned_role_code}' does not exist",
        ) from exc
    return result


@router.patch("/task-templates/{template_id}", response_model=WorkflowTaskTemplateOut)
def update_task_template(
    template_id: UUID,
    payload: WorkflowTaskTemplateUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> WorkflowTaskTemplateOut:
    existing = _fetch_task_template_by_id(conn, template_id)
    assignments: list[str] = []
    params: list[Any] = []
    for field in (
        "step_order",
        "task_name",
        "assigned_role_code",
        "is_blocking",
        "default_due_days",
        "is_active",
    ):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field in ("step_order", "task_name", "is_blocking", "is_active") and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.workflow_task_templates SET {', '.join(assignments)} WHERE id = %s;",
                [*params, template_id],
            )
        result = _fetch_task_template_by_id(conn, template_id)
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Assigned role code '{payload.assigned_role_code}' does not exist",
        ) from exc
    return result


@router.delete("/task-templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task_template(
    template_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_task_template_by_id(conn, template_id)
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM permitting.workflow_task_templates WHERE id = %s;",
            (template_id,),
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Fee Schedules
# ---------------------------------------------------------------------------


@router.get(
    "/subtypes/{subtype_id}/fee-schedules",
    response_model=list[FeeScheduleOut],
)
def list_fee_schedules(
    subtype_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[FeeScheduleOut]:
    _fetch_subtype_by_id(conn, subtype_id)
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id, permit_subtype_id, fee_code, description, calculation_type,
                   base_amount::float AS base_amount, is_required, is_active, created_at, updated_at
            FROM permitting.fee_schedules
            WHERE permit_subtype_id = %s
            ORDER BY is_required DESC, fee_code ASC;
            """,
            (subtype_id,),
        )
        rows = cur.fetchall()
    return [FeeScheduleOut.model_validate(row) for row in rows]


@router.post(
    "/subtypes/{subtype_id}/fee-schedules",
    response_model=FeeScheduleOut,
    status_code=status.HTTP_201_CREATED,
)
def create_fee_schedule(
    subtype_id: UUID,
    payload: FeeScheduleCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> FeeScheduleOut:
    _fetch_subtype_by_id(conn, subtype_id)
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "fee_schedules", MAX_FEE_SCHEDULES, "fee schedules")
            cur.execute(
                """
                INSERT INTO permitting.fee_schedules (
                    permit_subtype_id, fee_code, description, calculation_type,
                    base_amount, is_required, is_active
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    subtype_id,
                    payload.fee_code,
                    payload.description,
                    payload.calculation_type,
                    payload.base_amount,
                    payload.is_required,
                    payload.is_active,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_fee_schedule_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Fee code '{payload.fee_code}' already exists for this subtype",
        ) from exc
    return result


@router.patch("/fee-schedules/{schedule_id}", response_model=FeeScheduleOut)
def update_fee_schedule(
    schedule_id: UUID,
    payload: FeeScheduleUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> FeeScheduleOut:
    existing = _fetch_fee_schedule_by_id(conn, schedule_id)
    assignments: list[str] = []
    params: list[Any] = []
    for field in (
        "fee_code",
        "description",
        "calculation_type",
        "base_amount",
        "is_required",
        "is_active",
    ):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.fee_schedules SET {', '.join(assignments)} WHERE id = %s;",
                [*params, schedule_id],
            )
        result = _fetch_fee_schedule_by_id(conn, schedule_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Fee code '{payload.fee_code}' already exists for this subtype",
        ) from exc
    return result


@router.delete("/fee-schedules/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_fee_schedule(
    schedule_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:config")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_fee_schedule_by_id(conn, schedule_id)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM permitting.fee_schedules WHERE id = %s;", (schedule_id,))
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
