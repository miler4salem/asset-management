-- ============================================================================
-- 10_permitting_seed.sql — Idempotent Roanoke Permitting & Licensing Seed Data
-- Run after 07_audit_layer.sql, 08_permitting_schema.sql, and 09_permitting_triggers.sql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Permit Types
-- ----------------------------------------------------------------------------
INSERT INTO permitting.permit_types (code, name, description, is_active)
VALUES
    (
        'BUILDING',
        'Building & Development',
        'Residential and commercial building construction, additions, and site renovations.',
        true
    ),
    (
        'ROW',
        'Right-of-Way',
        'Street cuts, utility trenches, sidewalk closures, and driveway apron work.',
        true
    )
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Permit Subtypes
-- ----------------------------------------------------------------------------
WITH subtype_seed (
    type_code,
    code,
    name,
    prefix,
    description,
    default_expiration_days,
    requires_licensed_contractor,
    requires_design_professional
) AS (
    VALUES
        (
            'BUILDING',
            'BLD_ADD',
            'Residential Addition',
            'BLD',
            'Structural additions, sunrooms, and accessory living spaces on residential parcels.',
            180,
            true,
            false
        ),
        (
            'BUILDING',
            'BLD_COM',
            'Commercial Renovation',
            'COM',
            'Interior/exterior commercial tenant build-outs and structural alterations.',
            365,
            true,
            true
        ),
        (
            'ROW',
            'ROW_CUT',
            'Utility Street Cut',
            'ROW',
            'Pavement excavation and trench restoration within municipal right-of-way.',
            90,
            true,
            false
        )
)
INSERT INTO permitting.permit_subtypes (
    permit_type_id,
    code,
    name,
    prefix,
    description,
    default_expiration_days,
    requires_licensed_contractor,
    requires_design_professional,
    is_active
)
SELECT
    pt.id,
    s.code,
    s.name,
    s.prefix,
    s.description,
    s.default_expiration_days,
    s.requires_licensed_contractor,
    s.requires_design_professional,
    true
FROM subtype_seed AS s
JOIN permitting.permit_types AS pt
    ON pt.code = s.type_code
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Workflow Task Templates
-- ----------------------------------------------------------------------------
WITH task_seed (subtype_code, step_order, task_name, assigned_role_code, is_blocking, default_due_days) AS (
    VALUES
        ('BLD_ADD', 1, 'Zoning & Setback Review', 'SUPERVISOR', true, 5),
        ('BLD_ADD', 2, 'Building Plan Review', 'INSPECTOR', true, 10),
        ('BLD_ADD', 3, 'Final Site Verification', 'INSPECTOR', false, 15),

        ('BLD_COM', 1, 'Zoning & Life Safety Intake', 'SUPERVISOR', true, 5),
        ('BLD_COM', 2, 'Structural & MEP Plan Review', 'SUPERVISOR', true, 14),
        ('BLD_COM', 3, 'Fire Marshal Sign-Off', 'INSPECTOR', true, 14),

        ('ROW_CUT', 1, 'Traffic Control & Utility Conflict Check', 'SUPERVISOR', true, 3),
        ('ROW_CUT', 2, 'Field Restoration Inspection', 'INSPECTOR', true, 7)
)
INSERT INTO permitting.workflow_task_templates (
    permit_subtype_id,
    step_order,
    task_name,
    assigned_role_code,
    is_blocking,
    default_due_days,
    is_active
)
SELECT
    ps.id,
    t.step_order,
    t.task_name,
    t.assigned_role_code,
    t.is_blocking,
    t.default_due_days,
    true
FROM task_seed AS t
JOIN permitting.permit_subtypes AS ps
    ON ps.code = t.subtype_code
WHERE NOT EXISTS (
    SELECT 1
    FROM permitting.workflow_task_templates AS existing
    WHERE existing.permit_subtype_id = ps.id
      AND existing.step_order = t.step_order
      AND existing.task_name = t.task_name
);

