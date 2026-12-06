-- ============================================================================
-- 12_app_role_grants.sql — Non-Owner Application DB Role for PostgreSQL RLS
-- ============================================================================
-- IMPORTANT:
--   1. In PostgreSQL, table owners and superusers/BYPASSRLS roles (such as
--      Neon's default `neondb_owner`) bypass Row-Level Security even when
--      FORCE ROW LEVEL SECURITY is enabled.
--   2. Run `11_domains_rls_and_operations.sql` FIRST as the owner role.
--   3. Replace 'CHANGE_ME_STRONG_PASSWORD' below with a strong generated
--      password before running this script in Neon's SQL Editor.
--   4. Update Render's `DATABASE_URL` environment variable to connect as
--      `roanoke_app` instead of `neondb_owner`.
-- ============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'roanoke_app') THEN
        CREATE ROLE roanoke_app
            LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOBYPASSRLS
            PASSWORD 'CHANGE_ME_STRONG_PASSWORD';
    ELSE
        ALTER ROLE roanoke_app
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOBYPASSRLS;
    END IF;
END $$;

-- Schema usage
GRANT USAGE ON SCHEMA extensions TO roanoke_app;
GRANT USAGE ON SCHEMA gis TO roanoke_app;
GRANT USAGE ON SCHEMA public TO roanoke_app;
GRANT USAGE ON SCHEMA permitting TO roanoke_app;

-- GIS schema tables & sequence
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA gis TO roanoke_app;
GRANT USAGE, SELECT ON SEQUENCE gis.asset_tag_seq TO roanoke_app;

-- Public schema tables (keep audit_log read-only for the app role; inserts &
-- pruning execute inside SECURITY DEFINER `public.log_table_changes()`)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO roanoke_app;
REVOKE INSERT, UPDATE, DELETE ON public.audit_log FROM roanoke_app;
GRANT SELECT ON public.audit_log TO roanoke_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO roanoke_app;

-- Permitting schema tables, view & sequence
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA permitting TO roanoke_app;
GRANT SELECT ON permitting.v_permit_balances TO roanoke_app;
GRANT USAGE, SELECT ON SEQUENCE permitting.permit_number_seq TO roanoke_app;

-- Required helper & PostGIS functions
GRANT EXECUTE ON FUNCTION public.get_global_table_row_count(text) TO roanoke_app;
GRANT EXECUTE ON FUNCTION public.prune_audit_log(integer) TO roanoke_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA extensions TO roanoke_app;
