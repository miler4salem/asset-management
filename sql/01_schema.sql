-- ============================================================================
-- 01_schema.sql — 3-Schema PostGIS Asset Management DDL (Neon PostgreSQL)
-- Schemas:
--   extensions : PostGIS extension & internal spatial metadata
--   gis        : Supervisor-defined asset types & spatial asset features
--   public     : Operational tables (inspections & work orders)
-- ============================================================================

-- 1. Create schemas and install PostGIS into `extensions`
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS gis;

CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

-- 2. Spatial asset definitions & features (`gis` schema)
CREATE TABLE IF NOT EXISTS gis.asset_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    label text NOT NULL,
    description text,
    geometry_type text NOT NULL DEFAULT 'Point'
        CHECK (geometry_type IN ('Point', 'LineString', 'Polygon')),
    color text NOT NULL DEFAULT '#3b82f6'
        CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    field_schema jsonb NOT NULL DEFAULT '[]'::jsonb
        CHECK (jsonb_typeof(field_schema) = 'array'),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gis.assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_tag text UNIQUE NOT NULL,
    asset_type_id uuid NOT NULL REFERENCES gis.asset_types(id) ON DELETE RESTRICT,
    name text NOT NULL,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'needs_repair', 'out_of_service', 'retired')),
    condition_score smallint
        CHECK (condition_score BETWEEN 1 AND 5),
    install_date date,
    attributes jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(attributes) = 'object'),
    -- Points-only for v0 (EPSG:4326 for native GeoJSON / MapLibre compatibility).
    -- Widen later if needed:
    --   ALTER TABLE gis.assets ALTER COLUMN geom TYPE extensions.geometry(Geometry, 4326);
    geom extensions.geometry(Point, 4326) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assets_geom
    ON gis.assets USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_assets_type_status
    ON gis.assets (asset_type_id, status);

CREATE INDEX IF NOT EXISTS idx_assets_attributes_gin
    ON gis.assets USING GIN (attributes);

-- 3. Operational tables (`public` schema)
CREATE TABLE IF NOT EXISTS public.inspections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id uuid NOT NULL REFERENCES gis.assets(id) ON DELETE CASCADE,
    inspector_name text NOT NULL,
    condition_score smallint NOT NULL
        CHECK (condition_score BETWEEN 1 AND 5),
    notes text,
    inspected_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inspections_asset_date
    ON public.inspections (asset_id, inspected_at DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.work_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id uuid NOT NULL REFERENCES gis.assets(id) ON DELETE CASCADE,
    inspection_id uuid REFERENCES public.inspections(id) ON DELETE SET NULL,
    title text NOT NULL,
    description text,
    priority text NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high', 'critical')),
    status text NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'in_progress', 'completed', 'cancelled')),
    estimated_cost numeric(10, 2)
        CHECK (estimated_cost IS NULL OR estimated_cost >= 0),
    due_date date,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_work_orders_asset_status
    ON public.work_orders (asset_id, status);

CREATE INDEX IF NOT EXISTS idx_work_orders_status_priority
    ON public.work_orders (status, priority);
