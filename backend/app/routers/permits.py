from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import (
    CurrentUser,
    get_current_user,
    require_any_permission,
    require_permission,
)
from app.db import get_db
from app.guardrails import (
    MAX_PERMITS,
    MAX_PERMIT_FEES,
    MAX_PERMIT_PAYMENTS,
    enforce_row_limit,
)
from app.permitting_schemas import (
    PermitBalanceOut,
    PermitCreate,
    PermitDetailOut,
    PermitFeeCreate,
    PermitFeeOut,
    PermitFeeUpdate,
    PermitGeoJsonCollectionOut,
    PermitGeoJsonFeatureOut,
    PermitListOut,
    PermitPaymentCreate,
    PermitPaymentOut,
    PermitPersonCreate,
    PermitPersonOut,
    PermitStatusLiteral,
    PermitSummaryOut,
    PermitTaskOut,
    PermitTaskUpdate,
    PermitUpdate,
)
from app.services.saved_search_filters import (
    build_entity_filter_clauses,
    load_saved_search_filter,
)

router = APIRouter(prefix="/api/permits", tags=["Permits"])

_PERMIT_SUMMARY_SELECT = """
    SELECT
        p.id,
        p.permit_number,
        p.permit_subtype_id,
        ps.code AS permit_subtype_code,
        ps.name AS permit_subtype_name,
        pt.id AS permit_type_id,
        pt.code AS permit_type_code,
        pt.name AS permit_type_name,
        ps.requires_licensed_contractor,
        ps.requires_design_professional,
        p.asset_id,
        a.asset_tag,
        a.name AS asset_name,
        p.title,
        p.description,
        p.site_address,
        p.mapbox_place_name,
        p.mapbox_feature_id,
        p.longitude,
        p.latitude,
        p.square_footage::float AS square_footage,
        p.valuation::float AS valuation,
        p.status,
        p.submitted_at,
        p.approved_at,
        p.issued_at,
        p.expires_at,
        p.closed_at,
        p.created_by,
        COALESCE(vb.total_assessed, 0)::float AS total_assessed,
        COALESCE(vb.total_waived, 0)::float AS total_waived,
        COALESCE(vb.required_assessed, 0)::float AS required_assessed,
        COALESCE(vb.total_paid, 0)::float AS total_paid,
        COALESCE(vb.balance_due, 0)::float AS balance_due,
        COALESCE(vb.unpaid_required_count, 0)::int AS unpaid_required_count,
        COALESCE(tc.task_count, 0)::int AS task_count,
        COALESCE(tc.completed_task_count, 0)::int AS completed_task_count,
        p.created_at,
        p.updated_at
    FROM permitting.permits AS p
    JOIN permitting.permit_subtypes AS ps
        ON ps.id = p.permit_subtype_id
    JOIN permitting.permit_types AS pt
        ON pt.id = ps.permit_type_id
    LEFT JOIN gis.assets AS a
        ON a.id = p.asset_id
    LEFT JOIN permitting.v_permit_balances AS vb
        ON vb.permit_id = p.id
    LEFT JOIN (
        SELECT
            permit_id,
            COUNT(*)::int AS task_count,
            COUNT(*) FILTER (WHERE status IN ('approved', 'waived'))::int AS completed_task_count
        FROM permitting.permit_tasks
        GROUP BY permit_id
    ) AS tc
        ON tc.permit_id = p.id
"""


def _ensure_subtype_exists(conn: psycopg.Connection, subtype_id: UUID) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT 1 FROM permitting.permit_subtypes WHERE id = %s;",
            (subtype_id,),
        )
        if cur.fetchone() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Permit subtype not found",
            )


def _ensure_asset_exists(conn: psycopg.Connection, asset_id: UUID) -> None:
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM gis.assets WHERE id = %s;", (asset_id,))
        if cur.fetchone() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Linked GIS asset not found",
            )


def _ensure_permit_exists(conn: psycopg.Connection, permit_id: UUID) -> None:
    with conn.cursor() as cur:
        cur.execute("SELECT 1 FROM permitting.permits WHERE id = %s;", (permit_id,))
        if cur.fetchone() is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Permit not found",
            )


