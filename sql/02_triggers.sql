-- ============================================================================
-- 02_triggers.sql — Automatic `updated_at` & condition-score sync triggers
-- ============================================================================

-- 1. Keep `updated_at` current on row modifications
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_asset_types_updated_at ON gis.asset_types;
CREATE TRIGGER trg_asset_types_updated_at
    BEFORE UPDATE ON gis.asset_types
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_assets_updated_at ON gis.assets;
CREATE TRIGGER trg_assets_updated_at
    BEFORE UPDATE ON gis.assets
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_work_orders_updated_at ON public.work_orders;
CREATE TRIGGER trg_work_orders_updated_at
    BEFORE UPDATE ON public.work_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- 2. Sync `gis.assets.condition_score` from the latest inspection row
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
    ORDER BY i.inspected_at DESC, i.created_at DESC
    LIMIT 1;

    UPDATE gis.assets
    SET condition_score = v_latest_score,
        updated_at = now()
    WHERE id = v_asset_id;

    -- If an inspection was reassigned to a different asset, recompute the old asset too
    IF TG_OP = 'UPDATE' AND OLD.asset_id IS DISTINCT FROM NEW.asset_id THEN
        SELECT i.condition_score
        INTO v_latest_score
        FROM public.inspections AS i
        WHERE i.asset_id = OLD.asset_id
        ORDER BY i.inspected_at DESC, i.created_at DESC
        LIMIT 1;

        UPDATE gis.assets
        SET condition_score = v_latest_score,
            updated_at = now()
        WHERE id = OLD.asset_id;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_inspections_sync_condition ON public.inspections;
CREATE TRIGGER trg_inspections_sync_condition
    AFTER INSERT OR UPDATE OF asset_id, condition_score, inspected_at OR DELETE
    ON public.inspections
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_asset_condition_score();