-- ----------------------------------------------------------------------------
-- 4. Fee Schedules
-- ----------------------------------------------------------------------------
WITH fee_seed (subtype_code, fee_code, description, calculation_type, base_amount, is_required) AS (
    VALUES
        ('BLD_ADD', 'APP_BASE', 'Residential Application Fee', 'flat', 75.00, true),
        ('BLD_ADD', 'AREA_REV', 'Plan Review Fee ($0.15 / sq ft)', 'per_sqft', 0.15, true),

        ('BLD_COM', 'COM_BASE', 'Commercial Intake & Tech Fee', 'flat', 250.00, true),
        ('BLD_COM', 'VAL_PLAN', 'Commercial Plan Review (0.25% of valuation)', 'percentage', 0.25, true),

        ('ROW_CUT', 'ROW_BASE', 'Right-of-Way Excavation Permit Fee', 'flat', 120.00, true),
        ('ROW_CUT', 'ROW_INSP', 'Pavement Restoration Inspection', 'flat', 60.00, false)
)
INSERT INTO permitting.fee_schedules (
    permit_subtype_id,
    fee_code,
    description,
    calculation_type,
    base_amount,
    is_required,
    is_active
)
SELECT
    ps.id,
    f.fee_code,
    f.description,
    f.calculation_type,
    f.base_amount,
    f.is_required,
    true
FROM fee_seed AS f
JOIN permitting.permit_subtypes AS ps
    ON ps.code = f.subtype_code
