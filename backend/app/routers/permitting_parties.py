from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.auth import CurrentUser, get_current_user, require_permission
from app.db import get_db
from app.guardrails import (
    MAX_LICENSES,
    MAX_PEOPLE,
    MAX_PERSON_LICENSES,
    enforce_row_limit,
)
from app.permitting_schemas import (
    LicenseCreate,
    LicenseOut,
    LicenseStatusLiteral,
    LicenseUpdate,
    PartyTypeLiteral,
    PersonCreate,
    PersonLicenseCreate,
    PersonLicenseOut,
    PersonLicenseUpdate,
    PersonOut,
    PersonUpdate,
)

router = APIRouter(prefix="/api/permitting", tags=["Permitting Parties & Licenses"])

_PERSON_SELECT = """
    SELECT
        p.id,
        p.party_type,
        p.full_name,
        p.organization_name,
        CASE
            WHEN p.party_type = 'organization'
                THEN COALESCE(NULLIF(BTRIM(p.organization_name), ''), p.full_name, 'Unnamed Party')
            ELSE COALESCE(NULLIF(BTRIM(p.full_name), ''), p.organization_name, 'Unnamed Party')
        END AS display_name,
        p.email,
        p.phone,
        p.mailing_address,
        p.created_at,
        p.updated_at,
        COUNT(pl.id)::int AS license_count
    FROM permitting.people AS p
    LEFT JOIN permitting.person_licenses AS pl
        ON pl.person_id = p.id
"""

_LICENSE_SELECT = """
    SELECT
        l.id,
        l.license_number,
        l.license_type,
        l.issuing_authority,
        l.issued_date,
        l.expiration_date,
        l.status,
        (l.status = 'active' AND l.expiration_date >= CURRENT_DATE) AS is_currently_valid,
        l.created_at,
        l.updated_at,
        COUNT(pl.id)::int AS holder_count
    FROM permitting.licenses AS l
    LEFT JOIN permitting.person_licenses AS pl
        ON pl.license_id = l.id
"""

_PERSON_LICENSE_SELECT = """
    SELECT
        pl.id,
        pl.person_id,
        CASE
            WHEN p.party_type = 'organization'
                THEN COALESCE(NULLIF(BTRIM(p.organization_name), ''), p.full_name, 'Unnamed Party')
            ELSE COALESCE(NULLIF(BTRIM(p.full_name), ''), p.organization_name, 'Unnamed Party')
        END AS person_display_name,
        p.party_type,
        pl.license_id,
        l.license_number,
        l.license_type,
        l.status AS license_status,
        l.expiration_date,
        (
            l.status = 'active'
            AND l.expiration_date >= CURRENT_DATE
            AND pl.effective_date <= CURRENT_DATE
            AND (pl.end_date IS NULL OR pl.end_date >= CURRENT_DATE)
        ) AS is_currently_valid,
        pl.holder_role,
        pl.effective_date,
        pl.end_date,
        pl.created_at,
        pl.updated_at
    FROM permitting.person_licenses AS pl
    JOIN permitting.people AS p
        ON p.id = pl.person_id
    JOIN permitting.licenses AS l
        ON l.id = pl.license_id
"""