def _fetch_permit_detail(conn: psycopg.Connection, permit_id: UUID) -> PermitDetailOut:
    with conn.cursor() as cur:
        cur.execute(_PERMIT_SUMMARY_SELECT + " WHERE p.id = %s;", (permit_id,))
        row = cur.fetchone()
        if row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Permit not found",
            )

        balance_row = {
            "permit_id": permit_id,
            "total_assessed": row["total_assessed"],
            "total_waived": row["total_waived"],
            "required_assessed": row["required_assessed"],
            "total_paid": row["total_paid"],
            "balance_due": row["balance_due"],
            "unpaid_required_count": row["unpaid_required_count"],
        }

        cur.execute(
            """
            SELECT
                pp.id,
                pp.permit_id,
                pp.person_id,
                ppl.party_type,
                CASE
                    WHEN ppl.party_type = 'organization'
                        THEN COALESCE(NULLIF(BTRIM(ppl.organization_name), ''), ppl.full_name, 'Unnamed Party')
                    ELSE COALESCE(NULLIF(BTRIM(ppl.full_name), ''), ppl.organization_name, 'Unnamed Party')
                END AS display_name,
                ppl.email,
                ppl.phone,
                pp.party_role,
                pp.person_license_id,
                l.license_number,
                l.license_type,
                l.status AS license_status,
                l.expiration_date AS license_expiration_date,
                pl.holder_role,
                CASE
                    WHEN pp.person_license_id IS NULL THEN NULL
                    ELSE (
                        l.status = 'active'
                        AND l.expiration_date >= CURRENT_DATE
                        AND pl.effective_date <= CURRENT_DATE
                        AND (pl.end_date IS NULL OR pl.end_date >= CURRENT_DATE)
                    )
                END AS license_currently_valid,
                pp.created_at
            FROM permitting.permit_people AS pp
            JOIN permitting.people AS ppl
                ON ppl.id = pp.person_id
            LEFT JOIN permitting.person_licenses AS pl
                ON pl.id = pp.person_license_id
            LEFT JOIN permitting.licenses AS l
                ON l.id = pl.license_id
            WHERE pp.permit_id = %s
            ORDER BY pp.created_at ASC;
            """,
            (permit_id,),
        )
        people_rows = cur.fetchall()

        cur.execute(
            """
            SELECT
                t.id,
                t.permit_id,
                t.template_id,
                t.step_order,
                t.task_name,
                t.assigned_role_code,
                t.assigned_user_id,
                u.full_name AS assigned_user_name,
                t.is_blocking,
                t.status,
                t.due_date,
                t.completed_at,
                t.review_notes,
                t.created_at,
                t.updated_at
            FROM permitting.permit_tasks AS t
            LEFT JOIN public.users AS u
                ON u.id = t.assigned_user_id
            WHERE t.permit_id = %s
            ORDER BY t.step_order ASC, t.created_at ASC;
            """,
            (permit_id,),
        )
        task_rows = cur.fetchall()

        cur.execute(
            """
            SELECT
                id,
                permit_id,
                fee_schedule_id,
                fee_code,
                description,
                amount_assessed::float AS amount_assessed,
                is_required,
                status,
                created_at,
                updated_at
            FROM permitting.permit_fees
            WHERE permit_id = %s
            ORDER BY is_required DESC, created_at ASC;
            """,
            (permit_id,),
        )
        fee_rows = cur.fetchall()

        cur.execute(
            """
            SELECT
                pay.id,
                pay.permit_id,
                pay.amount_paid::float AS amount_paid,
                pay.payment_method,
                pay.reference_number,
                pay.paid_at,
                pay.received_by,
                u.full_name AS received_by_name,
                pay.notes,
                pay.created_at
            FROM permitting.permit_payments AS pay
            LEFT JOIN public.users AS u
                ON u.id = pay.received_by
            WHERE pay.permit_id = %s
            ORDER BY pay.paid_at DESC, pay.created_at DESC;
            """,
            (permit_id,),
        )
        payment_rows = cur.fetchall()

    return PermitDetailOut(
        **row,
        balance=PermitBalanceOut.model_validate(balance_row),
        people=[PermitPersonOut.model_validate(item) for item in people_rows],
        tasks=[PermitTaskOut.model_validate(item) for item in task_rows],
        fees=[PermitFeeOut.model_validate(item) for item in fee_rows],
        payments=[PermitPaymentOut.model_validate(item) for item in payment_rows],
    )


# ---------------------------------------------------------------------------
# GeoJSON Endpoint (Temporary Map Graphic Overlay)
# ---------------------------------------------------------------------------


