-- ============================================================================
-- 13_rotate_app_role_password.sql — Rotate Password for `roanoke_app` Role
-- ============================================================================
-- IMPORTANT:
--   1. Replace 'REPLACE_WITH_STRONG_PASSWORD' in the Neon SQL Editor before
--      executing this statement.
--   2. Do NOT commit the real password to Git; keep the placeholder in this file.
--   3. After running this in Neon, update Render's `DATABASE_URL` to match.
-- ============================================================================

ALTER ROLE roanoke_app WITH PASSWORD 'REPLACE_WITH_STRONG_PASSWORD';
