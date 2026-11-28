from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import get_db
from app.schemas import InspectionListOut, InspectionOut

router = APIRouter(tags=["Inspections"])


@router.get("/api/inspections", response_model=InspectionListOut)
def list_inspections(
    asset_id: UUID | None = Query(None, description="Filter by asset UUID"),
    min_score: int | None = Query(None, ge=1, le=5),
    max_score: int | None = Query(None, ge=1, le=5),
    inspector: str | None = Query(None, description="Case-insensitive inspector name search"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    conn: psycopg.Connection = Depends(get_db),
) -> InspectionListOut:
    """Return a paginated, filterable inspection log joined with asset metadata."""
    clauses: list[str] = []
    params: list[Any] = []

    if asset_id is not None:
        clauses.append("i.asset_id = %s")
        params.append(asset_id)

    if min_score is not None:
        clauses.append("i.condition_score >= %s")
        params.append(min_score)

    if max_score is not None:
        clauses.append("i.condition_score <= %s")
        params.append(max_score)

    if inspector and inspector.strip():
        clauses.append("i.inspector_name ILIKE %s")
        params.append(f"%{inspector.strip()}%")

    where_sql = " AND ".join(clauses) if clauses else "TRUE"

    count_query = f"""
        SELECT COUNT(*)::int AS total
        FROM public.inspections AS i
        WHERE {where_sql};
    """
    list_query = f"""
        SELECT
            i.id,
            i.asset_id,
            a.asset_tag,
            a.name AS asset_name,
            i.inspector_name,
            i.condition_score,
            i.notes,
            i.inspected_at,
            i.created_at
        FROM public.inspections AS i
        JOIN gis.assets AS a
            ON a.id = i.asset_id
        WHERE {where_sql}
        ORDER BY i.inspected_at DESC, i.created_at DESC
        LIMIT %s OFFSET %s;
    """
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
    conn: psycopg.Connection = Depends(get_db),
) -> list[InspectionOut]:
    """Return full inspection history for a single asset."""
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, asset_tag, name FROM gis.assets WHERE id = %s;",
            (asset_id,),
        )
        asset_row = cur.fetchone()
        if asset_row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Asset not found",
            )

        cur.execute(
            """
            SELECT
                id,
                asset_id,
                inspector_name,
                condition_score,
                notes,
                inspected_at,
                created_at
            FROM public.inspections
            WHERE asset_id = %s
            ORDER BY inspected_at DESC, created_at DESC;
            """,
            (asset_id,),
        )
        rows = cur.fetchall()

    return [
        InspectionOut(
            **row,
            asset_tag=asset_row["asset_tag"],
            asset_name=asset_row["name"],
        )
        for row in rows
    ]
