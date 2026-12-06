from typing import Any
from uuid import UUID

import psycopg
from fastapi import HTTPException, status

from app.dashboard_schemas import SavedSearchEntityLiteral, SavedSearchFilterConfig

_ALLOWED_WO_STATUSES = {"open", "in_progress", "completed", "cancelled"}
_ALLOWED_WO_PRIORITIES = {"low", "medium", "high", "critical"}
_ALLOWED_INSP_STATUSES = {"scheduled", "completed", "cancelled"}
_ALLOWED_PERMIT_STATUSES = {
    "draft",
    "submitted",
    "in_review",
    "approved",
    "issued",
    "expired",
    "closed",
    "cancelled",
}
_ALLOWED_TASK_STATUSES = {
    "pending",
    "in_progress",
    "approved",
    "revisions_required",
    "waived",
}


def load_saved_search_filter(
    cur: psycopg.Cursor[Any],
    saved_search_id: UUID,
    expected_entity_type: SavedSearchEntityLiteral,
) -> SavedSearchFilterConfig:
    """Fetch a saved search visible under RLS and return its validated filter config."""
    cur.execute(
        """
        SELECT id, entity_type, filter_config
        FROM public.saved_searches
        WHERE id = %s;
        """,
        (saved_search_id,),
    )
    row = cur.fetchone()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Saved search not found",
        )
    if row["entity_type"] != expected_entity_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Saved search targets '{row['entity_type']}', not '{expected_entity_type}'",
        )
    return SavedSearchFilterConfig.model_validate(row["filter_config"] or {})


def _apply_assigned_to_clause(
    clauses: list[str],
    params: list[Any],
    column_expr: str,
    assigned_to: str | None,
    current_user_id: UUID,
) -> None:
    if not assigned_to:
        return
    cleaned = assigned_to.strip()
    if cleaned == "me":
        clauses.append(f"{column_expr} = %s")
        params.append(current_user_id)
    elif cleaned == "unassigned":
        clauses.append(f"{column_expr} IS NULL")
    else:
        try:
            target_uid = UUID(cleaned)
        except ValueError:
            return
        clauses.append(f"{column_expr} = %s")
        params.append(target_uid)