@router.get("/geojson", response_model=PermitGeoJsonCollectionOut)
def get_permits_geojson(
    status_filter: PermitStatusLiteral | None = Query(None, alias="status"),
    permit_subtype_id: UUID | None = Query(None),
    search: str | None = Query(None, max_length=120),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitGeoJsonCollectionOut:
    """Return geocoded permits as GeoJSON for the temporary MapView permit graphic layer."""
    conditions: list[str] = ["p.geom IS NOT NULL"]
    params: list[Any] = []

    if status_filter:
        conditions.append("p.status = %s")
        params.append(status_filter)
    if permit_subtype_id is not None:
        conditions.append("p.permit_subtype_id = %s")
        params.append(permit_subtype_id)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        conditions.append(
            """
            (
                p.permit_number ILIKE %s
                OR p.title ILIKE %s
                OR COALESCE(p.site_address, '') ILIKE %s
            )
            """
        )
        params.extend([pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(conditions)}"
    with conn.cursor() as cur:
        cur.execute(
            f"""
            SELECT
                p.id,
                p.permit_number,
                p.title,
                p.status,
                p.site_address,
                p.longitude,
                p.latitude,
                ps.name AS permit_subtype_name,
                pt.name AS permit_type_name,
                extensions.ST_AsGeoJSON(p.geom)::json AS geometry
            FROM permitting.permits AS p
            JOIN permitting.permit_subtypes AS ps
                ON ps.id = p.permit_subtype_id
            JOIN permitting.permit_types AS pt
                ON pt.id = ps.permit_type_id
            {where_sql}
            ORDER BY p.updated_at DESC
            LIMIT 500;
            """,
            params,
        )
        rows = cur.fetchall()

    features = [
        PermitGeoJsonFeatureOut(
            id=row["id"],
            geometry=row["geometry"],
            properties={
                "id": str(row["id"]),
                "permit_number": row["permit_number"],
                "title": row["title"],
                "status": row["status"],
                "site_address": row["site_address"],
                "longitude": row["longitude"],
                "latitude": row["latitude"],
                "permit_subtype_name": row["permit_subtype_name"],
                "permit_type_name": row["permit_type_name"],
            },
        )
        for row in rows
    ]
    return PermitGeoJsonCollectionOut(features=features)


# ---------------------------------------------------------------------------
# Permits List & CRUD
# ---------------------------------------------------------------------------


@router.get("", response_model=PermitListOut)
def list_permits(
    saved_search_id: UUID | None = Query(None, description="Apply a saved search filter"),
    status_filter: PermitStatusLiteral | None = Query(None, alias="status"),
    statuses: str | None = Query(None, description="Comma-separated permit statuses"),
    permit_subtype_id: UUID | None = Query(None),
    asset_id: UUID | None = Query(None),
    unpaid_required: bool | None = Query(None),
    search: str | None = Query(None, max_length=120),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitListOut:
    conditions: list[str] = []
    params: list[Any] = []

    with conn.cursor() as cur:
        if saved_search_id is not None:
            cfg = load_saved_search_filter(cur, saved_search_id, "permits")
            ss_clauses, ss_params = build_entity_filter_clauses(
                "permits", cfg, current_user.id
            )
            conditions.extend(ss_clauses)
            params.extend(ss_params)

    if status_filter:
        conditions.append("p.status = %s")
        params.append(status_filter)
    elif statuses and statuses.strip():
        allowed = {
            "draft",
            "submitted",
            "in_review",
            "approved",
            "issued",
            "expired",
            "closed",
            "cancelled",
        }
        parsed = [s.strip() for s in statuses.split(",") if s.strip() in allowed]
        if parsed:
            conditions.append("p.status = ANY(%s)")
            params.append(parsed)
    if permit_subtype_id is not None:
        conditions.append("p.permit_subtype_id = %s")
        params.append(permit_subtype_id)
    if asset_id is not None:
        conditions.append("p.asset_id = %s")
        params.append(asset_id)
    if unpaid_required is True:
        conditions.append(
            """
            EXISTS (
                SELECT 1 FROM permitting.permit_fees pf
                WHERE pf.permit_id = p.id
                  AND pf.is_required = true
                  AND pf.status = 'unpaid'
            )
            """
        )
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        conditions.append(
            """
            (
                p.permit_number ILIKE %s
                OR p.title ILIKE %s
                OR COALESCE(p.site_address, '') ILIKE %s
                OR COALESCE(p.mapbox_place_name, '') ILIKE %s
            )
            """
        )
        params.extend([pattern, pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with conn.cursor() as cur:
        cur.execute(
            f"SELECT COUNT(*)::int AS total FROM permitting.permits AS p {where_sql};",
            params,
        )
        total = int(cur.fetchone()["total"])

        cur.execute(
            _PERMIT_SUMMARY_SELECT
            + f" {where_sql} ORDER BY p.created_at DESC LIMIT %s OFFSET %s;",
            [*params, limit, offset],
        )
        rows = cur.fetchall()

    return PermitListOut(
        items=[PermitSummaryOut.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=PermitDetailOut, status_code=status.HTTP_201_CREATED)
def create_permit(
    payload: PermitCreate,
    current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_subtype_exists(conn, payload.permit_subtype_id)
    if payload.asset_id is not None:
        _ensure_asset_exists(conn, payload.asset_id)

    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "permits", MAX_PERMITS, "permits")
            cur.execute(
                """
                INSERT INTO permitting.permits (
                    permit_number,
                    permit_subtype_id,
                    asset_id,
                    title,
                    description,
                    site_address,
                    mapbox_place_name,
                    mapbox_feature_id,
                    longitude,
                    latitude,
                    square_footage,
                    valuation,
                    status,
                    created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    payload.permit_number,
                    payload.permit_subtype_id,
                    payload.asset_id,
                    payload.title,
                    payload.description,
                    payload.site_address,
                    payload.mapbox_place_name,
                    payload.mapbox_feature_id,
                    payload.longitude,
                    payload.latitude,
                    payload.square_footage,
                    payload.valuation,
                    payload.status,
                    current_user.id,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_permit_detail(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Permit number '{payload.permit_number}' already exists",
        ) from exc

    return result


@router.get("/{permit_id}", response_model=PermitDetailOut)
def get_permit(
    permit_id: UUID,
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    return _fetch_permit_detail(conn, permit_id)


@router.patch("/{permit_id}", response_model=PermitDetailOut)
def update_permit(
    permit_id: UUID,
    payload: PermitUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)

    if "permit_subtype_id" in payload.model_fields_set and payload.permit_subtype_id is not None:
        _ensure_subtype_exists(conn, payload.permit_subtype_id)
    if "asset_id" in payload.model_fields_set and payload.asset_id is not None:
        _ensure_asset_exists(conn, payload.asset_id)

    assignments: list[str] = []
    params: list[Any] = []
    for field in (
        "permit_subtype_id",
        "asset_id",
        "title",
        "description",
        "site_address",
        "mapbox_place_name",
        "mapbox_feature_id",
        "longitude",
        "latitude",
        "square_footage",
        "valuation",
        "status",
    ):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field in ("permit_subtype_id", "title", "status") and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return _fetch_permit_detail(conn, permit_id)

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.permits SET {', '.join(assignments)} WHERE id = %s;",
                [*params, permit_id],
            )
        result = _fetch_permit_detail(conn, permit_id)
        conn.commit()
    except psycopg.errors.RaiseException as exc:
        conn.rollback()
        detail = (
            exc.diag.message_primary
            if getattr(exc, "diag", None) and exc.diag.message_primary
            else "Permit update blocked by database compliance check"
        )
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=detail) from exc
    except psycopg.errors.CheckViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Permit fields failed validation checks",
        ) from exc

    return result


@router.delete("/{permit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_permit(
    permit_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM permitting.permits WHERE id = %s RETURNING id;",
            (permit_id,),
        )
        deleted = cur.fetchone()
    if deleted is None:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Permit not found",
        )
    conn.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Permit Parties (`permit_people`)
# ---------------------------------------------------------------------------


@router.post(
    "/{permit_id}/people",
    response_model=PermitDetailOut,
    status_code=status.HTTP_201_CREATED,
)
def add_permit_person(
    permit_id: UUID,
    payload: PermitPersonCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO permitting.permit_people (
                    permit_id, person_id, party_role, person_license_id
                )
                VALUES (%s, %s, %s, %s);
                """,
                (
                    permit_id,
                    payload.person_id,
                    payload.party_role,
                    payload.person_license_id,
                ),
            )
        result = _fetch_permit_detail(conn, permit_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This party is already attached to the permit in that role",
        ) from exc
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid party or license link for this party",
        ) from exc
    return result


@router.delete("/{permit_id}/people/{link_id}", response_model=PermitDetailOut)
def remove_permit_person(
    permit_id: UUID,
    link_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM permitting.permit_people WHERE id = %s AND permit_id = %s;",
            (link_id, permit_id),
        )
        if cur.rowcount == 0:
            conn.rollback()
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Permit party link not found",
            )
    result = _fetch_permit_detail(conn, permit_id)
    conn.commit()
    return result


# ---------------------------------------------------------------------------
# Permit Workflow Tasks
# ---------------------------------------------------------------------------


@router.patch("/{permit_id}/tasks/{task_id}", response_model=PermitDetailOut)
def update_permit_task(
    permit_id: UUID,
    task_id: UUID,
    payload: PermitTaskUpdate,
    _current_user: CurrentUser = Depends(
        require_any_permission("permits:review", "permits:manage")
    ),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)

    assignments: list[str] = []
    params: list[Any] = []
    if "status" in payload.model_fields_set and payload.status is not None:
        assignments.append("status = %s")
        params.append(payload.status)
        if payload.status in ("approved", "waived"):
            assignments.append("completed_at = COALESCE(completed_at, now())")
        else:
            assignments.append("completed_at = NULL")

    if "assigned_user_id" in payload.model_fields_set:
        assignments.append("assigned_user_id = %s")
        params.append(payload.assigned_user_id)

    if "due_date" in payload.model_fields_set:
        assignments.append("due_date = %s")
        params.append(payload.due_date)

    if "review_notes" in payload.model_fields_set:
        assignments.append("review_notes = %s")
        params.append(payload.review_notes)

    if not assignments:
        return _fetch_permit_detail(conn, permit_id)

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.permit_tasks SET {', '.join(assignments)} WHERE id = %s AND permit_id = %s;",
                [*params, task_id, permit_id],
            )
            if cur.rowcount == 0:
                conn.rollback()
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Permit task not found",
                )
        result = _fetch_permit_detail(conn, permit_id)
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assigned user not found",
        ) from exc

    return result


# ---------------------------------------------------------------------------
# Permit Fees & Payments
# ---------------------------------------------------------------------------


@router.post(
    "/{permit_id}/fees",
    response_model=PermitDetailOut,
    status_code=status.HTTP_201_CREATED,
)
def add_permit_fee(
    permit_id: UUID,
    payload: PermitFeeCreate,
    _current_user: CurrentUser = Depends(
        require_any_permission("permits:payments", "permits:manage")
    ),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)
    with conn.cursor() as cur:
        enforce_row_limit(cur, "permit_fees", MAX_PERMIT_FEES, "permit fees")
        cur.execute(
            """
            INSERT INTO permitting.permit_fees (
                permit_id, fee_code, description, amount_assessed, is_required, status
            )
            VALUES (%s, %s, %s, %s, %s, 'unpaid');
            """,
            (
                permit_id,
                payload.fee_code,
                payload.description,
                payload.amount_assessed,
                payload.is_required,
            ),
        )
    result = _fetch_permit_detail(conn, permit_id)
    conn.commit()
    return result


@router.patch("/{permit_id}/fees/{fee_id}", response_model=PermitDetailOut)
def update_permit_fee(
    permit_id: UUID,
    fee_id: UUID,
    payload: PermitFeeUpdate,
    _current_user: CurrentUser = Depends(
        require_any_permission("permits:payments", "permits:manage")
    ),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)
    assignments: list[str] = []
    params: list[Any] = []
    for field in ("status", "description", "amount_assessed", "is_required"):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return _fetch_permit_detail(conn, permit_id)

    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE permitting.permit_fees SET {', '.join(assignments)} WHERE id = %s AND permit_id = %s;",
            [*params, fee_id, permit_id],
        )
        if cur.rowcount == 0:
            conn.rollback()
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Permit fee not found",
            )
    result = _fetch_permit_detail(conn, permit_id)
    conn.commit()
    return result


