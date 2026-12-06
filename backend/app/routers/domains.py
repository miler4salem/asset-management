import psycopg
from fastapi import APIRouter, Depends

from app.auth import CurrentUser, get_current_user
from app.db import get_db
from app.schemas import DomainOut

router = APIRouter(prefix="/api/domains", tags=["Domains"])


@router.get("", response_model=list[DomainOut])
def list_accessible_domains(
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> list[DomainOut]:
    """List active municipal departments accessible to the authenticated user."""
    with conn.cursor() as cur:
        if current_user.is_admin:
            cur.execute(
                """
                SELECT id, code, name, description, is_active, created_at, updated_at
                FROM public.domains
                WHERE is_active = true
                ORDER BY name ASC;
                """
            )
        else:
            cur.execute(
                """
                SELECT d.id, d.code, d.name, d.description, d.is_active, d.created_at, d.updated_at
                FROM public.domains AS d
                JOIN public.user_domains AS ud
                    ON ud.domain_id = d.id
                WHERE ud.user_id = %s
                  AND d.is_active = true
                ORDER BY ud.is_default DESC, d.name ASC;
                """,
                (current_user.id,),
            )
        rows = cur.fetchall()
    return [DomainOut.model_validate(row) for row in rows]
