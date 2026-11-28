from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import get_db
from app.schemas import AssetTypeOut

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


@router.get("", response_model=list[AssetTypeOut])
def list_asset_types(
    include_inactive: bool = Query(
        False,
        description="Include archived/inactive asset types alongside active ones.",
    ),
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
    conn: psycopg.Connection = Depends(get_db),
) -> AssetTypeOut:
    """Return a single asset type definition by UUID."""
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
