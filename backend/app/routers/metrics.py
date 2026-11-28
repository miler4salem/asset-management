import psycopg
from fastapi import APIRouter, Depends

from app.auth import CurrentUser, get_current_user
from app.db import get_db
from app.schemas import AssetTypeMetricOut, MetricsSummaryOut, WorkOrderMetricsOut

router = APIRouter(prefix="/api/metrics", tags=["Metrics"])


@router.get("/summary", response_model=MetricsSummaryOut)
def get_metrics_summary(
    _current_user: CurrentUser = Depends(get_current_user),
    conn: psycopg.Connection = Depends(get_db),
) -> MetricsSummaryOut:
    """Return aggregate asset, condition, and work-order metrics for KPI cards."""
    by_status = {
        "active": 0,
        "needs_repair": 0,
        "out_of_service": 0,
        "retired": 0,
    }
    by_condition = {
        "1": 0,
        "2": 0,
        "3": 0,
        "4": 0,
        "5": 0,
        "uninspected": 0,
    }
    open_by_priority = {
        "low": 0,
        "medium": 0,
        "high": 0,
        "critical": 0,
    }

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                COUNT(*)::int AS total_assets,
                COUNT(*) FILTER (
                    WHERE status IN ('needs_repair', 'out_of_service')
                       OR (condition_score IS NOT NULL AND condition_score <= 2)
                )::int AS assets_needing_attention,
                ROUND(AVG(condition_score)::numeric, 2)::float AS average_condition_score
            FROM gis.assets;
            """
        )
        asset_totals = cur.fetchone() or {
            "total_assets": 0,
            "assets_needing_attention": 0,
            "average_condition_score": None,
        }

        cur.execute(
            """
            SELECT status, COUNT(*)::int AS cnt
            FROM gis.assets
            GROUP BY status;
            """
        )
        for row in cur.fetchall():
            by_status[row["status"]] = row["cnt"]

        cur.execute(
            """
            SELECT COALESCE(condition_score::text, 'uninspected') AS bucket, COUNT(*)::int AS cnt
            FROM gis.assets
            GROUP BY bucket;
            """
        )
        for row in cur.fetchall():
            by_condition[row["bucket"]] = row["cnt"]

        cur.execute(
            """
            SELECT
                at.id,
                at.code,
                at.label,
                at.color,
                COUNT(a.id)::int AS count
            FROM gis.asset_types AS at
            LEFT JOIN gis.assets AS a
                ON a.asset_type_id = at.id
            WHERE at.is_active = true
            GROUP BY at.id
            ORDER BY at.label ASC;
            """
        )
        by_asset_type = [AssetTypeMetricOut.model_validate(row) for row in cur.fetchall()]

        cur.execute(
            """
            SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'open')::int AS open,
                COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
                COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
                COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
                COUNT(*) FILTER (
                    WHERE due_date IS NOT NULL
                      AND due_date < CURRENT_DATE
                      AND status IN ('open', 'in_progress')
                )::int AS overdue,
                COALESCE(
                    SUM(estimated_cost) FILTER (WHERE status IN ('open', 'in_progress')),
                    0
                )::float AS total_open_estimated_cost
            FROM public.work_orders;
            """
        )
        wo_totals = cur.fetchone() or {
            "total": 0,
            "open": 0,
            "in_progress": 0,
            "completed": 0,
            "cancelled": 0,
            "overdue": 0,
            "total_open_estimated_cost": 0.0,
        }

        cur.execute(
            """
            SELECT priority, COUNT(*)::int AS cnt
            FROM public.work_orders
            WHERE status IN ('open', 'in_progress')
            GROUP BY priority;
            """
        )
        for row in cur.fetchall():
            open_by_priority[row["priority"]] = row["cnt"]

    return MetricsSummaryOut(
        total_assets=asset_totals["total_assets"],
        assets_needing_attention=asset_totals["assets_needing_attention"],
        average_condition_score=asset_totals["average_condition_score"],
        by_status=by_status,
        by_condition=by_condition,
        by_asset_type=by_asset_type,
        work_orders=WorkOrderMetricsOut(
            **wo_totals,
            open_by_priority=open_by_priority,
        ),
    )
