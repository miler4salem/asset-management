import csv
import io
import json
import re
from typing import Any, Literal
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from psycopg.types.json import Jsonb

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import MAX_ASSETS, enforce_row_limit
from app.schemas import (
    AssetCreate,
    AssetDetailOut,
    AssetListOut,
    AssetLookupOut,
    AssetStatusLiteral,
    AssetSummaryOut,
    AssetTypeOut,
    AssetUpdate,
    InspectionOut,
    WorkOrderOut,
)

router = APIRouter(prefix="/api/assets", tags=["Assets"])

_ASSET_COUNTS_JOIN = """
    FROM gis.assets AS a
    JOIN gis.asset_types AS at
        ON at.id = a.asset_type_id
    LEFT JOIN (
        SELECT asset_id, COUNT(*)::int AS inspection_count
        FROM public.inspections
        GROUP BY asset_id
    ) AS ic ON ic.asset_id = a.id
    LEFT JOIN (
        SELECT asset_id, COUNT(*)::int AS open_work_order_count
        FROM public.work_orders
        WHERE asset_id IS NOT NULL
          AND status IN ('open', 'in_progress')
        GROUP BY asset_id
    ) AS woc ON woc.asset_id = a.id
"""


def _parse_bbox(bbox: str) -> tuple[float, float, float, float]:
    """Parse and validate a `minx,miny,maxx,maxy` WGS84 bounding box string."""
    parts = [part.strip() for part in bbox.split(",")]
    if len(parts) != 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox must have 4 comma-separated coordinates: minx,miny,maxx,maxy",
        )
    try:
        minx, miny, maxx, maxy = (float(part) for part in parts)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox coordinates must be valid numbers",
        ) from exc

    if not (-180.0 <= minx < maxx <= 180.0 and -90.0 <= miny < maxy <= 90.0):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="bbox coordinates must satisfy -180<=minx<maxx<=180 and -90<=miny<maxy<=90",
        )
    return minx, miny, maxx, maxy


def _build_asset_filters(
    *,
    bbox: str | None = None,
    type_code: str | None = None,
    asset_type_id: UUID | None = None,
    asset_status: AssetStatusLiteral | None = None,
    min_condition: int | None = None,
    max_condition: int | None = None,
    search: str | None = None,
) -> tuple[str, list[Any]]:
    """Build parameterized SQL WHERE clauses for asset queries."""
    clauses: list[str] = []
    params: list[Any] = []

    if bbox:
        minx, miny, maxx, maxy = _parse_bbox(bbox)
        clauses.append(
            "extensions.ST_Intersects(a.geom, extensions.ST_MakeEnvelope(%s, %s, %s, %s, 4326))"
        )
        params.extend([minx, miny, maxx, maxy])

    if type_code and type_code.strip():
        clauses.append("UPPER(at.code) = UPPER(%s)")
        params.append(type_code.strip())

    if asset_type_id is not None:
        clauses.append("a.asset_type_id = %s")
        params.append(asset_type_id)

    if asset_status is not None:
        clauses.append("a.status = %s")
        params.append(asset_status)

    if min_condition is not None:
        clauses.append("a.condition_score >= %s")
        params.append(min_condition)

    if max_condition is not None:
        clauses.append("a.condition_score <= %s")
        params.append(max_condition)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        clauses.append("(a.asset_tag ILIKE %s OR a.name ILIKE %s)")
        params.extend([pattern, pattern])

    where_sql = " AND ".join(clauses) if clauses else "TRUE"
    return where_sql, params


def _row_to_geojson_feature(row: dict[str, Any]) -> dict[str, Any]:
    """Convert a database asset row with `geometry` into a GeoJSON Feature."""
    properties: dict[str, Any] = {
        "id": str(row["id"]),
        "asset_tag": row["asset_tag"],
        "name": row["name"],
        "asset_type_id": str(row["asset_type_id"]),
        "asset_type_code": row["asset_type_code"],
        "asset_type_label": row["asset_type_label"],
        "asset_type_color": row["asset_type_color"],
        "status": row["status"],
        "condition_score": row["condition_score"],
        "install_date": row["install_date"].isoformat() if row["install_date"] else None,
        "attributes": row["attributes"],
        "inspection_count": row["inspection_count"],
        "open_work_order_count": row["open_work_order_count"],
        "updated_at": row["updated_at"].isoformat(),
    }
    if "distance_m" in row and row["distance_m"] is not None:
        properties["distance_m"] = row["distance_m"]

    return {
        "type": "Feature",
        "id": str(row["id"]),
        "geometry": row["geometry"],
        "properties": properties,
    }


