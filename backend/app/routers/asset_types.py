from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from psycopg.types.json import Jsonb

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import MAX_ASSET_TYPES, enforce_row_limit
from app.schemas import AssetTypeCreate, AssetTypeOut, AssetTypeUpdate

router = APIRouter(prefix="/api/asset-types", tags=["Asset Types"])

_ASSET_TYPE_SELECT = """
    SELECT
        at.id,
        at.code,
        at.label,
        at.description,
        at.geometry_type,
        at.color,
        at.field_schema,
        at.is_active,
        at.created_at,
        at.updated_at,
        COUNT(a.id)::int AS asset_count
    FROM gis.asset_types AS at
    LEFT JOIN gis.assets AS a
        ON a.asset_type_id = at.id
"""


def _fetch_asset_type_by_id(
    conn: psycopg.Connection,
    type_id: UUID,
) -> AssetTypeOut:
    query = (
        _ASSET_TYPE_SELECT
        + """
        WHERE at.id = %s
        GROUP BY at.id;
        """
    )
    with conn.cursor() as cur:
        cur.execute(query, (type_id,))
        row = cur.fetchone()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset type not found",
        )
    return AssetTypeOut.model_validate(row)


@router.get("", response_model=list[AssetTypeOut])
def list_asset_types(
    include_inactive: bool = Query(
        False,
        description="Include archived/inactive asset types alongside active ones.",
    ),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[AssetTypeOut]:
    """Return Supervisor-defined asset types with live asset counts."""
    query = (
        _ASSET_TYPE_SELECT
        + """
        WHERE (%s OR at.is_active = true)
        GROUP BY at.id
        ORDER BY at.label ASC;
        """
    )
    with conn.cursor() as cur:
        cur.execute(query, (include_inactive,))
        rows = cur.fetchall()
    return [AssetTypeOut.model_validate(row) for row in rows]


@router.get("/{type_id}", response_model=AssetTypeOut)
def get_asset_type(
    type_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetTypeOut:
    """Return a single asset type definition by UUID."""
    return _fetch_asset_type_by_id(conn, type_id)


@router.post("", response_model=AssetTypeOut, status_code=status.HTTP_201_CREATED)
def create_asset_type(
    payload: AssetTypeCreate,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetTypeOut:
    """Create a new Supervisor-defined asset type."""
    description = (
        payload.description.strip()
        if payload.description and payload.description.strip()
        else None
    )
    field_schema_data = [item.model_dump() for item in payload.field_schema]

    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "asset_types", MAX_ASSET_TYPES, "asset types")
            cur.execute(
                """
                INSERT INTO gis.asset_types (
                    code,
                    label,
                    description,
                    geometry_type,
                    color,
                    field_schema,
                    is_active
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    payload.code,
                    payload.label,
                    description,
                    payload.geometry_type,
                    payload.color,
                    Jsonb(field_schema_data),
                    payload.is_active,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_asset_type_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Asset type code '{payload.code}' already exists",
        ) from exc

    return result


@router.patch("/{type_id}", response_model=AssetTypeOut)
def update_asset_type(
    type_id: UUID,
    payload: AssetTypeUpdate,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetTypeOut:
    """Update an existing asset type's metadata, color, active status, or field schema."""
    existing = _fetch_asset_type_by_id(conn, type_id)

    assignments: list[str] = []
    params: list[Any] = []

    if "code" in payload.model_fields_set and payload.code is not None:
        assignments.append("code = %s")
        params.append(payload.code)

    if "label" in payload.model_fields_set and payload.label is not None:
        assignments.append("label = %s")
        params.append(payload.label)

    if "description" in payload.model_fields_set:
        desc = (
            payload.description.strip()
            if payload.description and payload.description.strip()
            else None
        )
        assignments.append("description = %s")
        params.append(desc)

    if (
        "geometry_type" in payload.model_fields_set
        and payload.geometry_type is not None
    ):
        assignments.append("geometry_type = %s")
        params.append(payload.geometry_type)

    if "color" in payload.model_fields_set and payload.color is not None:
        assignments.append("color = %s")
        params.append(payload.color)

    if (
        "field_schema" in payload.model_fields_set
        and payload.field_schema is not None
    ):
        assignments.append("field_schema = %s")
        params.append(Jsonb([item.model_dump() for item in payload.field_schema]))

    if "is_active" in payload.model_fields_set and payload.is_active is not None:
        assignments.append("is_active = %s")
        params.append(payload.is_active)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE gis.asset_types SET {', '.join(assignments)} WHERE id = %s;",
                [*params, type_id],
            )
        result = _fetch_asset_type_by_id(conn, type_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Asset type code '{payload.code}' already exists",
        ) from exc

    return result


@router.delete("/{type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_asset_type(
    type_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("asset_types:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete an asset type if no spatial assets currently reference it."""
    existing = _fetch_asset_type_by_id(conn, type_id)
    if existing.asset_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot delete '{existing.label}' because {existing.asset_count} "
                "asset(s) still reference it. Archive it instead."
            ),
        )

    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM gis.asset_types WHERE id = %s;", (type_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete asset type while assets still reference it.",
        ) from exc

    return Response(status_code=status.HTTP_204_NO_CONTENT)