def _fetch_person_by_id(conn: psycopg.Connection, person_id: UUID) -> PersonOut:
    with conn.cursor() as cur:
        cur.execute(_PERSON_SELECT + " WHERE p.id = %s GROUP BY p.id;", (person_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Party not found")
    return PersonOut.model_validate(row)


def _fetch_license_by_id(conn: psycopg.Connection, license_id: UUID) -> LicenseOut:
    with conn.cursor() as cur:
        cur.execute(_LICENSE_SELECT + " WHERE l.id = %s GROUP BY l.id;", (license_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="License not found")
    return LicenseOut.model_validate(row)


def _fetch_person_license_by_id(
    conn: psycopg.Connection, link_id: UUID
) -> PersonLicenseOut:
    with conn.cursor() as cur:
        cur.execute(_PERSON_LICENSE_SELECT + " WHERE pl.id = %s;", (link_id,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Person-license link not found",
        )
    return PersonLicenseOut.model_validate(row)


# ---------------------------------------------------------------------------
# People / Parties
# ---------------------------------------------------------------------------


@router.get("/people", response_model=list[PersonOut])
def list_people(
    party_type: PartyTypeLiteral | None = Query(None),
    search: str | None = Query(None, max_length=120),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[PersonOut]:
    conditions: list[str] = []
    params: list[Any] = []
    if party_type:
        conditions.append("p.party_type = %s")
        params.append(party_type)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        conditions.append(
            """
            (
                COALESCE(p.full_name, '') ILIKE %s
                OR COALESCE(p.organization_name, '') ILIKE %s
                OR COALESCE(p.email, '') ILIKE %s
                OR COALESCE(p.phone, '') ILIKE %s
            )
            """
        )
        params.extend([pattern, pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = _PERSON_SELECT + f" {where_sql} GROUP BY p.id ORDER BY display_name ASC;"
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [PersonOut.model_validate(row) for row in rows]


@router.post("/people", response_model=PersonOut, status_code=status.HTTP_201_CREATED)
def create_person(
    payload: PersonCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PersonOut:
    with conn.cursor() as cur:
        enforce_row_limit(cur, "people", MAX_PEOPLE, "parties")
        cur.execute(
            """
            INSERT INTO permitting.people (
                party_type, full_name, organization_name, email, phone, mailing_address
            )
            VALUES (%s, %s, %s, %s, %s, %s)
            RETURNING id;
            """,
            (
                payload.party_type,
                payload.full_name,
                payload.organization_name,
                payload.email,
                payload.phone,
                payload.mailing_address,
            ),
        )
        inserted = cur.fetchone()
    result = _fetch_person_by_id(conn, inserted["id"])
    conn.commit()
    return result


@router.patch("/people/{person_id}", response_model=PersonOut)
def update_person(
    person_id: UUID,
    payload: PersonUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PersonOut:
    existing = _fetch_person_by_id(conn, person_id)
    next_full = (
        payload.full_name if "full_name" in payload.model_fields_set else existing.full_name
    )
    next_org = (
        payload.organization_name
        if "organization_name" in payload.model_fields_set
        else existing.organization_name
    )
    if not next_full and not next_org:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either full_name or organization_name must remain populated",
        )

    assignments: list[str] = []
    params: list[Any] = []
    for field in (
        "party_type",
        "full_name",
        "organization_name",
        "email",
        "phone",
        "mailing_address",
    ):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field == "party_type" and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    with conn.cursor() as cur:
        cur.execute(
            f"UPDATE permitting.people SET {', '.join(assignments)} WHERE id = %s;",
            [*params, person_id],
        )
    result = _fetch_person_by_id(conn, person_id)
    conn.commit()
    return result


@router.delete("/people/{person_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_person(
    person_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_person_by_id(conn, person_id)
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM permitting.people WHERE id = %s;", (person_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete party because they are attached to one or more permits",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Licenses
# ---------------------------------------------------------------------------


@router.get("/licenses", response_model=list[LicenseOut])
def list_licenses(
    status_filter: LicenseStatusLiteral | None = Query(None, alias="status"),
    search: str | None = Query(None, max_length=120),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[LicenseOut]:
    conditions: list[str] = []
    params: list[Any] = []
    if status_filter:
        conditions.append("l.status = %s")
        params.append(status_filter)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        conditions.append(
            """
            (
                l.license_number ILIKE %s
                OR l.license_type ILIKE %s
                OR COALESCE(l.issuing_authority, '') ILIKE %s
            )
            """
        )
        params.extend([pattern, pattern, pattern])

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = _LICENSE_SELECT + f" {where_sql} GROUP BY l.id ORDER BY l.license_number ASC;"
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [LicenseOut.model_validate(row) for row in rows]


@router.post("/licenses", response_model=LicenseOut, status_code=status.HTTP_201_CREATED)
def create_license(
    payload: LicenseCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> LicenseOut:
    try:
        with conn.cursor() as cur:
            enforce_row_limit(cur, "licenses", MAX_LICENSES, "licenses")
            cur.execute(
                """
                INSERT INTO permitting.licenses (
                    license_number, license_type, issuing_authority,
                    issued_date, expiration_date, status
                )
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING id;
                """,
                (
                    payload.license_number,
                    payload.license_type,
                    payload.issuing_authority,
                    payload.issued_date,
                    payload.expiration_date,
                    payload.status,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_license_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"License number '{payload.license_number}' already exists",
        ) from exc
    return result


@router.patch("/licenses/{license_id}", response_model=LicenseOut)
def update_license(
    license_id: UUID,
    payload: LicenseUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> LicenseOut:
    existing = _fetch_license_by_id(conn, license_id)
    assignments: list[str] = []
    params: list[Any] = []
    for field in (
        "license_number",
        "license_type",
        "issuing_authority",
        "issued_date",
        "expiration_date",
        "status",
    ):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field in ("license_number", "license_type", "expiration_date", "status") and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.licenses SET {', '.join(assignments)} WHERE id = %s;",
                [*params, license_id],
            )
        result = _fetch_license_by_id(conn, license_id)
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"License number '{payload.license_number}' already exists",
        ) from exc
    return result


@router.delete("/licenses/{license_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_license(
    license_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_license_by_id(conn, license_id)
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM permitting.licenses WHERE id = %s;", (license_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete license that is referenced by a permit",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Person-License Links
# ---------------------------------------------------------------------------


@router.get("/person-licenses", response_model=list[PersonLicenseOut])
def list_person_licenses(
    person_id: UUID | None = Query(None),
    license_id: UUID | None = Query(None),
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[PersonLicenseOut]:
    conditions: list[str] = []
    params: list[Any] = []
    if person_id is not None:
        conditions.append("pl.person_id = %s")
        params.append(person_id)
    if license_id is not None:
        conditions.append("pl.license_id = %s")
        params.append(license_id)

    where_sql = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    query = (
        _PERSON_LICENSE_SELECT
        + f" {where_sql} ORDER BY person_display_name ASC, l.license_number ASC;"
    )
    with conn.cursor() as cur:
        cur.execute(query, params)
        rows = cur.fetchall()
    return [PersonLicenseOut.model_validate(row) for row in rows]


@router.post(
    "/person-licenses",
    response_model=PersonLicenseOut,
    status_code=status.HTTP_201_CREATED,
)
def create_person_license(
    payload: PersonLicenseCreate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PersonLicenseOut:
    _fetch_person_by_id(conn, payload.person_id)
    _fetch_license_by_id(conn, payload.license_id)
    try:
        with conn.cursor() as cur:
            enforce_row_limit(
                cur,
                "person_licenses",
                MAX_PERSON_LICENSES,
                "person-license links",
            )
            cur.execute(
                """
                INSERT INTO permitting.person_licenses (
                    person_id, license_id, holder_role, effective_date, end_date
                )
                VALUES (%s, %s, %s, COALESCE(%s, CURRENT_DATE), %s)
                RETURNING id;
                """,
                (
                    payload.person_id,
                    payload.license_id,
                    payload.holder_role,
                    payload.effective_date,
                    payload.end_date,
                ),
            )
            inserted = cur.fetchone()
        result = _fetch_person_license_by_id(conn, inserted["id"])
        conn.commit()
    except psycopg.errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This party already holds that license in the selected role",
        ) from exc
    except psycopg.errors.CheckViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="End date cannot be earlier than effective date",
        ) from exc
    return result


@router.patch("/person-licenses/{link_id}", response_model=PersonLicenseOut)
def update_person_license(
    link_id: UUID,
    payload: PersonLicenseUpdate,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> PersonLicenseOut:
    existing = _fetch_person_license_by_id(conn, link_id)
    assignments: list[str] = []
    params: list[Any] = []
    for field in ("holder_role", "effective_date", "end_date"):
        if field in payload.model_fields_set:
            val = getattr(payload, field)
            if field in ("holder_role", "effective_date") and val is None:
                continue
            assignments.append(f"{field} = %s")
            params.append(val)

    if not assignments:
        return existing

    try:
        with conn.cursor() as cur:
            cur.execute(
                f"UPDATE permitting.person_licenses SET {', '.join(assignments)} WHERE id = %s;",
                [*params, link_id],
            )
        result = _fetch_person_license_by_id(conn, link_id)
        conn.commit()
    except (psycopg.errors.UniqueViolation, psycopg.errors.CheckViolation) as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invalid role/date combination for person-license link",
        ) from exc
    return result


@router.delete("/person-licenses/{link_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_person_license(
    link_id: UUID,
    _current_user: CurrentUser = Depends(require_permission("permits:manage")),
    conn: psycopg.Connection = Depends(get_db),
) -> Response:
    _fetch_person_license_by_id(conn, link_id)
    try:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM permitting.person_licenses WHERE id = %s;", (link_id,))
        conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        conn.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot unlink license while it is cited on a permit",
        ) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