def _fetch_asset_detail(
    conn: psycopg.Connection,
    asset_id: UUID,
) -> AssetDetailOut:
    """Fetch complete asset detail including type schema, inspections, and work orders."""
    asset_query = """
        SELECT
            a.id,
            a.asset_tag,
            a.name,
            a.status,
            a.condition_score,
            a.install_date,
            a.attributes,
            extensions.ST_X(a.geom)::float AS longitude,
            extensions.ST_Y(a.geom)::float AS latitude,
            extensions.ST_AsGeoJSON(a.geom)::json AS geometry,
            a.created_at,
            a.updated_at,
            at.id AS type_id,
            at.code AS type_code,
            at.label AS type_label,
            at.description AS type_description,
            at.geometry_type AS type_geometry_type,
            at.color AS type_color,
            at.field_schema AS type_field_schema,
            at.is_active AS type_is_active,
            at.created_at AS type_created_at,
            at.updated_at AS type_updated_at,
            (
                SELECT COUNT(*)::int
                FROM gis.assets AS ca
                WHERE ca.asset_type_id = at.id
            ) AS type_asset_count
        FROM gis.assets AS a
        JOIN gis.asset_types AS at
            ON at.id = a.asset_type_id
        WHERE a.id = %s;
    """
    inspections_query = """
        SELECT
            i.id,
            i.asset_id,
            i.inspector_name,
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
        LEFT JOIN public.inspection_result_codes AS rc
            ON rc.id = i.result_code_id
        LEFT JOIN public.maintenance_schedules AS ms
            ON ms.id = i.schedule_id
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
    work_orders_query = """
        SELECT
            w.id,
            w.asset_id,
            w.inspection_id,
            w.schedule_id,
            ms.name AS schedule_name,
            w.title,
            w.description,
            w.priority,
            w.status,
            w.estimated_cost::float AS estimated_cost,
            w.due_date,
            (w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress')) AS is_overdue,
            w.completed_at,
            w.created_at,
            w.updated_at
        FROM public.work_orders AS w
        LEFT JOIN public.maintenance_schedules AS ms
            ON ms.id = w.schedule_id
        WHERE w.asset_id = %s
        ORDER BY
            CASE w.status
                WHEN 'open' THEN 1
                WHEN 'in_progress' THEN 2
                WHEN 'completed' THEN 3
                ELSE 4
            END,
            w.due_date ASC NULLS LAST,
            w.created_at DESC;
    """
    with conn.cursor() as cur:
        cur.execute(asset_query, (asset_id,))
        asset_row = cur.fetchone()
        if asset_row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Asset not found",
            )

        cur.execute(inspections_query, (asset_id,))
        inspection_rows = cur.fetchall()

        cur.execute(work_orders_query, (asset_id,))
        work_order_rows = cur.fetchall()

    asset_type = AssetTypeOut(
        id=asset_row["type_id"],
        code=asset_row["type_code"],
        label=asset_row["type_label"],
        description=asset_row["type_description"],
        geometry_type=asset_row["type_geometry_type"],
        color=asset_row["type_color"],
        field_schema=asset_row["type_field_schema"],
        is_active=asset_row["type_is_active"],
        asset_count=asset_row["type_asset_count"],
        created_at=asset_row["type_created_at"],
        updated_at=asset_row["type_updated_at"],
    )

    inspections = [
        InspectionOut(
            **row,
            asset_tag=asset_row["asset_tag"],
            asset_name=asset_row["name"],
        )
        for row in inspection_rows
    ]
    work_orders = [
        WorkOrderOut(
            **row,
            asset_tag=asset_row["asset_tag"],
            asset_name=asset_row["name"],
            asset_type_code=asset_row["type_code"],
            asset_type_label=asset_row["type_label"],
        )
        for row in work_order_rows
    ]

    return AssetDetailOut(
        id=asset_row["id"],
        asset_tag=asset_row["asset_tag"],
        name=asset_row["name"],
        status=asset_row["status"],
        condition_score=asset_row["condition_score"],
        install_date=asset_row["install_date"],
        attributes=asset_row["attributes"],
        longitude=asset_row["longitude"],
        latitude=asset_row["latitude"],
        geometry=asset_row["geometry"],
        asset_type=asset_type,
        inspections=inspections,
        work_orders=work_orders,
        created_at=asset_row["created_at"],
        updated_at=asset_row["updated_at"],
    )


def _generate_next_asset_tag(
    cur: psycopg.Cursor[Any],
    _asset_type_id: UUID,
    type_code: str,
) -> str:
    """Generate a unique `<PREFIX>-<NNNN>` tag backed by `gis.asset_tag_seq`."""
    alnum = re.sub(r"[^A-Z0-9]", "", type_code.upper()) or "AST"
    prefix = alnum[:4]
    while True:
        cur.execute("SELECT nextval('gis.asset_tag_seq')::bigint AS seq;")
        row = cur.fetchone()
        seq = int(row["seq"]) if row else 1
        candidate = f"{prefix}-{seq:04d}"
        cur.execute(
            "SELECT 1 FROM gis.assets WHERE asset_tag = %s;",
            (candidate,),
        )
        if cur.fetchone() is None:
            return candidate


@router.get("/lookup", response_model=list[AssetLookupOut])
def lookup_assets(
    search: str | None = Query(None, max_length=120),
    limit: int = Query(250, ge=1, le=500),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[AssetLookupOut]:
    """Return lightweight asset ID/tag/name pairs for dropdowns and pickers."""
    clauses: list[str] = []
    params: list[Any] = []
    if search and search.strip():
        pat = f"%{search.strip()}%"
        clauses.append("(a.asset_tag ILIKE %s OR a.name ILIKE %s)")
        params.extend([pat, pat])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT
                a.id,
                a.asset_tag,
                a.name,
                at.code AS asset_type_code,
                at.label AS asset_type_label
            FROM gis.assets AS a
            JOIN gis.asset_types AS at
                ON at.id = a.asset_type_id
            {where_sql}
            ORDER BY a.asset_tag ASC
            LIMIT %s;
            """,
            [*params, limit],
        )
        rows = cur.fetchall()
    return [AssetLookupOut.model_validate(row) for row in rows]