@router.post(
    "/{permit_id}/payments",
    response_model=PermitDetailOut,
    status_code=status.HTTP_201_CREATED,
)
def record_permit_payment(
    permit_id: UUID,
    payload: PermitPaymentCreate,
    current_user: CurrentUser = Depends(require_permission("permits:payments")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)
    with conn.cursor() as cur:
        enforce_row_limit(cur, "permit_payments", MAX_PERMIT_PAYMENTS, "permit payments")
        cur.execute(
            """
            INSERT INTO permitting.permit_payments (
                permit_id, amount_paid, payment_method, reference_number,
                paid_at, received_by, notes
            )
            VALUES (%s, %s, %s, %s, COALESCE(%s, now()), %s, %s);
            """,
            (
                permit_id,
                payload.amount_paid,
                payload.payment_method,
                payload.reference_number,
                payload.paid_at,
                current_user.id,
                payload.notes,
            ),
        )
    result = _fetch_permit_detail(conn, permit_id)
    conn.commit()
    return result


@router.delete("/{permit_id}/payments/{payment_id}", response_model=PermitDetailOut)
def delete_permit_payment(
    permit_id: UUID,
    payment_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:payments")),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitDetailOut:
    _ensure_permit_exists(conn, permit_id)
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM permitting.permit_payments WHERE id = %s AND permit_id = %s;",
            (payment_id, permit_id),
        )
        if cur.rowcount == 0:
            conn.rollback()
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Permit payment not found",
            )
    result = _fetch_permit_detail(conn, permit_id)
    conn.commit()
    return result
