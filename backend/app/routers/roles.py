from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.auth import CurrentUser, require_any_permission, require_permission
from app.db import get_db
from app.guardrails import MAX_ROLES, enforce_row_limit
from app.schemas import (
    PERMISSION_COLUMN_MAP,
    RoleCreate,
    RoleOut,
    RoleUpdate,
    booleans_to_permissions,
)

router = APIRouter(prefix="/api/roles", tags=["Roles"])

_ROLE_SELECT = """
    SELECT
        r.id,
        r.code,
        r.name,
        r.description,
        r.is_system,
        r.can_manage_users,
        r.can_manage_roles,
        r.can_manage_asset_types,
        r.can_write_assets,
        r.can_create_inspections,
        r.can_manage_work_orders,
        r.can_export_data,
        r.can_manage_permits,
        r.can_review_permits,
        r.can_manage_permit_config,
        r.can_process_payments,
        r.can_view_audit_logs,
        r.created_at,
        r.updated_at,
        COUNT(ur.user_id)::int AS user_count
    FROM public.roles AS r
    LEFT JOIN public.user_roles AS ur
        ON ur.role_id = r.id
"""


def _row_to_role_out(row: dict[str, Any]) -> RoleOut:
    return RoleOut(
        **row,
        permissions=booleans_to_permissions(row),
    )


def _fetch_role_by_id(conn: psycopg.Connection, role_id: UUID) -> RoleOut:
    query = _ROLE_SELECT + " WHERE r.id = %s GROUP BY r.id;"
    with conn.cursor() as cur:
        cur.execute(query, (role_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Role not found",
        )
    return _row_to_role_out(row)


def _resolve_create_booleans(payload: RoleCreate) -> dict[str, bool]:
    if payload.permissions is not None:
        perm_set = set(payload.permissions)
        result = {
            col: (perm_key in perm_set)
            for perm_key, col in PERMISSION_COLUMN_MAP.items()
        }
        for col in PERMISSION_COLUMN_MAP.values():
            if col in payload.model_fields_set:
                result[col] = bool(getattr(payload, col))
        return result

    return {
        col: bool(getattr(payload, col))
        for col in PERMISSION_COLUMN_MAP.values()
    }


@router.get("", response_model=list[RoleOut])
def list_roles(
    _current_user: CurrentUser = Depends(
        require_any_permission("roles:manage", "users:manage")
    ),
    conn: psycopg.Connection = Depends(get_db),
) -> list[RoleOut]:
    """List all roles with flat permission flags, derived permission keys, and user counts."""
    query = (
        _ROLE_SELECT
        + """
        GROUP BY r.id
        ORDER BY r.is_system DESC, r.name ASC;
        """
    )
    with conn.cursor() as cur:
        cur.execute(query)
        rows = cur.fetchall()
    return [_row_to_role_out(row) for row in rows]


@router.get("/{role_id}", response_model=RoleOut)
def get_role(
    role_id: UUID,
    _current_user: CurrentUser = Depends(
        require_any_permission("roles:manage", "users:manage")
    ),
    conn: psycopg.Connection = Depends(get_db),
) -> RoleOut:
    """Return a single role by UUID."""
    return _fetch_role_by_id(conn, role_id)


@router.post("", response_model=RoleOut, status_code=status.HTTP_201_CREATED)
def create_role(
    payload: RoleCreate,
    current_user: CurrentUser = Depends(require_permission("roles:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> RoleOut:
    """Create a new custom role."""
    bool_cols = _resolve_create_booleans(payload)
    if not current_user.is_admin:
        for perm_key, col in PERMISSION_COLUMN_MAP.items():
            if bool_cols[col] and perm_key not in current_user.permissions:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot grant permissions you do not hold",
                )

    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "roles", MAX_ROLES, "roles")
            cur.execute(
                """
                INSERT INTO public.roles (
                    code,
                    name,
                    description,
                    is_system,
                    can_manage_users,
                    can_manage_roles,
                    can_manage_asset_types,
                    can_write_assets,
                    can_create_inspections,
                    can_manage_work_orders,
                    can_export_data,
                    can_manage_permits,
                    can_review_permits,
                    can_manage_permit_config,
                    can_process_payments,
                    can_view_audit_logs
                )
                VALUES (%s, %s, %s, false, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    payload.code,
                    payload.name,
                    payload.description.strip(),
                    bool_cols["can_manage_users"],
                    bool_cols["can_manage_roles"],
                    bool_cols["can_manage_asset_types"],
                    bool_cols["can_write_assets"],
                    bool_cols["can_create_inspections"],
                    bool_cols["can_manage_work_orders"],
                    bool_cols["can_export_data"],
                    bool_cols["can_manage_permits"],
                    bool_cols["can_review_permits"],
                    bool_cols["can_manage_permit_config"],
                    bool_cols["can_process_payments"],
                    bool_cols["can_view_audit_logs"],
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_role_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Role code '{payload.code}' already exists",
        ) from exc

    return result


@router.patch("/{role_id}", response_model=RoleOut)
def update_role(
    role_id: UUID,
    payload: RoleUpdate,
    current_user: CurrentUser = Depends(require_permission("roles:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> RoleOut:
    """Update an existing role's metadata or permission flags."""
    existing = _fetch_role_by_id(conn, role_id)
    if existing.is_system and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only System Administrators can modify system roles",
        )

    assignments: list[str] = []
    params: list[Any] = []

    if "code" in payload.model_fields_set and payload.code is not None:
        if existing.is_system and payload.code != existing.code:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot change the code of a system role",
            )
        assignments.append("code = %s")
        params.append(payload.code)

    if "name" in payload.model_fields_set and payload.name is not None:
        assignments.append("name = %s")
        params.append(payload.name)

    if "description" in payload.model_fields_set and payload.description is not None:
        assignments.append("description = %s")
        params.append(payload.description.strip())

    bool_updates: dict[str, bool] = {}
    if "permissions" in payload.model_fields_set and payload.permissions is not None:
        perm_set = set(payload.permissions)
        for perm_key, col in PERMISSION_COLUMN_MAP.items():
            bool_updates[col] = perm_key in perm_set

    for col in PERMISSION_COLUMN_MAP.values():
        if col in payload.model_fields_set:
            val = getattr(payload, col)
            if val is not None:
                bool_updates[col] = bool(val)

    if existing.code == "ADMIN" and any(not val for val in bool_updates.values()):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot revoke permissions from the System Administrator role",
        )

    if not current_user.is_admin:
        for perm_key, col in PERMISSION_COLUMN_MAP.items():
            if bool_updates.get(col) and perm_key not in current_user.permissions:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot grant permissions you do not hold",
                )

    for col, val in bool_updates.items():
        assignments.append(f"{col} = %s")
        params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE public.roles SET {', '.join(assignments)} WHERE id = %s;",
                [*params, role_id],
            )
        result = _fetch_role_by_id(conn, role_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Role code '{payload.code}' already exists",
        ) from exc

    return result


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_role(
    role_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("roles:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete a non-system role if no users are currently assigned to it."""
    existing = _fetch_role_by_id(conn, role_id)
    if existing.is_system:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"System role '{existing.name}' cannot be deleted",
        )
    if existing.user_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot delete '{existing.name}' while assigned to "
                f"{existing.user_count} user(s). Unassign them first."
            ),
        )

    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM public.roles WHERE id = %s;", (role_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete role while users are still assigned to it.",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
