-- ============================================================================
-- 05_auth.sql — Password Authentication & Demo Viewer Seed (public.users)
-- Run after 04_users_roles.sql.
-- ============================================================================

BEGIN;

-- 1. Add nullable password_hash column to `public.users`
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS password_hash text;

-- 2. Seed 4th demo user (Read-Only Viewer) idempotently
INSERT INTO public.users (email, full_name, is_active)
SELECT 'casey.park@roanoke-gis.demo', 'Casey Park', true
WHERE NOT EXISTS (
    SELECT 1
    FROM public.users AS existing
    WHERE LOWER(existing.email) = LOWER('casey.park@roanoke-gis.demo')
);

INSERT INTO public.user_roles (user_id, role_id)
SELECT u.id, r.id
FROM public.users AS u
JOIN public.roles AS r
    ON r.code = 'VIEWER'
WHERE LOWER(u.email) = LOWER('casey.park@roanoke-gis.demo')
ON CONFLICT (user_id, role_id) DO NOTHING;

-- 3. Set salted PBKDF2-HMAC-SHA256 hashes (RoanokeDemo!2026) only where unset
WITH demo_passwords (email, password_hash) AS (
    VALUES
        (
            'alex.morgan@roanoke-gis.demo',
            'pbkdf2_sha256$200000$91de6ce11d3eb2a0204e4f097c2ebdea$ce4de743d31374c5d96b9b6aa93d03b71fbb404ecd28bea78aa6b8847de8b408'
        ),
        (
            'jordan.lee@roanoke-gis.demo',
            'pbkdf2_sha256$200000$e352daa92c9a289c74416f89cb2e0aa6$a3d3e8b3a2efaa08ef6c68bfed56ee4ef779dcf0b077f5ebdc8f944636342ead'
        ),
        (
            'taylor.brooks@roanoke-gis.demo',
            'pbkdf2_sha256$200000$4b7cff7bab8179367f33e8ce75d7d53d$e5d9022b7154ec5b3f0ce3af1acd9601a14042ff46676b2f3bc95b5b23f09a9c'
        ),
        (
            'casey.park@roanoke-gis.demo',
            'pbkdf2_sha256$200000$c786e00ecea631a72391db9d1c94c0e0$e1fcfbe6e96b549cfb226944862a58f8462b7dd4376c0c71ccb413d90ca3d200'
        )
)
UPDATE public.users AS u
SET password_hash = dp.password_hash
FROM demo_passwords AS dp
WHERE LOWER(u.email) = LOWER(dp.email)
  AND u.password_hash IS NULL;

COMMIT;
