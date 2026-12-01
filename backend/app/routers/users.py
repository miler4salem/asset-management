from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import CurrentUser, hash_password, require_permission
from app.db import get_db
from app.guardrails import MAX_USERS, enforce_row_limit
from app.schemas import UserCreate, UserOut, UserRoleAssignment, UserUpdate

router = APIRouter(prefix="/api/users", tags=["Users"])

_USER_SELECT = """
    SELECT
        u.id,
        u.full_name,
        u.email,
        u.is_active,
        u.created_at,
        u.updated_at,
        COALESCE(
            ARRAY_AGG(r.id ORDER BY r.name ASC) FILTER (WHERE r.id IS NOT NULL),
            ARRAY[]::uuid[]
        ) AS role_ids,
        COALESCE(
            JSON_AGG(
                JSON_BUILD_OBJECT(
                    'id', r.id,
                    'code', r.code,
                    'name', r.name
                )
                ORDER BY r.name ASC
            ) FILTER (WHERE r.id IS NOT NULL),
            '[]'::json
        ) AS roles
    FROM public.users AS u
    LEFT JOIN public.user_roles AS ur
        ON ur.user_id = u.id
    LEFT JOIN public.roles AS r
        ON r.id = ur.role_id
"""


def _fetch_user_by_id(conn: psycopg.Connection, user_id: UUID) -> UserOut:
    query = _USER_SELECT + " WHERE u.id = %s GROUP BY u.id;"
    with conn.cursor() as cur:
        cur.execute(query, (user_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )
    return UserOut.model_validate(row)


def _target_is_admin(user: UserOut) -> bool:
    return any(role.code == "ADMIN" for role in user.roles)


def _validate_and_sync_user_roles(
    cur: psycopg.Cursor[Any],
    user_id: UUID,
    role_ids: list[UUID],
    *,
    current_user: CurrentUser,
) -> None:
    unique_role_ids = list(dict.fromkeys(role_ids))
    found_by_id: dict[UUID, str] = {}
    if unique_role_ids:
        cur.execute(
            "SELECT id, code FROM public.roles WHERE id = ANY(%s);",
            (unique_role_ids,),
        )
        found_by_id = {row["id"]: row["code"] for row in cur.fetchall()}
        missing = [str(rid) for rid in unique_role_ids if rid not in found_by_id]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown role_id(s): {', '.join(missing)}",
            )

    assigned_codes = {found_by_id[rid] for rid in unique_role_ids}
    if "ADMIN" in assigned_codes and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only System Administrators can assign the System Administrator role",
        )
    if (
        user_id == current_user.id
        and current_user.is_admin
        and "ADMIN" not in assigned_codes
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the System Administrator role from your own account",
        )

    cur.execute("DELETE FROM public.user_roles WHERE user_id = %s;", (user_id,))
    for rid in unique_role_ids:
        cur.execute(
            "INSERT INTO public.user_roles (user_id, role_id) VALUES (%s, %s);",
            (user_id, rid),
        )


