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
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                COUNT(*)::int AS total_assets,
                COUNT(*) FILTER (
                    WHERE status IN ('needs_repair', 'out_of_service')
                       OR (condition_score IS NOT NULL AND condition_score <= 2)
                )::int AS assets_needing_attention,
                ROUND(AVG(condition_score)::numeric, 2)::float AS average_condition_score,
                COUNT(*) FILTER (WHERE status = 'active')::int AS status_active,
                COUNT(*) FILTER (WHERE status = 'needs_repair')::int AS status_needs_repair,
                COUNT(*) FILTER (WHERE status = 'out_of_service')::int AS status_out_of_service,
                COUNT(*) FILTER (WHERE status = 'retired')::int AS status_retired,
                COUNT(*) FILTER (WHERE condition_score = 1)::int AS cond_1,
                COUNT(*) FILTER (WHERE condition_score = 2)::int AS cond_2,
                COUNT(*) FILTER (WHERE condition_score = 3)::int AS cond_3,
                COUNT(*) FILTER (WHERE condition_score = 4)::int AS cond_4,
                COUNT(*) FILTER (WHERE condition_score = 5)::int AS cond_5,
                COUNT(*) FILTER (WHERE condition_score IS NULL)::int AS cond_uninspected
            FROM gis.assets;
            """
        )
        asset_totals = cur.fetchone() or {
            "total_assets": 0,
            "assets_needing_attention": 0,
            "average_condition_score": None,
            "status_active": 0,
            "status_needs_repair": 0,
            "status_out_of_service": 0,
            "status_retired": 0,
            "cond_1": 0,
            "cond_2": 0,
            "cond_3": 0,
            "cond_4": 0,
            "cond_5": 0,
            "cond_uninspected": 0,
        }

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
                )::float AS total_open_estimated_cost,
                COUNT(*) FILTER (
                    WHERE status IN ('open', 'in_progress') AND priority = 'low'
                )::int AS open_low,
                COUNT(*) FILTER (
                    WHERE status IN ('open', 'in_progress') AND priority = 'medium'
                )::int AS open_medium,
                COUNT(*) FILTER (
                    WHERE status IN ('open', 'in_progress') AND priority = 'high'
                )::int AS open_high,
                COUNT(*) FILTER (
                    WHERE status IN ('open', 'in_progress') AND priority = 'critical'
                )::int AS open_critical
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
            "open_low": 0,
            "open_medium": 0,
            "open_high": 0,
            "open_critical": 0,
        }

    by_status = {
        "active": asset_totals["status_active"],
        "needs_repair": asset_totals["status_needs_repair"],
        "out_of_service": asset_totals["status_out_of_service"],
        "retired": asset_totals["status_retired"],
    }
    by_condition = {
        "1": asset_totals["cond_1"],
        "2": asset_totals["cond_2"],
        "3": asset_totals["cond_3"],
        "4": asset_totals["cond_4"],
        "5": asset_totals["cond_5"],
        "uninspected": asset_totals["cond_uninspected"],
    }
    open_by_priority = {
        "low": wo_totals["open_low"],
        "medium": wo_totals["open_medium"],
        "high": wo_totals["open_high"],
        "critical": wo_totals["open_critical"],
    }

    return MetricsSummaryOut(
        total_assets=asset_totals["total_assets"],
        assets_needing_attention=asset_totals["assets_needing_attention"],
        average_condition_score=asset_totals["average_condition_score"],
        by_status=by_status,
        by_condition=by_condition,
        by_asset_type=by_asset_type,
        work_orders=WorkOrderMetricsOut(
            total=wo_totals["total"],
            open=wo_totals["open"],
            in_progress=wo_totals["in_progress"],
            completed=wo_totals["completed"],
            cancelled=wo_totals["cancelled"],
            overdue=wo_totals["overdue"],
            total_open_estimated_cost=wo_totals["total_open_estimated_cost"],
            open_by_priority=open_by_priority,
        ),
    )
