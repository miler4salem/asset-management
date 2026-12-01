-- ============================================================================
-- 06_automation.sql — Inspection Result Codes, Auto Follow-Up Inspections &
--                     Recurring Asset-Type Maintenance Schedules
-- Run after 01_schema.sql, 02_triggers.sql, 03_seed.sql, 04_users_roles.sql,
-- and 05_auth.sql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Inspection Result Codes (with optional auto follow-up inspection rules)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inspection_result_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    label text NOT NULL,
    description text,
    color text NOT NULL DEFAULT '#64748b'
        CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    auto_create_inspection boolean NOT NULL DEFAULT false,
    followup_interval_days integer
        CHECK (followup_interval_days IS NULL OR followup_interval_days BETWEEN 1 AND 3650),
    followup_notes text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_result_codes_followup_days
        CHECK (NOT auto_create_inspection OR followup_interval_days IS NOT NULL)
);

DROP TRIGGER IF EXISTS trg_inspection_result_codes_updated_at
    ON public.inspection_result_codes;
CREATE TRIGGER trg_inspection_result_codes_updated_at
    BEFORE UPDATE ON public.inspection_result_codes
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. Recurring Maintenance Schedules per Asset Type (Inspections or Work Orders)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.maintenance_schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    asset_type_id uuid NOT NULL REFERENCES gis.asset_types(id) ON DELETE CASCADE,
    task_type text NOT NULL
        CHECK (task_type IN ('inspection', 'work_order')),
    interval_days integer NOT NULL
        CHECK (interval_days BETWEEN 1 AND 3650),
    next_run_date date NOT NULL DEFAULT CURRENT_DATE,
    last_run_at timestamptz,
    default_title text,
    default_priority text NOT NULL DEFAULT 'medium'
        CHECK (default_priority IN ('low', 'medium', 'high', 'critical')),
    default_inspector_name text,
    default_notes text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_maintenance_schedules_active_due
    ON public.maintenance_schedules (is_active, next_run_date);

CREATE INDEX IF NOT EXISTS idx_maintenance_schedules_asset_type
    ON public.maintenance_schedules (asset_type_id);

DROP TRIGGER IF EXISTS trg_maintenance_schedules_updated_at
    ON public.maintenance_schedules;
