-- ============================================================================
-- 07_audit_layer.sql — Unified Audit Layer (`public.audit_log`) & Permitting RBAC
-- Run after 01_schema.sql .. 06_automation.sql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Shared Audit Log Table (`public.audit_log`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
    id bigserial PRIMARY KEY,
    schema_name text NOT NULL,
    table_name text NOT NULL,
    record_id text,
    action text NOT NULL
        CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
    -- Intentionally no FK CASCADE so audit history survives user deletions
    changed_by uuid,
    changed_at timestamptz NOT NULL DEFAULT now(),
    old_data jsonb,
    new_data jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_log_target
    ON public.audit_log (schema_name, table_name, record_id, changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_changed_at
    ON public.audit_log (changed_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_changed_by
    ON public.audit_log (changed_by, changed_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Reusable Generic Audit Trigger Function (`public.log_table_changes()`)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_table_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_raw_actor text;
    v_actor uuid;
    v_old jsonb;
    v_new jsonb;
    v_record_id text;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
        RETURN NEW;
    END IF;

    v_raw_actor := NULLIF(BTRIM(current_setting('app.current_user_id', true)), '');
    IF v_raw_actor IS NOT NULL THEN
        BEGIN
            v_actor := v_raw_actor::uuid;
        EXCEPTION
            WHEN invalid_text_representation THEN
                v_actor := NULL;
        END;
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_old := NULL;
        v_new := to_jsonb(NEW);
        v_record_id := v_new ->> 'id';
    ELSIF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD);
        v_new := to_jsonb(NEW);
        v_record_id := COALESCE(v_new ->> 'id', v_old ->> 'id');
    ELSIF TG_OP = 'DELETE' THEN
        v_old := to_jsonb(OLD);
        v_new := NULL;
        v_record_id := v_old ->> 'id';
    END IF;

    INSERT INTO public.audit_log (
        schema_name,
        table_name,
        record_id,
        action,
        changed_by,
        old_data,
        new_data
    )
    VALUES (
        TG_TABLE_SCHEMA,
        TG_TABLE_NAME,
        v_record_id,
        TG_OP,
        v_actor,
        v_old,
        v_new
    );

    RETURN COALESCE(NEW, OLD);
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Attach Audit Triggers to Core GIS & Operational Tables
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_audit_asset_types ON gis.asset_types;
CREATE TRIGGER trg_audit_asset_types
    AFTER INSERT OR UPDATE OR DELETE ON gis.asset_types
    FOR EACH ROW
    EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_assets ON gis.assets;
CREATE TRIGGER trg_audit_assets
    AFTER INSERT OR UPDATE OR DELETE ON gis.assets
    FOR EACH ROW
    EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_inspections ON public.inspections;
CREATE TRIGGER trg_audit_inspections
    AFTER INSERT OR UPDATE OR DELETE ON public.inspections
    FOR EACH ROW
    EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_work_orders ON public.work_orders;
CREATE TRIGGER trg_audit_work_orders
    AFTER INSERT OR UPDATE OR DELETE ON public.work_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.log_table_changes();

-- ----------------------------------------------------------------------------
-- 4. RBAC Extensions on `public.roles` for Permitting & Audit Logs
-- ----------------------------------------------------------------------------
ALTER TABLE public.roles
    ADD COLUMN IF NOT EXISTS can_manage_permits boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS can_review_permits boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS can_manage_permit_config boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS can_process_payments boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS can_view_audit_logs boolean NOT NULL DEFAULT false;

UPDATE public.roles
SET
    can_manage_permits = true,
    can_review_permits = true,
    can_manage_permit_config = true,
    can_process_payments = true,
    can_view_audit_logs = true
WHERE code IN ('ADMIN', 'SUPERVISOR');

UPDATE public.roles
SET
    can_review_permits = true
WHERE code = 'INSPECTOR';

UPDATE public.roles
SET
    can_manage_permits = false,
    can_review_permits = false,
    can_manage_permit_config = false,
    can_process_payments = false,
    can_view_audit_logs = false
WHERE code = 'VIEWER';

COMMIT;