def build_entity_filter_clauses(
    entity_type: SavedSearchEntityLiteral,
    config: SavedSearchFilterConfig,
    current_user_id: UUID,
) -> tuple[list[str], list[Any]]:
    """Convert a SavedSearchFilterConfig into parameterized SQL WHERE clauses."""
    clauses: list[str] = []
    params: list[Any] = []

    if entity_type == "work_orders":
        if config.status:
            valid = [s for s in config.status if s in _ALLOWED_WO_STATUSES]
            if valid:
                clauses.append("w.status = ANY(%s)")
                params.append(valid)
        if config.priority:
            valid_p = [p for p in config.priority if p in _ALLOWED_WO_PRIORITIES]
            if valid_p:
                clauses.append("w.priority = ANY(%s)")
                params.append(valid_p)
        if config.overdue is True:
            clauses.append(
                "w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress')"
            )
        elif config.overdue is False:
            clauses.append(
                "NOT (w.due_date IS NOT NULL AND w.due_date < CURRENT_DATE AND w.status IN ('open', 'in_progress'))"
            )
        _apply_assigned_to_clause(
            clauses, params, "w.assigned_user_id", config.assigned_to, current_user_id
        )
        if config.has_asset is True:
            clauses.append("w.asset_id IS NOT NULL")
        elif config.has_asset is False:
            clauses.append("w.asset_id IS NULL")
        if config.search:
            pat = f"%{config.search}%"
            clauses.append(
                "(w.title ILIKE %s OR COALESCE(w.description, '') ILIKE %s OR COALESCE(w.site_address, '') ILIKE %s OR COALESCE(a.asset_tag, '') ILIKE %s OR COALESCE(a.name, '') ILIKE %s)"
            )
            params.extend([pat, pat, pat, pat, pat])

    elif entity_type == "inspections":
        if config.status:
            valid = [s for s in config.status if s in _ALLOWED_INSP_STATUSES]
            if valid:
                clauses.append("i.status = ANY(%s)")
                params.append(valid)
        if config.overdue is True:
            clauses.append(
                "i.status = 'scheduled' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE"
            )
        elif config.overdue is False:
            clauses.append(
                "NOT (i.status = 'scheduled' AND i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE)"
            )
        _apply_assigned_to_clause(
            clauses, params, "i.assigned_user_id", config.assigned_to, current_user_id
        )
        if config.search:
            pat = f"%{config.search}%"
            clauses.append(
                "(a.asset_tag ILIKE %s OR a.name ILIKE %s OR i.inspector_name ILIKE %s OR COALESCE(i.notes, '') ILIKE %s)"
            )
            params.extend([pat, pat, pat, pat])

    elif entity_type == "permits":
        if config.status:
            valid = [s for s in config.status if s in _ALLOWED_PERMIT_STATUSES]
            if valid:
                clauses.append("p.status = ANY(%s)")
                params.append(valid)
        if config.permit_subtype_id is not None:
            clauses.append("p.permit_subtype_id = %s")
            params.append(config.permit_subtype_id)
        if config.unpaid_required is True:
            clauses.append(
                """
                EXISTS (
                    SELECT 1 FROM permitting.permit_fees pf
                    WHERE pf.permit_id = p.id
                      AND pf.is_required = true
                      AND pf.status = 'unpaid'
                )
                """
            )
        if config.search:
            pat = f"%{config.search}%"
            clauses.append(
                "(p.permit_number ILIKE %s OR p.title ILIKE %s OR COALESCE(p.site_address, '') ILIKE %s OR COALESCE(p.mapbox_place_name, '') ILIKE %s)"
            )
            params.extend([pat, pat, pat, pat])

    elif entity_type == "permit_tasks":
        if config.status:
            valid = [s for s in config.status if s in _ALLOWED_TASK_STATUSES]
            if valid:
                clauses.append("t.status = ANY(%s)")
                params.append(valid)
        if config.overdue is True:
            clauses.append(
                "t.due_date IS NOT NULL AND t.due_date < CURRENT_DATE AND t.status IN ('pending', 'in_progress', 'revisions_required')"
            )
        _apply_assigned_to_clause(
            clauses, params, "t.assigned_user_id", config.assigned_to, current_user_id
        )
        if config.search:
            pat = f"%{config.search}%"
            clauses.append("(t.task_name ILIKE %s OR p.permit_number ILIKE %s OR p.title ILIKE %s)")
            params.extend([pat, pat, pat])

    return clauses, params


def count_saved_search_matches(
    cur: psycopg.Cursor[Any],
    entity_type: SavedSearchEntityLiteral,
    config: SavedSearchFilterConfig,
    current_user_id: UUID,
) -> int:
    """Count matching rows in the active RLS domain for a single saved search."""
    clauses, params = build_entity_filter_clauses(
        entity_type, config, current_user_id
    )
    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""

    if entity_type == "work_orders":
        sql = f"""
            SELECT COUNT(*)::int AS cnt
            FROM public.work_orders AS w
            LEFT JOIN gis.assets AS a ON a.id = w.asset_id
            {where_sql};
        """
    elif entity_type == "inspections":
        sql = f"""
            SELECT COUNT(*)::int AS cnt
            FROM public.inspections AS i
            JOIN gis.assets AS a ON a.id = i.asset_id
            {where_sql};
        """
    elif entity_type == "permits":
        sql = f"""
            SELECT COUNT(*)::int AS cnt
            FROM permitting.permits AS p
            {where_sql};
        """
    else:
        sql = f"""
            SELECT COUNT(*)::int AS cnt
            FROM permitting.permit_tasks AS t
            JOIN permitting.permits AS p ON p.id = t.permit_id
            {where_sql};
        """

    cur.execute(sql, params)
    row = cur.fetchone()
    return int(row["cnt"]) if row else 0