ON CONFLICT (permit_subtype_id, fee_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. Sample Parties & Licenses (Decoupled from `public.users`)
-- ----------------------------------------------------------------------------
WITH people_seed (party_type, full_name, organization_name, email, phone, mailing_address) AS (
    VALUES
        ('organization', NULL, 'Blue Ridge Builders LLC', 'permits@blueridgebuilders.example', '540-555-0142', '412 Jefferson St S, Roanoke, VA 24011'),
        ('individual', 'Marcus Vance', NULL, 'mvance@blueridgebuilders.example', '540-555-0143', '412 Jefferson St S, Roanoke, VA 24011'),
        ('individual', 'Elena Diaz', NULL, 'elena.diaz@roanoke-home.example', '540-555-0188', '1815 Grandin Rd SW, Roanoke, VA 24015'),
        ('organization', NULL, 'Star City Engineering PC', 'plans@starcityeng.example', '540-555-0195', '210 Campbell Ave SW, Roanoke, VA 24011')
)
INSERT INTO permitting.people (party_type, full_name, organization_name, email, phone, mailing_address)
SELECT s.party_type, s.full_name, s.organization_name, s.email, s.phone, s.mailing_address
FROM people_seed AS s
WHERE NOT EXISTS (
    SELECT 1
    FROM permitting.people AS existing
    WHERE LOWER(COALESCE(existing.email, '')) = LOWER(COALESCE(s.email, ''))
);

INSERT INTO permitting.licenses (
    license_number,
    license_type,
    issuing_authority,
    issued_date,
    expiration_date,
    status
)
VALUES
    (
        'VA-DPOR-2705-91820',
        'Class A Contractor',
        'Virginia DPOR Board for Contractors',
        CURRENT_DATE - 365,
        CURRENT_DATE + 365,
        'active'
    ),
    (
        'VA-APELSCIDLA-0402-55110',
        'Professional Engineer (PE)',
        'Virginia APELSCIDLA',
        CURRENT_DATE - 200,
        CURRENT_DATE + 530,
        'active'
    ),
    (
        'VA-DPOR-2705-00412',
        'Class B Contractor',
        'Virginia DPOR Board for Contractors',
        CURRENT_DATE - 730,
        CURRENT_DATE - 30,
        'expired'
    )
ON CONFLICT (license_number) DO NOTHING;

WITH link_seed (email, license_number, holder_role) AS (
    VALUES
        ('permits@blueridgebuilders.example', 'VA-DPOR-2705-91820', 'primary_holder'),
        ('mvance@blueridgebuilders.example', 'VA-DPOR-2705-91820', 'qualifier'),
        ('plans@starcityeng.example', 'VA-APELSCIDLA-0402-55110', 'primary_holder')
)
INSERT INTO permitting.person_licenses (person_id, license_id, holder_role, effective_date)
SELECT p.id, l.id, s.holder_role, CURRENT_DATE - 180
FROM link_seed AS s
JOIN permitting.people AS p
    ON LOWER(COALESCE(p.email, '')) = LOWER(s.email)
JOIN permitting.licenses AS l
    ON l.license_number = s.license_number
ON CONFLICT (person_id, license_id, holder_role) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. Sample Standalone Geocoded Permits (No Required Asset Link)
-- ----------------------------------------------------------------------------
WITH permit_seed (
    permit_number,
    subtype_code,
    title,
    description,
    site_address,
    mapbox_place_name,
    longitude,
    latitude,
    square_footage,
    valuation,
    status
) AS (
    VALUES
        (
            'BLD-2026-00001',
            'BLD_ADD',
            'Rear Two-Story Family Room Addition',
            '480 sq ft rear frame addition with foundation piers and covered porch.',
            '1815 Grandin Rd SW, Roanoke, VA 24015',
            '1815 Grandin Rd SW, Roanoke, Virginia 24015, United States',
            -79.97480,
            37.26345,
            480.00,
            68000.00,
            'submitted'
        ),
        (
            'COM-2026-00002',
            'BLD_COM',
            'Market Square Ground-Floor Bakery Fit-Out',
            'Commercial kitchen hood, ADA restroom upgrade, and storefront glazing.',
            '112 Campbell Ave SE, Roanoke, VA 24011',
            '112 Campbell Ave SE, Roanoke, Virginia 24011, United States',
            -79.93990,
            37.27125,
            2400.00,
            185000.00,
            'draft'
        ),
        (
            'ROW-2026-00003',
            'ROW_CUT',
            'Wasena Fiber Conduit Lateral Bore & Patch',
            'Small curb-lane utility lateral cut and asphalt patch per city spec.',
            '804 Main St SW, Roanoke, VA 24015',
            '804 Main St SW, Roanoke, Virginia 24015, United States',
            -79.95620,
            37.26210,
            NULL::numeric(10, 2),
            14500.00,
            'submitted'
        )
)
INSERT INTO permitting.permits (
    permit_number,
    permit_subtype_id,
    asset_id,
    title,
    description,
    site_address,
    mapbox_place_name,
    longitude,
    latitude,
    square_footage,
    valuation,
    status
)
SELECT
    s.permit_number,
    ps.id,
    NULL,
    s.title,
    s.description,
    s.site_address,
    s.mapbox_place_name,
    s.longitude,
    s.latitude,
    s.square_footage,
    s.valuation,
    s.status
FROM permit_seed AS s
JOIN permitting.permit_subtypes AS ps
    ON ps.code = s.subtype_code
WHERE NOT EXISTS (
    SELECT 1
    FROM permitting.permits AS existing
    WHERE existing.permit_number = s.permit_number
);

-- Attach sample parties & authorized license to BLD-2026-00001
WITH pp_seed (permit_number, email, party_role, license_number) AS (
    VALUES
        ('BLD-2026-00001', 'elena.diaz@roanoke-home.example', 'owner', NULL),
        ('BLD-2026-00001', 'permits@blueridgebuilders.example', 'contractor', 'VA-DPOR-2705-91820'),
        ('ROW-2026-00003', 'permits@blueridgebuilders.example', 'contractor', 'VA-DPOR-2705-91820')
)
INSERT INTO permitting.permit_people (permit_id, person_id, party_role, person_license_id)
SELECT
    prm.id,
    ppl.id,
    s.party_role,
    pl.id
FROM pp_seed AS s
JOIN permitting.permits AS prm
    ON prm.permit_number = s.permit_number
JOIN permitting.people AS ppl
    ON LOWER(COALESCE(ppl.email, '')) = LOWER(s.email)
LEFT JOIN permitting.licenses AS lic
    ON lic.license_number = s.license_number
LEFT JOIN permitting.person_licenses AS pl
    ON pl.person_id = ppl.id
   AND pl.license_id = lic.id
ON CONFLICT (permit_id, person_id, party_role) DO NOTHING;

-- Advance BLD-2026-00001 first task to in_progress so sample data shows in_review rollup
UPDATE permitting.permit_tasks AS t
SET status = 'in_progress',
    review_notes = 'Setback dimensions verified against GIS parcel layer.'
FROM permitting.permits AS p
WHERE t.permit_id = p.id
  AND p.permit_number = 'BLD-2026-00001'
  AND t.step_order = 1
  AND t.status = 'pending';

-- Advance sequence past seeded numbers without ever rewinding an active sequence
SELECT setval(
    'permitting.permit_number_seq',
    GREATEST(3, (SELECT last_value FROM permitting.permit_number_seq)),
    true
);

COMMIT;