@router.get("", response_model=list[UserOut])
def list_users(
    include_inactive: bool = Query(True, description="Include inactive user accounts"),
    role_id: UUID | None = Query(None, description="Filter to users holding this role UUID"),
    search: str | None = Query(None, description="Search by name or email"),
    _current_user: CurrentUser = Depends(require_permission("users:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> list[UserOut]:
    """List users along with all assigned roles."""
    clauses: list[str] = []
    params: list[Any] = []

    if not include_inactive:
        clauses.append("u.is_active = true")

    if role_id is not None:
        clauses.append(
            "EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = u.id AND x.role_id = %s)"
        )
        params.append(role_id)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        clauses.append("(u.full_name ILIKE %s OR u.email ILIKE %s)")
        params.extend([pattern, pattern])

    where_sql = " AND ".join(clauses) if clauses else "TRUE"
    query = (
        _USER_SELECT
        + f"""
        WHERE {where_sql}
        GROUP BY u.id
        ORDER BY u.full_name ASC;
        """
    )

    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [UserOut.model_validate(row) for row in rows]


@router.get("/{user_id}", response_model=UserOut)
def get_user(
    user_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("users:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> UserOut:
    """Return a single user and their assigned roles."""
    return _fetch_user_by_id(conn, user_id)


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    current_user: CurrentUser = Depends(require_permission("users:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> UserOut:
    """Create a user account and assign initial roles."""
    pw_hash = hash_password(payload.password) if payload.password else None
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "users", MAX_USERS, "users")
            cur.execute(
                """
                INSERT INTO public.users (full_name, email, is_active, password_hash)
                VALUES (%s, %s, %s, %s)
                RETURNING id;
                """,
                (payload.full_name, payload.email, payload.is_active, pw_hash),
            )
            inserted = cur.fetchone()
            user_id = inserted["id"]
            _validate_and_sync_user_roles(
                cur, user_id, payload.role_ids, current_user=current_user
            )
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A user with email '{payload.email}' already exists",
        ) from exc

    return _fetch_user_by_id(conn, user_id)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: UUID,
    payload: UserUpdate,
    current_user: CurrentUser = Depends(require_permission("users:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> UserOut:
    """Update user profile fields and optionally replace their assigned roles."""
    existing = _fetch_user_by_id(conn, user_id)
    if _target_is_admin(existing) and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only System Administrators can modify System Administrator accounts",
        )
    if (
        user_id == current_user.id
        and "is_active" in payload.model_fields_set
        and payload.is_active is False
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot deactivate your own active account",
        )

    assignments: list[str] = []
    params: list[Any] = []

    if "full_name" in payload.model_fields_set and payload.full_name is not None:
        assignments.append("full_name = %s")
        params.append(payload.full_name)

    if "email" in payload.model_fields_set and payload.email is not None:
        assignments.append("email = %s")
        params.append(payload.email)

    if "is_active" in payload.model_fields_set and payload.is_active is not None:
        assignments.append("is_active = %s")
        params.append(payload.is_active)

    if "password" in payload.model_fields_set and payload.password is not None:
        assignments.append("password_hash = %s")
        params.append(hash_password(payload.password))

    roles_updated = (
        "role_ids" in payload.model_fields_set and payload.role_ids is not None
    )

    if not assignments and not roles_updated:
        return existing

    try:
        with conn.cursor() as cur:
            if assignments:
                cur.execute(
                    f"UPDATE public.users SET {', '.join(assignments)} WHERE id = %s;",
                    [*params, user_id],
                )
            elif roles_updated:
                cur.execute(
                    "UPDATE public.users SET updated_at = now() WHERE id = %s;",
                    (user_id,),
                )

            if roles_updated and payload.role_ids is not None:
                _validate_and_sync_user_roles(
                    cur, user_id, payload.role_ids, current_user=current_user
                )
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A user with email '{payload.email}' already exists",
        ) from exc

    return _fetch_user_by_id(conn, user_id)


@router.put("/{user_id}/roles", response_model=UserOut)
def assign_user_roles(
    user_id: UUID,
    payload: UserRoleAssignment,
    current_user: CurrentUser = Depends(require_permission("users:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> UserOut:
    """Replace the set of roles assigned to a user."""
    existing = _fetch_user_by_id(conn, user_id)
    if _target_is_admin(existing) and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only System Administrators can modify System Administrator accounts",
        )

    try:
        with conn.cursor() as cur:
            _validate_and_sync_user_roles(
                cur, user_id, payload.role_ids, current_user=current_user
            )
            cur.execute(
                "UPDATE public.users SET updated_at = now() WHERE id = %s;",
                (user_id,),
            )
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise

    return _fetch_user_by_id(conn, user_id)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: UUID,
    current_user: CurrentUser = Depends(require_permission("users:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete a user account (cascading their user_roles rows)."""
    if user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete your own active account",
        )
    existing = _fetch_user_by_id(conn, user_id)
    if _target_is_admin(existing) and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only System Administrators can delete System Administrator accounts",
        )
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM public.users WHERE id = %s RETURNING id;",
            (user_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
