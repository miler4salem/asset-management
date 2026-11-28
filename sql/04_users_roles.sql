-- ============================================================================
-- 04_users_roles.sql — Flat Roles, Users & Multi-Role Junction (public schema)
-- Run after 01_schema.sql and 02_triggers.sql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Flat Roles Table (boolean permission fields directly on public.roles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    is_system boolean NOT NULL DEFAULT false,
    can_manage_users boolean NOT NULL DEFAULT false,
    can_manage_roles boolean NOT NULL DEFAULT false,
    can_manage_asset_types boolean NOT NULL DEFAULT false,
    can_write_assets boolean NOT NULL DEFAULT false,
    can_create_inspections boolean NOT NULL DEFAULT false,
    can_manage_work_orders boolean NOT NULL DEFAULT false,
    can_export_data boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Users Table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE NOT NULL,
    full_name text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
    ON public.users (LOWER(email));

-- ----------------------------------------------------------------------------
-- 3. User-Role Junction Table (allows multiple roles per user)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_role_id
    ON public.user_roles (role_id);

-- ----------------------------------------------------------------------------
-- 4. Attach `updated_at` triggers (defined in 02_triggers.sql)
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_roles_updated_at ON public.roles;
CREATE TRIGGER trg_roles_updated_at
    BEFORE UPDATE ON public.roles
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Seed Default Roles, Demo Users & Role Assignments (Idempotent)
-- ----------------------------------------------------------------------------
INSERT INTO public.roles (
    code,
    name,
    description,
    is_system,
    can_manage_users,
    can_manage_roles,
    can_manage_asset_types,
    can_write_assets,
    can_create_inspections,
    can_manage_work_orders,
    can_export_data
)
VALUES
    (
        'ADMIN',
        'System Administrator',
        'Full administrative access across users, roles, asset schemas, and field data.',
        true,
        true, true, true, true, true, true, true
    ),
    (
        'SUPERVISOR',
        'GIS Supervisor',
        'Can define and edit asset types, manage work orders, and export inventories.',
        false,
        false, false, true, true, true, true, true
    ),
    (
        'INSPECTOR',
        'Field Inspector',
        'Logs field inspections and updates assigned maintenance work orders.',
        false,
        false, false, false, false, true, true, false
    ),
    (
        'VIEWER',
        'Read-Only Viewer',
        'Can view map layers, inspect asset history, and export snapshots.',
        false,
        false, false, false, false, false, false, true
    )
ON CONFLICT (code) DO NOTHING;

WITH user_seed (email, full_name, is_active) AS (
    VALUES
        ('alex.morgan@roanoke-gis.demo', 'Alex Morgan', true),
        ('jordan.lee@roanoke-gis.demo', 'Jordan Lee', true),
        ('taylor.brooks@roanoke-gis.demo', 'Taylor Brooks', true)
)
INSERT INTO public.users (email, full_name, is_active)
SELECT s.email, s.full_name, s.is_active
FROM user_seed AS s
WHERE NOT EXISTS (
    SELECT 1
    FROM public.users AS existing
    WHERE LOWER(existing.email) = LOWER(s.email)
);

WITH assignment_seed (email, role_code) AS (
    VALUES
        ('alex.morgan@roanoke-gis.demo', 'ADMIN'),
        ('jordan.lee@roanoke-gis.demo', 'SUPERVISOR'),
        ('taylor.brooks@roanoke-gis.demo', 'INSPECTOR')
)
INSERT INTO public.user_roles (user_id, role_id)
SELECT u.id, r.id
FROM assignment_seed AS s
JOIN public.users AS u
    ON LOWER(u.email) = LOWER(s.email)
JOIN public.roles AS r
    ON r.code = s.role_code
ON CONFLICT (user_id, role_id) DO NOTHING;

COMMIT;