@router.get("/geojson")
def list_assets_geojson(
    bbox: str | None = Query(None, description="Bounding box: minx,miny,maxx,maxy (EPSG:4326)"),
    type: str | None = Query(None, description="Filter by asset type code (e.g. HYDRANT)"),
    asset_type_id: UUID | None = Query(None, description="Filter by asset type UUID"),
    status_filter: AssetStatusLiteral | None = Query(None, alias="status", description="Filter by asset status"),
    min_condition: int | None = Query(None, ge=1, le=5),
    max_condition: int | None = Query(None, ge=1, le=5),
    search: str | None = Query(None, description="Case-insensitive match on asset_tag or name"),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> dict[str, Any]:
    """Return filtered assets as a GeoJSON FeatureCollection for MapLibre GL JS."""
    where_sql, params = _build_asset_filters(
        bbox=bbox,
        type_code=type,
        asset_type_id=asset_type_id,
        asset_status=status_filter,
        min_condition=min_condition,
        max_condition=max_condition,
        search=search,
    )
    query = f"""
        SELECT
            a.id,
            a.asset_tag,
            a.name,
            a.asset_type_id,
            at.code AS asset_type_code,
            at.label AS asset_type_label,
            at.color AS asset_type_color,
            a.status,
            a.condition_score,
            a.install_date,
            a.attributes,
            COALESCE(ic.inspection_count, 0)::int AS inspection_count,
            COALESCE(woc.open_work_order_count, 0)::int AS open_work_order_count,
            a.updated_at,
            extensions.ST_AsGeoJSON(a.geom)::json AS geometry
        {_ASSET_COUNTS_JOIN}
        WHERE {where_sql}
        ORDER BY a.asset_tag ASC;
    """
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()

    return {
        "type": "FeatureCollection",
        "features": [_row_to_geojson_feature(row) for row in rows],
    }


@router.get("/nearby")
def list_nearby_assets(
    lon: float = Query(..., ge=-180.0, le=180.0, description="Reference longitude (EPSG:4326)"),
    lat: float = Query(..., ge=-90.0, le=90.0, description="Reference latitude (EPSG:4326)"),
    radius_m: float = Query(250.0, gt=0.0, le=50000.0, description="Search radius in meters"),
    type: str | None = Query(None, description="Filter by asset type code"),
    status_filter: AssetStatusLiteral | None = Query(None, alias="status", description="Filter by asset status"),
    limit: int = Query(50, ge=1, le=200),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> dict[str, Any]:
    """Return assets within `radius_m` meters of `(lon, lat)` sorted by distance."""
    where_sql, filter_params = _build_asset_filters(
        type_code=type,
        asset_status=status_filter,
    )
    query = f"""
        SELECT
            a.id,
            a.asset_tag,
            a.name,
            a.asset_type_id,
            at.code AS asset_type_code,
            at.label AS asset_type_label,
            at.color AS asset_type_color,
            a.status,
            a.condition_score,
            a.install_date,
            a.attributes,
            COALESCE(ic.inspection_count, 0)::int AS inspection_count,
            COALESCE(woc.open_work_order_count, 0)::int AS open_work_order_count,
            a.updated_at,
            extensions.ST_AsGeoJSON(a.geom)::json AS geometry,
            ROUND(
                extensions.ST_Distance(
                    a.geom::extensions.geography,
                    extensions.ST_SetSRID(extensions.ST_MakePoint(%s, %s), 4326)::extensions.geography
                )::numeric,
                2
            )::float AS distance_m
        {_ASSET_COUNTS_JOIN}
        WHERE {where_sql}
          AND extensions.ST_DWithin(
              a.geom::extensions.geography,
              extensions.ST_SetSRID(extensions.ST_MakePoint(%s, %s), 4326)::extensions.geography,
              %s
          )
        ORDER BY distance_m ASC, a.asset_tag ASC
        LIMIT %s;
    """
    params = [lon, lat, *filter_params, lon, lat, radius_m, limit]
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()

    return {
        "type": "FeatureCollection",
        "features": [_row_to_geojson_feature(row) for row in rows],
    }


@router.get("/export")
def export_assets(
    format: Literal["geojson", "csv"] = Query("geojson", description="Export format: geojson or csv"),
    bbox: str | None = Query(None, description="Bounding box: minx,miny,maxx,maxy (EPSG:4326)"),
    type: str | None = Query(None, description="Filter by asset type code"),
    asset_type_id: UUID | None = Query(None, description="Filter by asset type UUID"),
    status_filter: AssetStatusLiteral | None = Query(None, alias="status", description="Filter by asset status"),
    min_condition: int | None = Query(None, ge=1, le=5),
    max_condition: int | None = Query(None, ge=1, le=5),
    search: str | None = Query(None, description="Case-insensitive match on asset_tag or name"),
    _current_user: CurrentUser = Depends(require_permission("data:export")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Download filtered assets as GeoJSON or CSV."""
    where_sql, params = _build_asset_filters(
        bbox=bbox,
        type_code=type,
        asset_type_id=asset_type_id,
        asset_status=status_filter,
        min_condition=min_condition,
        max_condition=max_condition,
        search=search,
    )
    geom_select = (
        "extensions.ST_AsGeoJSON(a.geom)::json AS geometry"
        if format == "geojson"
        else (
            "extensions.ST_X(a.geom)::float AS longitude,\n"
            "            extensions.ST_Y(a.geom)::float AS latitude"
        )
    )
    query = f"""
        SELECT
            a.id,
            a.asset_tag,
            a.name,
            a.asset_type_id,
            at.code AS asset_type_code,
            at.label AS asset_type_label,
            at.color AS asset_type_color,
            a.status,
            a.condition_score,
            a.install_date,
            a.attributes,
            {geom_select},
            COALESCE(ic.inspection_count, 0)::int AS inspection_count,
            COALESCE(woc.open_work_order_count, 0)::int AS open_work_order_count,
            a.updated_at
        {_ASSET_COUNTS_JOIN}
        WHERE {where_sql}
        ORDER BY a.asset_tag ASC;
    """
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()

    if format == "geojson":
        payload = {
            "type": "FeatureCollection",
            "features": [_row_to_geojson_feature(row) for row in rows],
        }
        return Response(
            content=json.dumps(payload),
            media_type="application/geo+json",
            headers={"Content-Disposition": 'attachment; filename="roanoke_assets.geojson"'},
        )

    output = io.StringIO()
    fieldnames = [
        "id",
        "asset_tag",
        "name",
        "asset_type_code",
        "asset_type_label",
        "status",
        "condition_score",
        "install_date",
        "longitude",
        "latitude",
        "attributes_json",
        "inspection_count",
        "open_work_order_count",
        "updated_at",
    ]
    writer = csv.DictWriter(output, fieldnames=fieldnames)
    writer.writeheader()
    for row in rows:
        writer.writerow(
            {
                "id": str(row["id"]),
                "asset_tag": row["asset_tag"],
                "name": row["name"],
                "asset_type_code": row["asset_type_code"],
                "asset_type_label": row["asset_type_label"],
                "status": row["status"],
                "condition_score": row["condition_score"] if row["condition_score"] is not None else "",
                "install_date": row["install_date"].isoformat() if row["install_date"] else "",
                "longitude": row["longitude"],
                "latitude": row["latitude"],
                "attributes_json": json.dumps(row["attributes"]),
                "inspection_count": row["inspection_count"],
                "open_work_order_count": row["open_work_order_count"],
                "updated_at": row["updated_at"].isoformat(),
            }
        )

    return Response(
        content=output.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="roanoke_assets.csv"'},
    )


@router.get("", response_model=AssetListOut)
def list_assets(
    bbox: str | None = Query(None, description="Bounding box: minx,miny,maxx,maxy (EPSG:4326)"),
    type: str | None = Query(None, description="Filter by asset type code"),
    asset_type_id: UUID | None = Query(None, description="Filter by asset type UUID"),
    status_filter: AssetStatusLiteral | None = Query(None, alias="status", description="Filter by asset status"),
    min_condition: int | None = Query(None, ge=1, le=5),
    max_condition: int | None = Query(None, ge=1, le=5),
    search: str | None = Query(None, description="Case-insensitive match on asset_tag or name"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetListOut:
    """Return a paginated, tabular list of filtered assets."""
    where_sql, params = _build_asset_filters(
        bbox=bbox,
        type_code=type,
        asset_type_id=asset_type_id,
        asset_status=status_filter,
        min_condition=min_condition,
        max_condition=max_condition,
        search=search,
    )
    count_query = f"""
        SELECT COUNT(*)::int AS total
        FROM gis.assets AS a
        JOIN gis.asset_types AS at
            ON at.id = a.asset_type_id
        WHERE {where_sql};
    """
    list_query = f"""
        SELECT
            a.id,
            a.asset_tag,
            a.asset_type_id,
            at.code AS asset_type_code,
            at.label AS asset_type_label,
            at.color AS asset_type_color,
            a.name,
            a.status,
            a.condition_score,
            a.install_date,
            a.attributes,
            extensions.ST_X(a.geom)::float AS longitude,
            extensions.ST_Y(a.geom)::float AS latitude,
            COALESCE(ic.inspection_count, 0)::int AS inspection_count,
            COALESCE(woc.open_work_order_count, 0)::int AS open_work_order_count,
            a.created_at,
            a.updated_at
        {_ASSET_COUNTS_JOIN}
        WHERE {where_sql}
        ORDER BY a.asset_tag ASC
        LIMIT %s OFFSET %s;
    """
    with conn.cursor() as cur:
        cur.execute(count_query, params)
        total_row = cur.fetchone()
        total = int(total_row["total"]) if total_row else 0

        cur.execute(list_query, [*params, limit, offset])
        rows = cur.fetchall()

    return AssetListOut(
        items=[AssetSummaryOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=AssetDetailOut, status_code=status.HTTP_201_CREATED)
def create_asset(
    payload: AssetCreate,
    _current_user: CurrentUser = Depends(require_permission("assets:write")),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetDetailOut:
    """Create a new Point spatial asset in `gis.assets`."""
    tag = (payload.asset_tag or "").strip().upper()
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "assets", MAX_ASSETS, "assets")
            cur.execute(
                "SELECT id, code FROM gis.asset_types WHERE id = %s;",
                (payload.asset_type_id,),
            )
            type_row = cur.fetchone()
            if type_row is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Asset type not found",
                )

            if not tag:
                tag = _generate_next_asset_tag(
                    cur, payload.asset_type_id, type_row["code"]
                )

            cur.execute(
                """
                INSERT INTO gis.assets (
                    asset_tag,
                    asset_type_id,
                    name,
                    status,
                    condition_score,
                    install_date,
                    attributes,
                    geom
                )
                VALUES (
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    %s,
                    extensions.ST_SetSRID(extensions.ST_MakePoint(%s, %s), 4326)
                )
                RETURNING id;
                """,
                (
                    tag,
                    payload.asset_type_id,
                    payload.name,
                    payload.status,
                    payload.condition_score,
                    payload.install_date,
                    Jsonb(payload.attributes),
                    payload.longitude,
                    payload.latitude,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_asset_detail(conn, inserted["id"])
        conn.commit()
    except HTTPException:
        conn.rollback()
        raise
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Asset tag '{tag}' already exists",
        ) from exc

    return result


@router.get("/{asset_id}", response_model=AssetDetailOut)
def get_asset_detail(
    asset_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetDetailOut:
    """Return full asset metadata, type schema, inspections, and work orders."""
    return _fetch_asset_detail(conn, asset_id)


@router.patch("/{asset_id}", response_model=AssetDetailOut)
def update_asset(
    asset_id: UUID,
    payload: AssetUpdate,
    _current_user: CurrentUser = Depends(require_permission("assets:write")),
    conn: psycopg.Connection = Depends(get_db),
) -> AssetDetailOut:
    """Partially update an asset's metadata, custom attributes, or Point geometry."""
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM gis.assets WHERE id = %s;", (asset_id,))
        if cur.fetchone() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Asset not found",
            )

    assignments: list[str] = []
    params: list[Any] = []
    cleaned_tag: str | None = None

    if "asset_tag" in payload.model_fields_set and payload.asset_tag is not None:
        cleaned_tag = payload.asset_tag.strip().upper()
        if not cleaned_tag:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="asset_tag must not be empty",
            )
        assignments.append("asset_tag = %s")
        params.append(cleaned_tag)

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

    if "name" in payload.model_fields_set and payload.name is not None:
        assignments.append("name = %s")
        params.append(payload.name)

    if "status" in payload.model_fields_set and payload.status is not None:
        assignments.append("status = %s")
        params.append(payload.status)

    if "condition_score" in payload.model_fields_set:
        assignments.append("condition_score = %s")
        params.append(payload.condition_score)

    if "install_date" in payload.model_fields_set:
        assignments.append("install_date = %s")
        params.append(payload.install_date)

    if "attributes" in payload.model_fields_set and payload.attributes is not None:
        assignments.append("attributes = %s")
        params.append(Jsonb(payload.attributes))

    if payload.longitude is not None and payload.latitude is not None:
        assignments.append(
            "geom = extensions.ST_SetSRID(extensions.ST_MakePoint(%s, %s), 4326)"
        )
        params.extend([payload.longitude, payload.latitude])

    if not assignments:
        return _fetch_asset_detail(conn, asset_id)

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE gis.assets SET {', '.join(assignments)} WHERE id = %s;",
                [*params, asset_id],
            )
        result = _fetch_asset_detail(conn, asset_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Asset tag '{cleaned_tag or payload.asset_tag}' already exists",
        ) from exc

    return result


@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_asset(
    asset_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("assets:write")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    """Delete an asset (cascading its inspections and work orders)."""
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM gis.assets WHERE id = %s RETURNING id;",
            (asset_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