CREATE TRIGGER trg_maintenance_schedules_updated_at
    BEFORE UPDATE ON public.maintenance_schedules
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Extend `public.inspections` for Scheduled Status, Result Codes & Lineage
-- ----------------------------------------------------------------------------
ALTER TABLE public.inspections
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'completed',
    ADD COLUMN IF NOT EXISTS due_date date,
    ADD COLUMN IF NOT EXISTS result_code_id uuid
        REFERENCES public.inspection_result_codes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS schedule_id uuid
        REFERENCES public.maintenance_schedules(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS triggered_by_inspection_id uuid
        REFERENCES public.inspections(id) ON DELETE SET NULL;

ALTER TABLE public.inspections
    ALTER COLUMN condition_score DROP NOT NULL,
    ALTER COLUMN inspected_at DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_inspections_status'
    ) THEN
        ALTER TABLE public.inspections
            ADD CONSTRAINT chk_inspections_status
            CHECK (status IN ('scheduled', 'completed', 'cancelled'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_inspections_completed_score'
    ) THEN
        ALTER TABLE public.inspections
            ADD CONSTRAINT chk_inspections_completed_score
            CHECK (status != 'completed' OR condition_score IS NOT NULL);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_inspections_status_due
    ON public.inspections (status, due_date);

CREATE INDEX IF NOT EXISTS idx_inspections_schedule_id
    ON public.inspections (schedule_id)
    WHERE schedule_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inspections_triggered_by
    ON public.inspections (triggered_by_inspection_id)
    WHERE triggered_by_inspection_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. Extend `public.work_orders` with Schedule Lineage
-- ----------------------------------------------------------------------------
ALTER TABLE public.work_orders
    ADD COLUMN IF NOT EXISTS schedule_id uuid
        REFERENCES public.maintenance_schedules(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_work_orders_schedule_id
    ON public.work_orders (schedule_id)
    WHERE schedule_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 5. Update Condition-Score Sync Trigger to Only Use `completed` Inspections
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_asset_condition_score()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_asset_id uuid;
    v_latest_score smallint;
BEGIN
    v_asset_id := COALESCE(NEW.asset_id, OLD.asset_id);

    SELECT i.condition_score
    INTO v_latest_score
    FROM public.inspections AS i
    WHERE i.asset_id = v_asset_id
      AND i.status = 'completed'
      AND i.condition_score IS NOT NULL
    ORDER BY COALESCE(i.inspected_at, i.created_at) DESC, i.created_at DESC
    LIMIT 1;

    UPDATE gis.assets
    SET condition_score = v_latest_score
    WHERE id = v_asset_id;

    IF TG_OP = 'UPDATE' AND OLD.asset_id IS DISTINCT FROM NEW.asset_id THEN
        SELECT i.condition_score
        INTO v_latest_score
        FROM public.inspections AS i
        WHERE i.asset_id = OLD.asset_id
          AND i.status = 'completed'
          AND i.condition_score IS NOT NULL
        ORDER BY COALESCE(i.inspected_at, i.created_at) DESC, i.created_at DESC
        LIMIT 1;

        UPDATE gis.assets
        SET condition_score = v_latest_score
        WHERE id = OLD.asset_id;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_inspections_sync_condition ON public.inspections;
CREATE TRIGGER trg_inspections_sync_condition
    AFTER INSERT OR UPDATE OF asset_id, status, condition_score, inspected_at OR DELETE
    ON public.inspections
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_asset_condition_score();

-- ----------------------------------------------------------------------------
-- 6. Seed Default Inspection Result Codes & Sample Roanoke Schedules
-- ----------------------------------------------------------------------------
INSERT INTO public.inspection_result_codes (
    code,
    label,
    description,
    color,
    auto_create_inspection,
    followup_interval_days,
    followup_notes,
    is_active
)
VALUES
    (
        'PASS',
        'Pass — Normal',
        'Asset meets municipal operational standards; no follow-up required.',
        '#10b981',
        false,
        NULL,
        NULL,
        true
    ),
    (
        'MONITOR',
        'Monitor — Watchlist',
        'Minor wear noted; schedule a routine follow-up inspection in 90 days.',
        '#0ea5e9',
        true,
        90,
        'Auto-scheduled 90-day monitoring re-inspection.',
        true
    ),
    (
        'MINOR_DEFECT',
        'Minor Defect — Re-Inspect (30d)',
        'Non-critical defect observed; auto-schedule a 30-day follow-up inspection.',
        '#f59e0b',
        true,
        30,
        'Auto-scheduled 30-day verification inspection following minor defect.',
        true
    ),
    (
        'REINSPECT_REQUIRED',
        'Re-Inspection Required (14d)',
        'Condition requires prompt verification; auto-schedule follow-up in 14 days.',
        '#f97316',
        true,
        14,
        'Auto-scheduled 14-day follow-up re-inspection.',
        true
    ),
    (
        'FAIL_CRITICAL',
        'Fail — Critical (7d Follow-Up)',
        'Critical failure or hazard; auto-schedule urgent 7-day follow-up inspection.',
        '#ef4444',
        true,
        7,
        'Auto-scheduled urgent 7-day verification inspection after critical failure.',
        true
    )
ON CONFLICT (code) DO NOTHING;

WITH schedule_seed (
    name,
    type_code,
    task_type,
    interval_days,
    next_run_date,
    default_title,
    default_priority,
    default_inspector_name,
    default_notes
) AS (
    VALUES
        (
            'Annual Fire Hydrant Flow Inspection',
            'HYDRANT',
            'inspection',
            365,
            CURRENT_DATE + 30,
            NULL,
            'medium',
            'Water Operations Crew',
            'Annual static pressure, flush, and valve lubrication check.'
        ),
        (
            'Semi-Annual Storm Catch Basin Cleaning',
            'CATCH_BASIN',
            'work_order',
            180,
            CURRENT_DATE + 14,
            'Scheduled Catch Basin Sump Cleaning & Grate Check',
            'medium',
            NULL,
            'Vac-clean sump sediment and inspect curb inlet grate alignment.'
        )
)
INSERT INTO public.maintenance_schedules (
    name,
    asset_type_id,
    task_type,
    interval_days,
    next_run_date,
    default_title,
    default_priority,
    default_inspector_name,
    default_notes,
    is_active
)
SELECT
    s.name,
    t.id,
    s.task_type,
    s.interval_days,
    s.next_run_date,
    s.default_title,
    s.default_priority,
    s.default_inspector_name,
    s.default_notes,
    true
FROM schedule_seed AS s
JOIN gis.asset_types AS t
    ON t.code = s.type_code
WHERE NOT EXISTS (
    SELECT 1
    FROM public.maintenance_schedules AS existing
    WHERE existing.asset_type_id = t.id
      AND existing.name = s.name
);

COMMIT;
