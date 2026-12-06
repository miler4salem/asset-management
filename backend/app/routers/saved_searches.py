from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from psycopg.types.json import Jsonb

from app.auth import CurrentUser, get_current_user
from app.dashboard_schemas import (
    SavedSearchCreate,
    SavedSearchModuleLiteral,
    SavedSearchOut,
    SavedSearchUpdate,
)
from app.db import get_db
from app.guardrails import MAX_SAVED_SEARCHES, enforce_row_limit

router = APIRouter(prefix="/api/saved-searches", tags=["Saved Searches"])

_SAVED_SEARCH_SELECT = """
    SELECT
        id,
        domain_id,
        module,
        entity_type,
        name,
        description,
        filter_config,
        is_shared,
        created_by,
        show_on_dashboard,
        sort_order,
        created_at,
        updated_at
    FROM public.saved_searches
"""


def _can_manage_shared(user: CurrentUser) -> bool:
    return (
        user.is_admin
        or "asset_types:manage" in user.permissions
        or "permits:config" in user.permissions
    )


def _fetch_saved_search_by_id(
    conn: psycopg.Connection, search_id: UUID
) -> SavedSearchOut:
    with conn.cursor() as cur:
        cur.execute(_SAVED_SEARCH_SELECT + " WHERE id = %s;", (search_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Saved search not found",
        )
    return SavedSearchOut.model_validate(row)


@router.get("", response_model=list[SavedSearchOut])
def list_saved_searches(
    module: SavedSearchModuleLiteral | None = Query(None),
    show_on_dashboard: bool | None = Query(None),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[SavedSearchOut]:
    """List shared and personal saved searches in the active department domain."""
    clauses: list[str] = []
    params: list[Any] = []
    if module is not None:
        clauses.append("module = %s")
        params.append(module)
    if show_on_dashboard is not None:
        clauses.append("show_on_dashboard = %s")
        params.append(show_on_dashboard)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with conn.cursor() as cur:
        cur.execute(
            _SAVED_SEARCH_SELECT
            + f" {where_sql} ORDER BY sort_order ASC, is_shared DESC, name ASC;",
            params,
        )
        rows = cur.fetchall()
    return [SavedSearchOut.model_validate(row) for row in rows]


@router.get("/{search_id}", response_model=SavedSearchOut)
def get_saved_search(
    search_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> SavedSearchOut:
    return _fetch_saved_search_by_id(conn, search_id)


@router.post("", response_model=SavedSearchOut, status_code=status.HTTP_201_CREATED)
def create_saved_search(
    payload: SavedSearchCreate,
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> SavedSearchOut:
    if payload.is_shared and not _can_manage_shared(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only supervisors or administrators can create shared department queues",
        )

    filter_json = payload.filter_config.model_dump(mode="json", exclude_none=True)
    with conn.cursor() as cur:
        enforce_row_limit(cur, "saved_searches", MAX_SAVED_SEARCHES, "saved searches")
        cur.execute(
            """
            INSERT INTO public.saved_searches (
                module,
                entity_type,
                name,
                description,
                filter_config,
                is_shared,
                created_by,
                show_on_dashboard,
                sort_order
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id;
            """,
            (
                payload.module,
                payload.entity_type,
                payload.name,
                payload.description,
                Jsonb(filter_json),
                payload.is_shared,
                current_user.id,
                payload.show_on_dashboard,
                payload.sort_order,
            ),
        )
        inserted = cur.fetchone()
    result = _fetch_saved_search_by_id(conn, inserted["id"])
    conn.commit()
    return result


@router.patch("/{search_id}", response_model=SavedSearchOut)
def update_saved_search(
    search_id: UUID,
    payload: SavedSearchUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> SavedSearchOut:
    existing = _fetch_saved_search_by_id(conn, search_id)
    if existing.is_shared and not _can_manage_shared(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only supervisors or administrators can update shared department queues",
        )
    if not existing.is_shared and existing.created_by != current_user.id and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only modify your own saved searches",
        )
    if payload.is_shared is True and not _can_manage_shared(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only supervisors or administrators can publish shared queues",
        )

    assignments: list[str] = []
    params: list[Any] = []
    if "name" in payload.model_fields_set and payload.name is not None:
        assignments.append("name = %s")
        params.append(payload.name)
    if "description" in payload.model_fields_set:
        assignments.append("description = %s")
        params.append(payload.description)
    if "filter_config" in payload.model_fields_set and payload.filter_config is not None:
        assignments.append("filter_config = %s")
        params.append(
            Jsonb(payload.filter_config.model_dump(mode="json", exclude_none=True))
        )
    if "is_shared" in payload.model_fields_set and payload.is_shared is not None:
        assignments.append("is_shared = %s")
        params.append(payload.is_shared)
    if (
        "show_on_dashboard" in payload.model_fields_set
        and payload.show_on_dashboard is not None
    ):
        assignments.append("show_on_dashboard = %s")
        params.append(payload.show_on_dashboard)
    if "sort_order" in payload.model_fields_set and payload.sort_order is not None:
        assignments.append("sort_order = %s")
        params.append(payload.sort_order)

    if not assignments:
        return existing

    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE public.saved_searches SET {', '.join(assignments)} WHERE id = %s;",
            [*params, search_id],
        )
    result = _fetch_saved_search_by_id(conn, search_id)
    conn.commit()
    return result


@router.delete("/{search_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_saved_search(
    search_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    existing = _fetch_saved_search_by_id(conn, search_id)
    if existing.is_shared and not _can_manage_shared(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only supervisors or administrators can delete shared department queues",
        )
    if not existing.is_shared and existing.created_by != current_user.id and not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own saved searches",
        )

    with conn.cursor() as cur:
        cur.execute("DELETE FROM public.saved_searches WHERE id = %s;", (search_id,))
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
