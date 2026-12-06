-- ============================================================================
-- 11_domains_rls_and_operations.sql — Multi-Department RLS, Non-Asset Work
--   Orders, Assignees, Saved Search Dashboards, Audit Pruning & Seed Data
-- Run after 01_schema.sql .. 10_permitting_seed.sql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Domains & User-Domain Mapping (`public` schema)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.domains (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    name text NOT NULL,
    description text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_domains_updated_at ON public.domains;
CREATE TRIGGER trg_domains_updated_at
    BEFORE UPDATE ON public.domains
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.user_domains (
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    domain_id uuid NOT NULL REFERENCES public.domains(id) ON DELETE RESTRICT,
    is_default boolean NOT NULL DEFAULT false,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, domain_id)
);

CREATE INDEX IF NOT EXISTS idx_user_domains_domain_id
    ON public.user_domains (domain_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_domains_one_default
    ON public.user_domains (user_id)
    WHERE is_default = true;

-- Seed default municipal departments
INSERT INTO public.domains (code, name, description, is_active)
VALUES
    (
        'STORMWATER',
        'Stormwater Management',
        'Municipal storm drainage infrastructure, hydrants, catch basins, inspections, and repairs.',
        true
    ),
    (
        'SOLID_WASTE',
        'Solid Waste & Fleet',
        'Sanitation routes, dumpster pad maintenance, cart deliveries, and fleet service orders.',
        true
    ),
    (
        'FACILITIES',
        'Facilities Management',
        'Municipal buildings, HVAC, electrical, and non-GIS facility maintenance requests.',
        true
    ),
    (
        'PERMITTING',
        'Permitting & Development',
        'Building, zoning, right-of-way permits, contractor licenses, reviews, and fee collection.',
        true
    )
ON CONFLICT (code) DO NOTHING;

-- Link existing users to all active departments with STORMWATER as initial default
INSERT INTO public.user_domains (user_id, domain_id, is_default)
SELECT
    u.id,
    d.id,
    (
        d.code = 'STORMWATER'
        AND NOT EXISTS (
            SELECT 1
            FROM public.user_domains AS existing_def
            WHERE existing_def.user_id = u.id
              AND existing_def.is_default = true
        )
    ) AS is_default
FROM public.users AS u
CROSS JOIN public.domains AS d
ON CONFLICT (user_id, domain_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Sequence for Collision-Free GIS Asset Tags (`gis.asset_tag_seq`)
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS gis.asset_tag_seq
    START WITH 1
    INCREMENT BY 1;

SELECT setval(
    'gis.asset_tag_seq',
    GREATEST(100, (SELECT COUNT(*) + 1 FROM gis.assets)),
    true
);

-- ----------------------------------------------------------------------------
-- 3. Add `domain_id` to All Domain-Scoped Tables & Backfill Existing Rows
-- ----------------------------------------------------------------------------
ALTER TABLE gis.asset_types
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE gis.assets
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE public.maintenance_schedules
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE public.inspections
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE public.work_orders
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;

ALTER TABLE permitting.permit_types
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.permit_subtypes
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.workflow_task_templates
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.fee_schedules
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.permits
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.permit_people
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.permit_tasks
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.permit_fees
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;
ALTER TABLE permitting.permit_payments
    ADD COLUMN IF NOT EXISTS domain_id uuid REFERENCES public.domains(id) ON DELETE RESTRICT;

ALTER TABLE public.audit_log
    ADD COLUMN IF NOT EXISTS domain_id uuid;

CREATE INDEX IF NOT EXISTS idx_audit_log_domain
    ON public.audit_log (domain_id, changed_at DESC);

-- Backfill existing records cleanly before NOT NULL & RLS enforcement
DO $$
DECLARE
    v_stormwater_id uuid;
    v_permitting_id uuid;
BEGIN
    SELECT id INTO v_stormwater_id FROM public.domains WHERE code = 'STORMWATER';
    SELECT id INTO v_permitting_id FROM public.domains WHERE code = 'PERMITTING';

    UPDATE gis.asset_types SET domain_id = v_stormwater_id WHERE domain_id IS NULL;
    UPDATE gis.assets SET domain_id = v_stormwater_id WHERE domain_id IS NULL;
    UPDATE public.maintenance_schedules SET domain_id = v_stormwater_id WHERE domain_id IS NULL;
    UPDATE public.inspections SET domain_id = v_stormwater_id WHERE domain_id IS NULL;
    UPDATE public.work_orders SET domain_id = v_stormwater_id WHERE domain_id IS NULL;

    UPDATE permitting.permit_types SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.permit_subtypes SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.workflow_task_templates SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.fee_schedules SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.permits SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.permit_people SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.permit_tasks SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.permit_fees SET domain_id = v_permitting_id WHERE domain_id IS NULL;
    UPDATE permitting.permit_payments SET domain_id = v_permitting_id WHERE domain_id IS NULL;
END $$;

-- Enforce NOT NULL & transaction-local GUC default on all domain-scoped tables
DO $$
DECLARE
    v_tbl text;
    v_tables text[] := ARRAY[
        'gis.asset_types',
        'gis.assets',
        'public.maintenance_schedules',
        'public.inspections',
        'public.work_orders',
        'permitting.permit_types',
        'permitting.permit_subtypes',
        'permitting.workflow_task_templates',
        'permitting.fee_schedules',
        'permitting.permits',
        'permitting.permit_people',
        'permitting.permit_tasks',
        'permitting.permit_fees',
        'permitting.permit_payments'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        EXECUTE format(
            'ALTER TABLE %s ALTER COLUMN domain_id SET NOT NULL, ALTER COLUMN domain_id SET DEFAULT NULLIF(BTRIM(current_setting(''app.current_domain_id'', true)), '''')::uuid;',
            v_tbl
        );
    END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_asset_types_domain ON gis.asset_types (domain_id, is_active);
CREATE INDEX IF NOT EXISTS idx_assets_domain ON gis.assets (domain_id, asset_type_id, status);
CREATE INDEX IF NOT EXISTS idx_maintenance_schedules_domain ON public.maintenance_schedules (domain_id, is_active, next_run_date);
CREATE INDEX IF NOT EXISTS idx_inspections_domain ON public.inspections (domain_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_work_orders_domain ON public.work_orders (domain_id, status, priority);
CREATE INDEX IF NOT EXISTS idx_permit_types_domain ON permitting.permit_types (domain_id, is_active);
CREATE INDEX IF NOT EXISTS idx_permit_subtypes_domain ON permitting.permit_subtypes (domain_id, permit_type_id);
CREATE INDEX IF NOT EXISTS idx_workflow_templates_domain ON permitting.workflow_task_templates (domain_id, permit_subtype_id);
CREATE INDEX IF NOT EXISTS idx_fee_schedules_domain ON permitting.fee_schedules (domain_id, permit_subtype_id);
CREATE INDEX IF NOT EXISTS idx_permits_domain ON permitting.permits (domain_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_permit_people_domain ON permitting.permit_people (domain_id, permit_id);
CREATE INDEX IF NOT EXISTS idx_permit_tasks_domain ON permitting.permit_tasks (domain_id, permit_id, assigned_user_id);
CREATE INDEX IF NOT EXISTS idx_permit_fees_domain ON permitting.permit_fees (domain_id, permit_id);
CREATE INDEX IF NOT EXISTS idx_permit_payments_domain ON permitting.permit_payments (domain_id, permit_id);

-- Replace global single-column unique constraints with domain-scoped uniqueness
DO $$
DECLARE
    v_con text;
BEGIN
    -- gis.asset_types(code) -> (domain_id, code)
    SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'gis' AND t.relname = 'asset_types'
      AND c.contype = 'u' AND array_length(c.conkey, 1) = 1
      AND EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1] AND a.attname = 'code'
      );
    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE gis.asset_types DROP CONSTRAINT %I;', v_con);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_asset_types_domain_code') THEN
        ALTER TABLE gis.asset_types ADD CONSTRAINT uq_asset_types_domain_code UNIQUE (domain_id, code);
    END IF;

    -- gis.assets(asset_tag) -> (domain_id, asset_tag)
    SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'gis' AND t.relname = 'assets'
      AND c.contype = 'u' AND array_length(c.conkey, 1) = 1
      AND EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1] AND a.attname = 'asset_tag'
      );
    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE gis.assets DROP CONSTRAINT %I;', v_con);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_assets_domain_tag') THEN
        ALTER TABLE gis.assets ADD CONSTRAINT uq_assets_domain_tag UNIQUE (domain_id, asset_tag);
    END IF;

    -- permitting.permit_types(code) -> (domain_id, code)
    SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'permitting' AND t.relname = 'permit_types'
      AND c.contype = 'u' AND array_length(c.conkey, 1) = 1
      AND EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1] AND a.attname = 'code'
      );
    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE permitting.permit_types DROP CONSTRAINT %I;', v_con);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_permit_types_domain_code') THEN
        ALTER TABLE permitting.permit_types ADD CONSTRAINT uq_permit_types_domain_code UNIQUE (domain_id, code);
    END IF;

    -- permitting.permit_subtypes(code) -> (domain_id, code)
    SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'permitting' AND t.relname = 'permit_subtypes'
      AND c.contype = 'u' AND array_length(c.conkey, 1) = 1
      AND EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1] AND a.attname = 'code'
      );
    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE permitting.permit_subtypes DROP CONSTRAINT %I;', v_con);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_permit_subtypes_domain_code') THEN
        ALTER TABLE permitting.permit_subtypes ADD CONSTRAINT uq_permit_subtypes_domain_code UNIQUE (domain_id, code);
    END IF;

    -- permitting.permits(permit_number) -> (domain_id, permit_number)
    SELECT c.conname INTO v_con
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'permitting' AND t.relname = 'permits'
      AND c.contype = 'u' AND array_length(c.conkey, 1) = 1
      AND EXISTS (
          SELECT 1 FROM pg_attribute a
          WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1] AND a.attname = 'permit_number'
      );
    IF v_con IS NOT NULL THEN
        EXECUTE format('ALTER TABLE permitting.permits DROP CONSTRAINT %I;', v_con);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_permits_domain_number') THEN
        ALTER TABLE permitting.permits ADD CONSTRAINT uq_permits_domain_number UNIQUE (domain_id, permit_number);
    END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Non-Asset Work Orders & `assigned_user_id` Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.work_orders
    ALTER COLUMN asset_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS site_address text,
    ADD COLUMN IF NOT EXISTS longitude double precision,
    ADD COLUMN IF NOT EXISTS latitude double precision,
    ADD COLUMN IF NOT EXISTS geom extensions.geometry(Point, 4326);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_lon_range') THEN
        ALTER TABLE public.work_orders
            ADD CONSTRAINT chk_work_orders_lon_range
            CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_lat_range') THEN
        ALTER TABLE public.work_orders
            ADD CONSTRAINT chk_work_orders_lat_range
            CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_work_orders_coords_pair') THEN
        ALTER TABLE public.work_orders
            ADD CONSTRAINT chk_work_orders_coords_pair
            CHECK ((longitude IS NULL) = (latitude IS NULL));
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sync_work_order_geom()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.longitude IS NULL
       AND NEW.latitude IS NULL
       AND (OLD.longitude IS NOT NULL OR OLD.latitude IS NOT NULL) THEN
        NEW.geom := NULL;
    ELSIF NEW.longitude IS NOT NULL AND NEW.latitude IS NOT NULL THEN
        NEW.geom := extensions.ST_SetSRID(
            extensions.ST_MakePoint(NEW.longitude, NEW.latitude),
            4326
        );
    ELSIF NEW.geom IS NOT NULL THEN
        NEW.longitude := extensions.ST_X(NEW.geom);
        NEW.latitude := extensions.ST_Y(NEW.geom);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_work_orders_sync_geom ON public.work_orders;
CREATE TRIGGER trg_work_orders_sync_geom
    BEFORE INSERT OR UPDATE ON public.work_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_work_order_geom();

CREATE INDEX IF NOT EXISTS idx_work_orders_assigned
    ON public.work_orders (domain_id, assigned_user_id, status);

CREATE INDEX IF NOT EXISTS idx_work_orders_geom
    ON public.work_orders USING GIST (geom)
    WHERE geom IS NOT NULL;

ALTER TABLE public.inspections
    ADD COLUMN IF NOT EXISTS assigned_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_inspections_assigned
    ON public.inspections (domain_id, assigned_user_id, status);

-- ----------------------------------------------------------------------------
-- 5. Saved Searches Table (`public.saved_searches`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.saved_searches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    domain_id uuid NOT NULL REFERENCES public.domains(id) ON DELETE CASCADE
        DEFAULT NULLIF(BTRIM(current_setting('app.current_domain_id', true)), '')::uuid,
    module text NOT NULL
        CHECK (module IN ('operations', 'permits')),
    entity_type text NOT NULL
        CHECK (entity_type IN ('work_orders', 'inspections', 'permits', 'permit_tasks')),
    name text NOT NULL,
    description text,
    filter_config jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(filter_config) = 'object'),
    is_shared boolean NOT NULL DEFAULT false,
    created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    show_on_dashboard boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_searches_dashboard
    ON public.saved_searches (domain_id, module, show_on_dashboard, sort_order);

CREATE INDEX IF NOT EXISTS idx_saved_searches_creator
    ON public.saved_searches (domain_id, created_by);

DROP TRIGGER IF EXISTS trg_saved_searches_updated_at ON public.saved_searches;
CREATE TRIGGER trg_saved_searches_updated_at
    BEFORE UPDATE ON public.saved_searches
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. Security Invoker Views, Workflow Domain Propagation, Audit Pruning &
--    Global Row-Count Helper for Guardrails under RLS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW permitting.v_permit_balances
WITH (security_invoker = true) AS
SELECT
    p.id AS permit_id,
    COALESCE(f.total_assessed, 0.00)::numeric(12, 2) AS total_assessed,
    COALESCE(f.total_waived, 0.00)::numeric(12, 2) AS total_waived,
    COALESCE(f.required_assessed, 0.00)::numeric(12, 2) AS required_assessed,
    COALESCE(pay.total_paid, 0.00)::numeric(12, 2) AS total_paid,
    GREATEST(
        COALESCE(f.total_assessed, 0.00) - COALESCE(pay.total_paid, 0.00),
        0.00
    )::numeric(12, 2) AS balance_due,
    COALESCE(f.unpaid_required_count, 0)::integer AS unpaid_required_count
FROM permitting.permits AS p
LEFT JOIN (
    SELECT
        permit_id,
        SUM(amount_assessed) FILTER (WHERE status <> 'waived') AS total_assessed,
        SUM(amount_assessed) FILTER (WHERE status = 'waived') AS total_waived,
        SUM(amount_assessed) FILTER (WHERE is_required AND status <> 'waived') AS required_assessed,
        COUNT(*) FILTER (WHERE is_required AND status = 'unpaid') AS unpaid_required_count
    FROM permitting.permit_fees
    GROUP BY permit_id
) AS f
    ON f.permit_id = p.id
LEFT JOIN (
    SELECT
        permit_id,
        SUM(amount_paid) AS total_paid
    FROM permitting.permit_payments
    GROUP BY permit_id
) AS pay
    ON pay.permit_id = p.id;

-- Ensure auto-instantiated tasks and fees explicitly copy NEW.domain_id
CREATE OR REPLACE FUNCTION permitting.instantiate_permit_workflow_and_fees()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.status = 'submitted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'submitted') THEN
        IF NOT EXISTS (
            SELECT 1 FROM permitting.permit_tasks WHERE permit_id = NEW.id
        ) THEN
            INSERT INTO permitting.permit_tasks (
                domain_id,
                permit_id,
                template_id,
                step_order,
                task_name,
                assigned_role_code,
                is_blocking,
                due_date
            )
            SELECT
                NEW.domain_id,
                NEW.id,
                wt.id,
                wt.step_order,
                wt.task_name,
                wt.assigned_role_code,
                wt.is_blocking,
                CASE
                    WHEN wt.default_due_days IS NOT NULL THEN CURRENT_DATE + wt.default_due_days
                    ELSE NULL
                END
            FROM permitting.workflow_task_templates AS wt
            WHERE wt.permit_subtype_id = NEW.permit_subtype_id
              AND wt.is_active = true
            ORDER BY wt.step_order ASC, wt.created_at ASC;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM permitting.permit_fees WHERE permit_id = NEW.id
        ) THEN
            INSERT INTO permitting.permit_fees (
                domain_id,
                permit_id,
                fee_schedule_id,
                fee_code,
                description,
                amount_assessed,
                is_required,
                status
            )
            SELECT
                NEW.domain_id,
                NEW.id,
                fs.id,
                fs.fee_code,
                fs.description,
                CASE fs.calculation_type
                    WHEN 'flat' THEN fs.base_amount
                    WHEN 'per_sqft' THEN ROUND(fs.base_amount * COALESCE(NEW.square_footage, 0), 2)
                    WHEN 'percentage' THEN ROUND((fs.base_amount / 100.0) * COALESCE(NEW.valuation, 0), 2)
                    ELSE fs.base_amount
                END,
                fs.is_required,
                'unpaid'
            FROM permitting.fee_schedules AS fs
            WHERE fs.permit_subtype_id = NEW.permit_subtype_id
              AND fs.is_active = true
            ORDER BY fs.is_required DESC, fs.fee_code ASC;
        END IF;
    END IF;

    RETURN NULL;
END;
$$;

-- Self-pruning ring buffer for public.audit_log (caps storage well under Neon 1 GB)
CREATE OR REPLACE FUNCTION public.prune_audit_log(p_keep_rows integer DEFAULT 20000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_cutoff_id bigint;
    v_deleted integer := 0;
BEGIN
    IF p_keep_rows IS NULL OR p_keep_rows < 100 THEN
        RETURN 0;
    END IF;

    SELECT id
    INTO v_cutoff_id
    FROM public.audit_log
    ORDER BY id DESC
    OFFSET p_keep_rows
    LIMIT 1;

    IF v_cutoff_id IS NOT NULL THEN
        DELETE FROM public.audit_log
        WHERE id <= v_cutoff_id;
        GET DIAGNOSTICS v_deleted = ROW_COUNT;
    END IF;

    RETURN v_deleted;
END;
$$;

-- Update generic audit trigger to capture domain_id and periodically prune old rows
CREATE OR REPLACE FUNCTION public.log_table_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_raw_actor text;
    v_actor uuid;
    v_raw_domain text;
    v_domain_id uuid;
    v_old jsonb;
    v_new jsonb;
    v_record_id text;
    v_inserted_id bigint;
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

    v_raw_domain := NULLIF(
        BTRIM(
            COALESCE(
                v_new ->> 'domain_id',
                v_old ->> 'domain_id',
                current_setting('app.current_domain_id', true)
            )
        ),
        ''
    );
    IF v_raw_domain IS NOT NULL THEN
        BEGIN
            v_domain_id := v_raw_domain::uuid;
        EXCEPTION
            WHEN invalid_text_representation THEN
                v_domain_id := NULL;
        END;
    END IF;

    INSERT INTO public.audit_log (
        schema_name,
        table_name,
        record_id,
        action,
        changed_by,
        domain_id,
        old_data,
        new_data
    )
    VALUES (
        TG_TABLE_SCHEMA,
        TG_TABLE_NAME,
        v_record_id,
        TG_OP,
        v_actor,
        v_domain_id,
        v_old,
        v_new
    )
    RETURNING id INTO v_inserted_id;

    -- Periodically trim audit log to the latest 20,000 entries
    IF v_inserted_id IS NOT NULL AND (v_inserted_id % 250 = 0) THEN
        PERFORM public.prune_audit_log(20000);
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

-- Global row-count helper so guardrails.py enforces ceilings across all domains even under RLS
CREATE OR REPLACE FUNCTION public.get_global_table_row_count(p_resource_key text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, gis, permitting, pg_catalog
AS $$
DECLARE
    v_cnt integer;
BEGIN
    CASE p_resource_key
        WHEN 'asset_types' THEN SELECT COUNT(*)::int INTO v_cnt FROM gis.asset_types;
        WHEN 'assets' THEN SELECT COUNT(*)::int INTO v_cnt FROM gis.assets;
        WHEN 'inspections' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.inspections;
        WHEN 'work_orders' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.work_orders;
        WHEN 'users' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.users;
        WHEN 'roles' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.roles;
        WHEN 'result_codes' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.inspection_result_codes;
        WHEN 'schedules' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.maintenance_schedules;
        WHEN 'permit_types' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.permit_types;
        WHEN 'permit_subtypes' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.permit_subtypes;
        WHEN 'workflow_task_templates' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.workflow_task_templates;
        WHEN 'fee_schedules' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.fee_schedules;
        WHEN 'people' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.people;
        WHEN 'licenses' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.licenses;
        WHEN 'person_licenses' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.person_licenses;
        WHEN 'permits' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.permits;
        WHEN 'permit_tasks' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.permit_tasks;
        WHEN 'permit_fees' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.permit_fees;
        WHEN 'permit_payments' THEN SELECT COUNT(*)::int INTO v_cnt FROM permitting.permit_payments;
        WHEN 'domains' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.domains;
        WHEN 'saved_searches' THEN SELECT COUNT(*)::int INTO v_cnt FROM public.saved_searches;
        ELSE
            RAISE EXCEPTION 'Unsupported resource key for global row count: %', p_resource_key;
    END CASE;

    RETURN COALESCE(v_cnt, 0);
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Enable & FORCE PostgreSQL Row-Level Security (RLS)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_tbl text;
    v_tables text[] := ARRAY[
        'gis.asset_types',
        'gis.assets',
        'public.maintenance_schedules',
        'public.inspections',
        'public.work_orders',
        'permitting.permit_types',
        'permitting.permit_subtypes',
        'permitting.workflow_task_templates',
        'permitting.fee_schedules',
        'permitting.permits',
        'permitting.permit_people',
        'permitting.permit_tasks',
        'permitting.permit_fees',
        'permitting.permit_payments'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY;', v_tbl);
        EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY;', v_tbl);
        EXECUTE format('DROP POLICY IF EXISTS domain_isolation ON %s;', v_tbl);
        EXECUTE format(
            'CREATE POLICY domain_isolation ON %s
             USING (domain_id = NULLIF(BTRIM(current_setting(''app.current_domain_id'', true)), '''')::uuid)
             WITH CHECK (domain_id = NULLIF(BTRIM(current_setting(''app.current_domain_id'', true)), '''')::uuid);',
            v_tbl
        );
    END LOOP;
END $$;

ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_searches FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS saved_searches_select ON public.saved_searches;
CREATE POLICY saved_searches_select ON public.saved_searches
    FOR SELECT
    USING (
        domain_id = NULLIF(BTRIM(current_setting('app.current_domain_id', true)), '')::uuid
        AND (
            is_shared = true
            OR created_by = NULLIF(BTRIM(current_setting('app.current_user_id', true)), '')::uuid
        )
    );

DROP POLICY IF EXISTS saved_searches_insert ON public.saved_searches;
CREATE POLICY saved_searches_insert ON public.saved_searches
    FOR INSERT
    WITH CHECK (
        domain_id = NULLIF(BTRIM(current_setting('app.current_domain_id', true)), '')::uuid
    );

DROP POLICY IF EXISTS saved_searches_update ON public.saved_searches;
CREATE POLICY saved_searches_update ON public.saved_searches
    FOR UPDATE
    USING (
        domain_id = NULLIF(BTRIM(current_setting('app.current_domain_id', true)), '')::uuid
    )
    WITH CHECK (
        domain_id = NULLIF(BTRIM(current_setting('app.current_domain_id', true)), '')::uuid
    );

DROP POLICY IF EXISTS saved_searches_delete ON public.saved_searches;
CREATE POLICY saved_searches_delete ON public.saved_searches
    FOR DELETE
    USING (
        domain_id = NULLIF(BTRIM(current_setting('app.current_domain_id', true)), '')::uuid
    );

-- ----------------------------------------------------------------------------
-- 8. Seed Multi-Department Sample Work Orders, Assignees & Saved Searches
--    (Sets transaction-local `app.current_domain_id` per domain for FORCE RLS)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_stormwater_id uuid;
    v_solid_waste_id uuid;
    v_facilities_id uuid;
    v_permitting_id uuid;
    v_admin_id uuid;
    v_supervisor_id uuid;
    v_inspector_id uuid;
BEGIN
    SELECT id INTO v_stormwater_id FROM public.domains WHERE code = 'STORMWATER';
    SELECT id INTO v_solid_waste_id FROM public.domains WHERE code = 'SOLID_WASTE';
    SELECT id INTO v_facilities_id FROM public.domains WHERE code = 'FACILITIES';
    SELECT id INTO v_permitting_id FROM public.domains WHERE code = 'PERMITTING';

    SELECT id INTO v_admin_id FROM public.users WHERE LOWER(email) = 'alex.morgan@roanoke-gis.demo';
    SELECT id INTO v_supervisor_id FROM public.users WHERE LOWER(email) = 'jordan.lee@roanoke-gis.demo';
    SELECT id INTO v_inspector_id FROM public.users WHERE LOWER(email) = 'taylor.brooks@roanoke-gis.demo';

    -- A. STORMWATER assignees + saved searches
    PERFORM set_config('app.current_domain_id', v_stormwater_id::text, true);

    IF v_inspector_id IS NOT NULL THEN
        UPDATE public.work_orders
        SET assigned_user_id = v_inspector_id
        WHERE id IN (
            SELECT id FROM public.work_orders
            WHERE domain_id = v_stormwater_id
              AND status IN ('open', 'in_progress')
              AND assigned_user_id IS NULL
            ORDER BY created_at ASC
            LIMIT 2
        );

        UPDATE public.inspections
        SET assigned_user_id = v_inspector_id
        WHERE id IN (
            SELECT id FROM public.inspections
            WHERE domain_id = v_stormwater_id
              AND status = 'scheduled'
              AND assigned_user_id IS NULL
            ORDER BY due_date ASC NULLS LAST
            LIMIT 2
        );
    END IF;

    IF v_admin_id IS NOT NULL THEN
        UPDATE public.work_orders
        SET assigned_user_id = v_admin_id
        WHERE id IN (
            SELECT id FROM public.work_orders
            WHERE domain_id = v_stormwater_id
              AND status IN ('open', 'in_progress')
              AND assigned_user_id IS NULL
            ORDER BY created_at DESC
            LIMIT 1
        );
    END IF;

    INSERT INTO public.saved_searches (
        domain_id, module, entity_type, name, description, filter_config, is_shared, created_by, show_on_dashboard, sort_order
    )
    SELECT v_stormwater_id, s.module, s.entity_type, s.name, s.description, s.filter_config::jsonb, true, v_admin_id, true, s.sort_order
    FROM (
        VALUES
            ('operations', 'inspections', 'Overdue Inspections', 'Scheduled field inspections past their due date', '{"status":["scheduled"],"overdue":true}', 10),
            ('operations', 'work_orders', 'Unassigned Work Orders', 'Open or active repairs awaiting crew assignment', '{"status":["open","in_progress"],"assigned_to":"unassigned"}', 20),
            ('operations', 'work_orders', 'Critical & High Repairs', 'High-priority and critical open stormwater work orders', '{"status":["open","in_progress"],"priority":["high","critical"]}', 30),
            ('operations', 'inspections', 'All Scheduled Checks', 'Upcoming and due scheduled inspections across assets', '{"status":["scheduled"]}', 40)
    ) AS s(module, entity_type, name, description, filter_config, sort_order)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.saved_searches existing
        WHERE existing.domain_id = v_stormwater_id
          AND existing.module = s.module
          AND existing.name = s.name
    );

    -- B. SOLID_WASTE non-asset work orders + saved searches
    PERFORM set_config('app.current_domain_id', v_solid_waste_id::text, true);

    INSERT INTO public.work_orders (
        domain_id, asset_id, title, description, priority, status, due_date, site_address, longitude, latitude, assigned_user_id
    )
    SELECT v_solid_waste_id, NULL, s.title, s.description, s.priority, s.status, s.due_date, s.site_address, s.lon, s.lat, s.assignee
    FROM (
        VALUES
            (
                'Commercial Dumpster Pad Steam Cleaning',
                'High-pressure degreasing and drain trap clearing behind Market Square stalls.',
                'high',
                'open',
                CURRENT_DATE - 1,
                '105 Market Square SE, Roanoke, VA 24011',
                -79.9394,
                37.2715,
                v_inspector_id
            ),
            (
                'Route 4 Curbside Recycling Cart Delivery',
                'Deliver 95-gallon replacement recycling carts for 6 residential stops along Grandin Rd.',
                'medium',
                'in_progress',
                CURRENT_DATE + 3,
                '1902 Grandin Rd SW, Roanoke, VA 24015',
                -79.9762,
                37.2628,
                NULL::uuid
            )
    ) AS s(title, description, priority, status, due_date, site_address, lon, lat, assignee)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.work_orders existing
        WHERE existing.domain_id = v_solid_waste_id
          AND existing.title = s.title
    );

    INSERT INTO public.saved_searches (
        domain_id, module, entity_type, name, description, filter_config, is_shared, created_by, show_on_dashboard, sort_order
    )
    SELECT v_solid_waste_id, s.module, s.entity_type, s.name, s.description, s.filter_config::jsonb, true, v_admin_id, true, s.sort_order
    FROM (
        VALUES
            ('operations', 'work_orders', 'Open Route Tasks', 'Active solid waste & route work orders', '{"status":["open","in_progress"]}', 10),
            ('operations', 'work_orders', 'Overdue Route Work', 'Open solid waste work orders past due date', '{"status":["open","in_progress"],"overdue":true}', 20),
            ('operations', 'work_orders', 'Unassigned Route Requests', 'Requests awaiting driver or crew dispatch', '{"status":["open","in_progress"],"assigned_to":"unassigned"}', 30)
    ) AS s(module, entity_type, name, description, filter_config, sort_order)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.saved_searches existing
        WHERE existing.domain_id = v_solid_waste_id
          AND existing.module = s.module
          AND existing.name = s.name
    );

    -- C. FACILITIES non-asset work orders + saved searches
    PERFORM set_config('app.current_domain_id', v_facilities_id::text, true);

    INSERT INTO public.work_orders (
        domain_id, asset_id, title, description, priority, status, due_date, site_address, longitude, latitude, assigned_user_id
    )
    SELECT v_facilities_id, NULL, s.title, s.description, s.priority, s.status, s.due_date, s.site_address, s.lon, s.lat, s.assignee
    FROM (
        VALUES
            (
                'Municipal Building HVAC Chiller Filter Swap',
                'Quarterly MERV-13 filter replacement and belt tension inspection in Mechanical Room B.',
                'high',
                'open',
                CURRENT_DATE + 2,
                '215 Church Ave SW, Roanoke, VA 24011',
                -79.9428,
                37.2699,
                v_supervisor_id
            ),
            (
                'Main Library Roof Scupper Clearing',
                'Remove debris accumulation from east parapet scuppers before forecasted heavy rain.',
                'critical',
                'open',
                CURRENT_DATE - 2,
                '706 S Jefferson St, Roanoke, VA 24016',
                -79.9401,
                37.2647,
                v_admin_id
            )
    ) AS s(title, description, priority, status, due_date, site_address, lon, lat, assignee)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.work_orders existing
        WHERE existing.domain_id = v_facilities_id
          AND existing.title = s.title
    );

    INSERT INTO public.saved_searches (
        domain_id, module, entity_type, name, description, filter_config, is_shared, created_by, show_on_dashboard, sort_order
    )
    SELECT v_facilities_id, s.module, s.entity_type, s.name, s.description, s.filter_config::jsonb, true, v_admin_id, true, s.sort_order
    FROM (
        VALUES
            ('operations', 'work_orders', 'Open Facility Tickets', 'All active municipal building work orders', '{"status":["open","in_progress"]}', 10),
            ('operations', 'work_orders', 'High & Critical Tickets', 'Urgent HVAC, plumbing, and structural facility tasks', '{"status":["open","in_progress"],"priority":["high","critical"]}', 20),
            ('operations', 'work_orders', 'Overdue Facility Work', 'Open facility tickets past target completion date', '{"status":["open","in_progress"],"overdue":true}', 30)
    ) AS s(module, entity_type, name, description, filter_config, sort_order)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.saved_searches existing
        WHERE existing.domain_id = v_facilities_id
          AND existing.module = s.module
          AND existing.name = s.name
    );

    -- D. PERMITTING task assignees + saved searches
    PERFORM set_config('app.current_domain_id', v_permitting_id::text, true);

    IF v_supervisor_id IS NOT NULL THEN
        UPDATE permitting.permit_tasks
        SET assigned_user_id = v_supervisor_id
        WHERE domain_id = v_permitting_id
          AND assigned_role_code = 'SUPERVISOR'
          AND assigned_user_id IS NULL
          AND status IN ('pending', 'in_progress', 'revisions_required');
    END IF;

    IF v_inspector_id IS NOT NULL THEN
        UPDATE permitting.permit_tasks
        SET assigned_user_id = v_inspector_id
        WHERE domain_id = v_permitting_id
          AND assigned_role_code = 'INSPECTOR'
          AND assigned_user_id IS NULL
          AND status IN ('pending', 'in_progress', 'revisions_required');
    END IF;

    INSERT INTO public.saved_searches (
        domain_id, module, entity_type, name, description, filter_config, is_shared, created_by, show_on_dashboard, sort_order
    )
    SELECT v_permitting_id, s.module, s.entity_type, s.name, s.description, s.filter_config::jsonb, true, v_admin_id, true, s.sort_order
    FROM (
        VALUES
            ('permits', 'permits', 'Permits In Review', 'Submitted applications and active plan reviews', '{"status":["submitted","in_review"]}', 10),
            ('permits', 'permits', 'Ready to Issue', 'Approved permits cleared for fee check and issuance', '{"status":["approved"]}', 20),
            ('permits', 'permits', 'Draft Applications', 'Unsubmitted permit drafts awaiting intake completion', '{"status":["draft"]}', 30),
            ('permits', 'permit_tasks', 'Open Review Tasks', 'Pending, active, or revision-requested workflow reviews', '{"status":["pending","in_progress","revisions_required"]}', 40)
    ) AS s(module, entity_type, name, description, filter_config, sort_order)
    WHERE NOT EXISTS (
        SELECT 1 FROM public.saved_searches existing
        WHERE existing.domain_id = v_permitting_id
          AND existing.module = s.module
          AND existing.name = s.name
    );
END $$;

COMMIT;
