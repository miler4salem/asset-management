-- ============================================================================
-- 08_permitting_schema.sql — Permitting Schema (`permitting`) in Dependency Order
-- Run after 01_schema.sql .. 07_audit_layer.sql.
-- ============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS permitting;

CREATE SEQUENCE IF NOT EXISTS permitting.permit_number_seq
    START WITH 1
    INCREMENT BY 1;

-- ----------------------------------------------------------------------------
-- A. Lookup & Workflow Configuration
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS permitting.permit_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    name text NOT NULL,
    description text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS permitting.permit_subtypes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_type_id uuid NOT NULL REFERENCES permitting.permit_types(id) ON DELETE RESTRICT,
    code text UNIQUE NOT NULL,
    name text NOT NULL,
    prefix text NOT NULL
        CHECK (prefix ~ '^[A-Za-z0-9]{2,12}$'),
    description text,
    default_expiration_days integer NOT NULL DEFAULT 180
        CHECK (default_expiration_days BETWEEN 1 AND 3650),
    requires_licensed_contractor boolean NOT NULL DEFAULT false,
    requires_design_professional boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_permit_subtypes_type
    ON permitting.permit_subtypes (permit_type_id, is_active);

CREATE TABLE IF NOT EXISTS permitting.workflow_task_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_subtype_id uuid NOT NULL REFERENCES permitting.permit_subtypes(id) ON DELETE CASCADE,
    step_order integer NOT NULL
        CHECK (step_order >= 1),
    task_name text NOT NULL,
    assigned_role_code text REFERENCES public.roles(code) ON UPDATE CASCADE ON DELETE SET NULL,
    is_blocking boolean NOT NULL DEFAULT true,
    default_due_days integer
        CHECK (default_due_days IS NULL OR default_due_days BETWEEN 1 AND 365),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workflow_task_templates_subtype
    ON permitting.workflow_task_templates (permit_subtype_id, step_order);

CREATE TABLE IF NOT EXISTS permitting.fee_schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_subtype_id uuid NOT NULL REFERENCES permitting.permit_subtypes(id) ON DELETE CASCADE,
    fee_code text NOT NULL,
    description text NOT NULL,
    calculation_type text NOT NULL DEFAULT 'flat'
        CHECK (calculation_type IN ('flat', 'per_sqft', 'percentage')),
    base_amount numeric(10, 2) NOT NULL
        CHECK (base_amount >= 0),
    is_required boolean NOT NULL DEFAULT true,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (permit_subtype_id, fee_code)
);

CREATE INDEX IF NOT EXISTS idx_fee_schedules_subtype
    ON permitting.fee_schedules (permit_subtype_id, is_active);

-- ----------------------------------------------------------------------------
-- B. Parties & Licenses (Decoupled from Application Login Users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS permitting.people (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_type text NOT NULL
        CHECK (party_type IN ('individual', 'organization')),
    full_name text,
    organization_name text,
    email text,
    phone text,
    mailing_address text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_people_name
        CHECK (
            NULLIF(BTRIM(COALESCE(full_name, '')), '') IS NOT NULL
            OR NULLIF(BTRIM(COALESCE(organization_name, '')), '') IS NOT NULL
        )
);

CREATE INDEX IF NOT EXISTS idx_permitting_people_name
    ON permitting.people (COALESCE(organization_name, full_name));

CREATE TABLE IF NOT EXISTS permitting.licenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    license_number text UNIQUE NOT NULL,
    license_type text NOT NULL,
    issuing_authority text,
    issued_date date,
    expiration_date date NOT NULL,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'expired', 'suspended')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_permitting_licenses_status_exp
    ON permitting.licenses (status, expiration_date);

CREATE TABLE IF NOT EXISTS permitting.person_licenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id uuid NOT NULL REFERENCES permitting.people(id) ON DELETE CASCADE,
    license_id uuid NOT NULL REFERENCES permitting.licenses(id) ON DELETE CASCADE,
    holder_role text NOT NULL
        CHECK (holder_role IN ('primary_holder', 'qualifier', 'authorized_agent')),
    effective_date date NOT NULL DEFAULT CURRENT_DATE,
    end_date date,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (person_id, license_id, holder_role),
    UNIQUE (id, person_id),
    CONSTRAINT chk_person_licenses_dates
        CHECK (end_date IS NULL OR end_date >= effective_date)
);

CREATE INDEX IF NOT EXISTS idx_person_licenses_license
    ON permitting.person_licenses (license_id);

