import psycopg
from fastapi import APIRouter, Depends

from app.auth import CurrentUser, get_current_user
from app.dashboard_schemas import (
    AssignedItemOut,
    DashboardCardOut,
    OperationsDashboardOut,
    PermitsDashboardOut,
    SavedSearchOut,
)
from app.db import get_db
from app.services.saved_search_filters import count_saved_search_matches

router = APIRouter(prefix="/api/dashboard", tags=["Dashboards"])


@router.get("/operations", response_model=OperationsDashboardOut)
def get_operations_dashboard(
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> OperationsDashboardOut:
    """Return pinned Operations saved-search KPI counts and 'Assigned to Me' items in one round-trip."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                id, domain_id, module, entity_type, name, description,
                filter_config, is_shared, created_by, show_on_dashboard,
                sort_order, created_at, updated_at
            FROM public.saved_searches
            WHERE module = 'operations'
              AND show_on_dashboard = true
            ORDER BY sort_order ASC, is_shared DESC, name ASC;
            """
        )
        search_rows = cur.fetchall()

        cards: list[DashboardCardOut] = []
        for row in search_rows:
            ss = SavedSearchOut.model_validate(row)
            cnt = count_saved_search_matches(
                cur, ss.entity_type, ss.filter_config, current_user.id
            )
            cards.append(DashboardCardOut(saved_search=ss, count=cnt))

        cur.execute(
            """
            SELECT
                (SELECT COUNT(*)::int FROM gis.assets) AS total_assets,
                (
                    SELECT COUNT(*)::int
                    FROM public.work_orders
                    WHERE status IN ('open', 'in_progress')
                ) AS open_work_orders,
                (
                    SELECT COUNT(*)::int
                    FROM public.inspections
                    WHERE status = 'scheduled'
                ) AS scheduled_inspections,
                (
                    SELECT COUNT(*)::int
                    FROM public.work_orders
                    WHERE assigned_user_id = %s
                      AND status IN ('open', 'in_progress')
                ) + (
                    SELECT COUNT(*)::int
                    FROM public.inspections
                    WHERE assigned_user_id = %s
                      AND status = 'scheduled'
                ) AS assigned_to_me_count;
            """,
            (current_user.id, current_user.id),
        )
        counts_row = cur.fetchone() or {}

        cur.execute(
            """
            SELECT * FROM (
                SELECT
                    w.id,
                    'work_orders'::text AS entity_type,
                    w.title,
                    COALESCE(
                        NULLIF(CONCAT_WS(' · ', a.asset_tag, a.name), ''),
                        w.site_address,
                        'General Operations Task'
                    ) AS subtitle,
                    w.status,
                    w.priority,
                    w.due_date,
                    (
                        w.due_date IS NOT NULL
                        AND w.due_date < CURRENT_DATE
                        AND w.status IN ('open', 'in_progress')
                    ) AS is_overdue,
                    w.asset_id,
                    NULL::uuid AS permit_id
                FROM public.work_orders AS w
                LEFT JOIN gis.assets AS a ON a.id = w.asset_id
                WHERE w.assigned_user_id = %s
                  AND w.status IN ('open', 'in_progress')

                UNION ALL

                SELECT
                    i.id,
                    'inspections'::text AS entity_type,
                    CONCAT('Inspection · ', COALESCE(a.asset_tag, 'Asset')) AS title,
                    COALESCE(a.name, i.notes) AS subtitle,
                    i.status,
                    NULL::text AS priority,
                    i.due_date,
                    (
                        i.status = 'scheduled'
                        AND i.due_date IS NOT NULL
                        AND i.due_date < CURRENT_DATE
                    ) AS is_overdue,
                    i.asset_id,
                    NULL::uuid AS permit_id
                FROM public.inspections AS i
                JOIN gis.assets AS a ON a.id = i.asset_id
                WHERE i.assigned_user_id = %s
                  AND i.status = 'scheduled'
            ) AS assigned
            ORDER BY is_overdue DESC, due_date ASC NULLS LAST, title ASC
            LIMIT 15;
            """,
            (current_user.id, current_user.id),
        )
        assigned_rows = cur.fetchall()

    return OperationsDashboardOut(
        domain=current_user.active_domain,
        cards=cards,
        assigned_to_me=[AssignedItemOut.model_validate(r) for r in assigned_rows],
        counts={k: int(v) for k, v in counts_row.items()},
    )


@router.get("/permits", response_model=PermitsDashboardOut)
def get_permits_dashboard(
    current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> PermitsDashboardOut:
    """Return pinned Permits saved-search KPI counts and 'Assigned to Me' review tasks in one round-trip."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                id, domain_id, module, entity_type, name, description,
                filter_config, is_shared, created_by, show_on_dashboard,
                sort_order, created_at, updated_at
            FROM public.saved_searches
            WHERE module = 'permits'
              AND show_on_dashboard = true
            ORDER BY sort_order ASC, is_shared DESC, name ASC;
            """
        )
        search_rows = cur.fetchall()

        cards: list[DashboardCardOut] = []
        for row in search_rows:
            ss = SavedSearchOut.model_validate(row)
            cnt = count_saved_search_matches(
                cur, ss.entity_type, ss.filter_config, current_user.id
            )
            cards.append(DashboardCardOut(saved_search=ss, count=cnt))

        cur.execute(
            """
            SELECT
                (SELECT COUNT(*)::int FROM permitting.permits) AS total_permits,
                (
                    SELECT COUNT(*)::int
                    FROM permitting.permits
                    WHERE status IN ('submitted', 'in_review', 'approved')
                ) AS active_permits,
                (
                    SELECT COUNT(*)::int
                    FROM permitting.permit_tasks
                    WHERE assigned_user_id = %s
                      AND status IN ('pending', 'in_progress', 'revisions_required')
                ) AS assigned_to_me_count;
            """,
            (current_user.id,),
        )
        counts_row = cur.fetchone() or {}

        cur.execute(
            """
            SELECT
                t.id,
                'permit_tasks'::text AS entity_type,
                CONCAT(p.permit_number, ' · ', t.task_name) AS title,
                COALESCE(p.site_address, p.title) AS subtitle,
                t.status,
                NULL::text AS priority,
                t.due_date,
                (
                    t.due_date IS NOT NULL
                    AND t.due_date < CURRENT_DATE
                    AND t.status IN ('pending', 'in_progress', 'revisions_required')
                ) AS is_overdue,
                p.asset_id,
                p.id AS permit_id
            FROM permitting.permit_tasks AS t
            JOIN permitting.permits AS p ON p.id = t.permit_id
            WHERE t.assigned_user_id = %s
              AND t.status IN ('pending', 'in_progress', 'revisions_required')
            ORDER BY is_overdue DESC, t.due_date ASC NULLS LAST, t.step_order ASC
            LIMIT 15;
            """,
            (current_user.id,),
        )
        assigned_rows = cur.fetchall()

    return PermitsDashboardOut(
        domain=current_user.active_domain,
        cards=cards,
        assigned_to_me=[AssignedItemOut.model_validate(r) for r in assigned_rows],
        counts={k: int(v) for k, v in counts_row.items()},
    )