-- ----------------------------------------------------------------------------
-- C. Core Permits & Spatial/Geocode Storage
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS permitting.permits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_number text UNIQUE NOT NULL,
    permit_subtype_id uuid NOT NULL REFERENCES permitting.permit_subtypes(id) ON DELETE RESTRICT,
    asset_id uuid REFERENCES gis.assets(id) ON DELETE SET NULL,
    title text NOT NULL,
    description text,
    site_address text,
    mapbox_place_name text,
    mapbox_feature_id text,
    longitude double precision
        CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    latitude double precision
        CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
    geom extensions.geometry(Point, 4326),
    square_footage numeric(10, 2)
        CHECK (square_footage IS NULL OR square_footage >= 0),
    valuation numeric(12, 2)
        CHECK (valuation IS NULL OR valuation >= 0),
    status text NOT NULL DEFAULT 'draft'
        CHECK (
            status IN (
                'draft',
                'submitted',
                'in_review',
                'approved',
                'issued',
                'expired',
                'closed',
                'cancelled'
            )
        ),
    submitted_at timestamptz,
    approved_at timestamptz,
    issued_at timestamptz,
    expires_at timestamptz,
    closed_at timestamptz,
    created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_permits_coords_pair
        CHECK ((longitude IS NULL) = (latitude IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_permits_geom
    ON permitting.permits USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_permits_status
    ON permitting.permits (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_permits_subtype
    ON permitting.permits (permit_subtype_id);

CREATE INDEX IF NOT EXISTS idx_permits_asset_id
    ON permitting.permits (asset_id)
    WHERE asset_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS permitting.permit_people (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_id uuid NOT NULL REFERENCES permitting.permits(id) ON DELETE CASCADE,
    person_id uuid NOT NULL REFERENCES permitting.people(id) ON DELETE RESTRICT,
    party_role text NOT NULL
        CHECK (party_role IN ('applicant', 'owner', 'contractor', 'design_professional')),
    person_license_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (permit_id, person_id, party_role),
    CONSTRAINT fk_permit_people_person_license
        FOREIGN KEY (person_license_id, person_id)
        REFERENCES permitting.person_licenses(id, person_id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_permit_people_permit
    ON permitting.permit_people (permit_id);

-- ----------------------------------------------------------------------------
-- D. Active Workflow, Financials & Dynamic Balance View
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS permitting.permit_tasks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_id uuid NOT NULL REFERENCES permitting.permits(id) ON DELETE CASCADE,
    template_id uuid REFERENCES permitting.workflow_task_templates(id) ON DELETE SET NULL,
    step_order integer NOT NULL DEFAULT 1
        CHECK (step_order >= 1),
    task_name text NOT NULL,
    assigned_role_code text,
    assigned_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    is_blocking boolean NOT NULL DEFAULT true,
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'approved', 'revisions_required', 'waived')),
    due_date date,
    completed_at timestamptz,
    review_notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_permit_tasks_permit
    ON permitting.permit_tasks (permit_id, step_order, created_at);

CREATE TABLE IF NOT EXISTS permitting.permit_fees (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_id uuid NOT NULL REFERENCES permitting.permits(id) ON DELETE CASCADE,
    fee_schedule_id uuid REFERENCES permitting.fee_schedules(id) ON DELETE SET NULL,
    fee_code text,
    description text NOT NULL,
    amount_assessed numeric(10, 2) NOT NULL
        CHECK (amount_assessed >= 0),
    is_required boolean NOT NULL DEFAULT true,
    status text NOT NULL DEFAULT 'unpaid'
        CHECK (status IN ('unpaid', 'paid', 'waived')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_permit_fees_permit
    ON permitting.permit_fees (permit_id, created_at);

CREATE TABLE IF NOT EXISTS permitting.permit_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    permit_id uuid NOT NULL REFERENCES permitting.permits(id) ON DELETE CASCADE,
    amount_paid numeric(10, 2) NOT NULL
        CHECK (amount_paid > 0),
    payment_method text NOT NULL DEFAULT 'check'
        CHECK (payment_method IN ('cash', 'check', 'card', 'ach', 'online', 'other')),
    reference_number text,
    paid_at timestamptz NOT NULL DEFAULT now(),
    received_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_permit_payments_permit
    ON permitting.permit_payments (permit_id, paid_at DESC);

-- ----------------------------------------------------------------------------
-- E. Attach `updated_at` Triggers (`public.set_updated_at()`)
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_permit_types_updated_at ON permitting.permit_types;
CREATE TRIGGER trg_permit_types_updated_at
    BEFORE UPDATE ON permitting.permit_types
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_permit_subtypes_updated_at ON permitting.permit_subtypes;
CREATE TRIGGER trg_permit_subtypes_updated_at
    BEFORE UPDATE ON permitting.permit_subtypes
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_workflow_task_templates_updated_at ON permitting.workflow_task_templates;
CREATE TRIGGER trg_workflow_task_templates_updated_at
    BEFORE UPDATE ON permitting.workflow_task_templates
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_fee_schedules_updated_at ON permitting.fee_schedules;
CREATE TRIGGER trg_fee_schedules_updated_at
    BEFORE UPDATE ON permitting.fee_schedules
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_permitting_people_updated_at ON permitting.people;
CREATE TRIGGER trg_permitting_people_updated_at
    BEFORE UPDATE ON permitting.people
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_permitting_licenses_updated_at ON permitting.licenses;
CREATE TRIGGER trg_permitting_licenses_updated_at
    BEFORE UPDATE ON permitting.licenses
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_person_licenses_updated_at ON permitting.person_licenses;
CREATE TRIGGER trg_person_licenses_updated_at
    BEFORE UPDATE ON permitting.person_licenses
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_permits_updated_at ON permitting.permits;
CREATE TRIGGER trg_permits_updated_at
    BEFORE UPDATE ON permitting.permits
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_permit_tasks_updated_at ON permitting.permit_tasks;
CREATE TRIGGER trg_permit_tasks_updated_at
    BEFORE UPDATE ON permitting.permit_tasks
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_permit_fees_updated_at ON permitting.permit_fees;
CREATE TRIGGER trg_permit_fees_updated_at
    BEFORE UPDATE ON permitting.permit_fees
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- F. Dynamic Permit Balance View
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW permitting.v_permit_balances AS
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

COMMIT;
