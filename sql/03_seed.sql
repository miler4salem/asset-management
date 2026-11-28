-- ============================================================================
-- 03_seed.sql — Idempotent Roanoke, VA Demo Dataset
-- Populates:
--   - 4 Point Asset Types in gis.asset_types
--   - 24 Point Assets across Roanoke, VA in gis.assets
--   - 30 Inspections in public.inspections (exercising trg_inspections_sync_condition)
--   - 12 Work Orders in public.work_orders
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Asset Types (gis.asset_types)
-- ----------------------------------------------------------------------------
INSERT INTO gis.asset_types (code, label, description, geometry_type, color, field_schema, is_active)
VALUES
    (
        'HYDRANT',
        'Fire Hydrant',
        'Municipal fire suppression hydrants maintained by Water Operations.',
        'Point',
        '#ef4444',
        '[
            {"key": "manufacturer", "label": "Manufacturer", "type": "text", "required": true},
            {"key": "flow_psi", "label": "Static Flow (PSI)", "type": "number", "required": true},
            {"key": "nozzle_count", "label": "Nozzle Count", "type": "number", "required": false},
            {"key": "flushed_this_year", "label": "Flushed This Year", "type": "boolean", "required": false}
        ]'::jsonb,
        true
    ),
    (
        'CATCH_BASIN',
        'Storm Catch Basin',
        'Stormwater curb inlets and grated drainage basins.',
        'Point',
        '#0ea5e9',
        '[
            {"key": "grate_type", "label": "Grate Type", "type": "text", "required": true},
            {"key": "depth_ft", "label": "Sump Depth (ft)", "type": "number", "required": false},
            {"key": "sump_present", "label": "Sump Present", "type": "boolean", "required": false},
            {"key": "last_cleaned", "label": "Last Cleaned", "type": "text", "required": false}
        ]'::jsonb,
        true
    ),
    (
        'STREETLIGHT',
        'Streetlight Pole',
        'Public roadway and greenway lighting poles and luminaires.',
        'Point',
        '#f59e0b',
        '[
            {"key": "fixture_type", "label": "Fixture Type", "type": "text", "required": true},
            {"key": "wattage", "label": "Wattage (W)", "type": "number", "required": true},
            {"key": "pole_material", "label": "Pole Material", "type": "text", "required": false},
            {"key": "smart_sensor", "label": "Smart Dimming Sensor", "type": "boolean", "required": false}
        ]'::jsonb,
        true
    ),
    (
        'TRAFFIC_SIGN',
        'Traffic Sign',
        'Regulatory, warning, and street-name traffic signage.',
        'Point',
        '#10b981',
        '[
            {"key": "mutcd_code", "label": "MUTCD Code", "type": "text", "required": true},
            {"key": "sign_text", "label": "Sign Legend", "type": "text", "required": true},
            {"key": "reflectivity_grade", "label": "Sheeting Grade", "type": "text", "required": false},
            {"key": "post_type", "label": "Post Type", "type": "text", "required": false}
        ]'::jsonb,
        true
    )
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Spatial Assets across Roanoke, VA (gis.assets)
--    condition_score is left NULL so public.inspections inserts below
--    automatically populate it via trg_inspections_sync_condition.
--    SL-006 and SGN-006 remain uninspected (condition_score = NULL).
-- ----------------------------------------------------------------------------
WITH asset_seed (
    asset_tag, type_code, name, status, install_date, attributes, lon, lat
) AS (
    VALUES
        -- Fire Hydrants (6)
        ('HYD-001', 'HYDRANT', 'Market Square Hydrant NW', 'active', DATE '2016-05-14',
         '{"manufacturer": "Mueller", "flow_psi": 72, "nozzle_count": 3, "flushed_this_year": true}'::jsonb, -79.9403, 37.2719),
        ('HYD-002', 'HYDRANT', 'Jefferson St & Elm Ave Hydrant', 'active', DATE '2018-09-20',
         '{"manufacturer": "American Darling", "flow_psi": 68, "nozzle_count": 3, "flushed_this_year": true}'::jsonb, -79.9412, 37.2668),
        ('HYD-003', 'HYDRANT', 'Wasena Park Greenway Hydrant', 'needs_repair', DATE '2009-04-03',
         '{"manufacturer": "Clow", "flow_psi": 51, "nozzle_count": 3, "flushed_this_year": false}'::jsonb, -79.9562, 37.2634),
        ('HYD-004', 'HYDRANT', 'Grandin Village Memorial Ave Hydrant', 'active', DATE '2020-07-11',
         '{"manufacturer": "Mueller", "flow_psi": 74, "nozzle_count": 3, "flushed_this_year": true}'::jsonb, -79.9746, 37.2618),
        ('HYD-005', 'HYDRANT', 'Williamson Rd & Orange Ave Hydrant', 'out_of_service', DATE '2004-10-19',
         '{"manufacturer": "Kennedy", "flow_psi": 32, "nozzle_count": 2, "flushed_this_year": false}'::jsonb, -79.9365, 37.2825),
        ('HYD-006', 'HYDRANT', 'Valley View Blvd West Hydrant', 'active', DATE '2022-03-28',
         '{"manufacturer": "American Darling", "flow_psi": 79, "nozzle_count": 3, "flushed_this_year": true}'::jsonb, -79.9618, 37.3021),

        -- Storm Catch Basins (6)
        ('CB-001', 'CATCH_BASIN', 'Campbell Ave & 1st St Inlet', 'active', DATE '2015-08-12',
         '{"grate_type": "Vane Grate", "depth_ft": 5.5, "sump_present": true, "last_cleaned": "2026-04-10"}'::jsonb, -79.9418, 37.2708),
        ('CB-002', 'CATCH_BASIN', 'Elmwood Park Amphitheater Basin', 'needs_repair', DATE '2011-06-05',
         '{"grate_type": "Standard Bar", "depth_ft": 4.2, "sump_present": true, "last_cleaned": "2025-11-18"}'::jsonb, -79.9396, 37.2686),
        ('CB-003', 'CATCH_BASIN', 'Old Southwest Highland Ave Basin', 'active', DATE '2017-11-02',
         '{"grate_type": "Bicycle Safe", "depth_ft": 6.0, "sump_present": true, "last_cleaned": "2026-06-02"}'::jsonb, -79.9478, 37.2649),
        ('CB-004', 'CATCH_BASIN', 'Brandon Ave & Colonial Basin', 'needs_repair', DATE '2008-03-21',
         '{"grate_type": "Curb Hood", "depth_ft": 4.8, "sump_present": false, "last_cleaned": "2025-08-29"}'::jsonb, -79.9635, 37.2535),
        ('CB-005', 'CATCH_BASIN', 'Roanoke River Greenway Basin #4', 'active', DATE '2021-04-15',
         '{"grate_type": "Vane Grate", "depth_ft": 5.0, "sump_present": true, "last_cleaned": "2026-09-14"}'::jsonb, -79.9274, 37.2662),
        ('CB-006', 'CATCH_BASIN', 'Orange Ave & 11th St NE Basin', 'retired', DATE '1997-09-09',
         '{"grate_type": "Cast Iron Flat", "depth_ft": 3.5, "sump_present": false, "last_cleaned": "2023-05-01"}'::jsonb, -79.9212, 37.2810),

        -- Streetlight Poles (6)
        ('SL-001', 'STREETLIGHT', 'Market St Pedestrian Cobrahead #12', 'active', DATE '2019-02-18',
         '{"fixture_type": "LED Cobrahead", "wattage": 120, "pole_material": "Aluminum", "smart_sensor": true}'::jsonb, -79.9391, 37.2724),
        ('SL-002', 'STREETLIGHT', 'Franklin Rd & Walnut Ave Light', 'active', DATE '2020-10-08',
         '{"fixture_type": "LED Acorn", "wattage": 85, "pole_material": "Cast Aluminum", "smart_sensor": true}'::jsonb, -79.9426, 37.2654),
        ('SL-003', 'STREETLIGHT', 'Mill Mountain Spur Overlook Pole', 'needs_repair', DATE '2013-07-22',
         '{"fixture_type": "LED Flood", "wattage": 150, "pole_material": "Galvanized Steel", "smart_sensor": false}'::jsonb, -79.9338, 37.2512),
        ('SL-004', 'STREETLIGHT', 'Towers Shopping Center Frontage Pole', 'active', DATE '2021-06-30',
         '{"fixture_type": "LED Cobrahead", "wattage": 140, "pole_material": "Aluminum", "smart_sensor": true}'::jsonb, -79.9585, 37.2591),
        ('SL-005', 'STREETLIGHT', 'Peters Creek Rd & Cove Rd Light', 'out_of_service', DATE '2010-12-01',
         '{"fixture_type": "HPS Cobrahead", "wattage": 250, "pole_material": "Wood", "smart_sensor": false}'::jsonb, -79.9818, 37.2896),
        ('SL-006', 'STREETLIGHT', 'Hershberger Rd Airport Corridor Pole', 'active', DATE '2025-09-12',
         '{"fixture_type": "LED Cobrahead", "wattage": 135, "pole_material": "Aluminum", "smart_sensor": true}'::jsonb, -79.9720, 37.3012),

        -- Traffic Signs (6)
        ('SGN-001', 'TRAFFIC_SIGN', 'Grandin Rd & Westover Stop Sign', 'active', DATE '2021-05-06',
         '{"mutcd_code": "R1-1", "sign_text": "STOP", "reflectivity_grade": "Diamond Grade", "post_type": "U-Channel"}'::jsonb, -79.9731, 37.2627),
        ('SGN-002', 'TRAFFIC_SIGN', 'Jefferson St Pedestrian Crossing Sign', 'active', DATE '2022-08-19',
         '{"mutcd_code": "W11-2", "sign_text": "PEDESTRIAN CROSSING", "reflectivity_grade": "Fluorescent Yellow-Green", "post_type": "Square Tube"}'::jsonb, -79.9408, 37.2701),
        ('SGN-003', 'TRAFFIC_SIGN', '13th St SE Speed Limit 25 Sign', 'needs_repair', DATE '2014-04-27',
         '{"mutcd_code": "R2-1", "sign_text": "SPEED LIMIT 25", "reflectivity_grade": "High Intensity Prismatic", "post_type": "U-Channel"}'::jsonb, -79.9145, 37.2678),
        ('SGN-004', 'TRAFFIC_SIGN', 'Williamson Rd School Zone 25 Sign', 'active', DATE '2023-01-17',
         '{"mutcd_code": "S1-1", "sign_text": "SCHOOL", "reflectivity_grade": "Fluorescent Yellow-Green", "post_type": "Square Tube"}'::jsonb, -79.9352, 37.2934),
        ('SGN-005', 'TRAFFIC_SIGN', 'Franklin Rd One Way Arrow Sign', 'retired', DATE '2007-11-11',
         '{"mutcd_code": "R6-1", "sign_text": "ONE WAY", "reflectivity_grade": "Engineer Grade", "post_type": "Wood"}'::jsonb, -79.9380, 37.2582),
        ('SGN-006', 'TRAFFIC_SIGN', 'Orange Ave & 24th St Yield Sign', 'active', DATE '2026-02-04',
         '{"mutcd_code": "R1-2", "sign_text": "YIELD", "reflectivity_grade": "Diamond Grade", "post_type": "Square Tube"}'::jsonb, -79.9108, 37.2838)
)
INSERT INTO gis.assets (
    asset_tag, asset_type_id, name, status, condition_score, install_date, attributes, geom
)
SELECT
    s.asset_tag,
    t.id,
    s.name,
    s.status,
    NULL,
    s.install_date,
    s.attributes,
    extensions.ST_SetSRID(extensions.ST_MakePoint(s.lon, s.lat), 4326)
FROM asset_seed AS s
JOIN gis.asset_types AS t
    ON t.code = s.type_code
ON CONFLICT (asset_tag) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Inspections (public.inspections)
--    Multi-date history on several assets; trg_inspections_sync_condition
--    automatically sets gis.assets.condition_score to the latest rating.
-- ----------------------------------------------------------------------------
WITH inspection_seed (asset_tag, inspector_name, condition_score, notes, inspected_at) AS (
    VALUES
        -- HYD-001 (history: 4 -> 5)
        ('HYD-001', 'M. Carter', 4, 'Minor cap paint wear; valve operates smoothly.', TIMESTAMPTZ '2025-05-10 09:30:00-04'),
        ('HYD-001', 'R. Patel',  5, 'Repainted barrel and flushed; 72 PSI static verified.', TIMESTAMPTZ '2026-05-12 10:15:00-04'),
        -- HYD-002
        ('HYD-002', 'R. Patel',  4, 'Good pressure and drainage after test flush.', TIMESTAMPTZ '2026-06-03 14:00:00-04'),
        -- HYD-003 (history: 3 -> 2)
        ('HYD-003', 'D. Brooks', 3, 'Stiff operating nut; recommended lubrication.', TIMESTAMPTZ '2025-09-18 11:20:00-04'),
        ('HYD-003', 'D. Brooks', 2, 'Leaking packing gland during test; valve hard to seat.', TIMESTAMPTZ '2026-08-21 08:45:00-04'),
        -- HYD-004
        ('HYD-004', 'M. Carter', 5, 'Excellent condition, clear 3-ft perimeter.', TIMESTAMPTZ '2026-07-09 13:10:00-04'),
        -- HYD-005 (history: 2 -> 1)
        ('HYD-005', 'J. Morales', 2, 'Low flow observed; possible lateral valve partially closed.', TIMESTAMPTZ '2025-10-02 15:40:00-04'),
        ('HYD-005', 'J. Morales', 1, 'Main stem sheared; bagged and marked out of service.', TIMESTAMPTZ '2026-09-14 09:05:00-04'),
        -- HYD-006
        ('HYD-006', 'R. Patel',  5, 'Newer installation; all nozzles and chains intact.', TIMESTAMPTZ '2026-08-05 11:00:00-04'),

        -- CB-001
        ('CB-001', 'A. Nguyen',  4, 'Cleaned leaf debris; concrete throat sound.', TIMESTAMPTZ '2026-04-10 08:30:00-04'),
        -- CB-002 (history: 3 -> 2)
        ('CB-002', 'A. Nguyen',  3, 'Moderate sediment buildup in sump.', TIMESTAMPTZ '2025-11-18 10:00:00-05'),
        ('CB-002', 'K. Owens',   2, 'Cracked concrete collar along curb face; frame slightly settled.', TIMESTAMPTZ '2026-09-22 13:45:00-04'),
        -- CB-003
        ('CB-003', 'A. Nguyen',  4, 'Clear outlet pipe; grate seats securely.', TIMESTAMPTZ '2026-06-02 09:25:00-04'),
        -- CB-004 (history: 3 -> 2)
        ('CB-004', 'K. Owens',   3, 'Heavy gravel accumulation after summer storm.', TIMESTAMPTZ '2025-08-29 14:30:00-04'),
        ('CB-004', 'K. Owens',   2, 'Broken grate bar and eroded mortar on brick wall.', TIMESTAMPTZ '2026-10-01 10:50:00-04'),
        -- CB-005
        ('CB-005', 'M. Carter',  5, 'Recently vac-cleaned; flow unobstructed to outfall.', TIMESTAMPTZ '2026-09-14 15:20:00-04'),
        -- CB-006
        ('CB-006', 'K. Owens',   1, 'Abandoned in place after streetscape realignment.', TIMESTAMPTZ '2024-04-12 11:10:00-04'),

        -- SL-001 (history: 4 -> 5)
        ('SL-001', 'T. Vance',   4, 'Photocell responsive; pole base bolts tight.', TIMESTAMPTZ '2025-07-15 20:10:00-04'),
        ('SL-001', 'T. Vance',   5, 'Smart node firmware updated; full lumen output.', TIMESTAMPTZ '2026-07-20 21:00:00-04'),
        -- SL-002
        ('SL-002', 'T. Vance',   5, 'Clean lens, decorative base intact.', TIMESTAMPTZ '2026-08-11 20:30:00-04'),
        -- SL-003
        ('SL-003', 'J. Morales', 2, 'Flickering driver and minor rust at anchor base.', TIMESTAMPTZ '2026-10-08 19:45:00-04'),
        -- SL-004
        ('SL-004', 'T. Vance',   4, 'Operating normally; minor scuff on handhole cover.', TIMESTAMPTZ '2026-06-19 21:15:00-04'),
        -- SL-005 (history: 3 -> 1)
        ('SL-005', 'J. Morales', 3, 'Legacy HPS ballast buzzing during warm-up.', TIMESTAMPTZ '2025-12-03 18:20:00-05'),
        ('SL-005', 'J. Morales', 1, 'Fixture dark; suspected underground feed fault.', TIMESTAMPTZ '2026-10-19 19:00:00-04'),

        -- SGN-001
        ('SGN-001', 'L. Grant',  5, 'High retroreflectivity; post plumb.', TIMESTAMPTZ '2026-05-25 10:00:00-04'),
        -- SGN-002
        ('SGN-002', 'L. Grant',  4, 'Clear visibility; trimmed nearby tree branch.', TIMESTAMPTZ '2026-07-30 11:40:00-04'),
        -- SGN-003 (history: 3 -> 2)
        ('SGN-003', 'L. Grant',  3, 'Slight sheeting fade on lower border.', TIMESTAMPTZ '2025-06-14 09:15:00-04'),
        ('SGN-003', 'L. Grant',  2, 'Post bent ~15 degrees from curb strike; sheeting peeling.', TIMESTAMPTZ '2026-10-12 14:20:00-04'),
        -- SGN-004
        ('SGN-004', 'D. Brooks', 5, 'Clean face and secure breakaway base.', TIMESTAMPTZ '2026-08-28 08:50:00-04'),
        -- SGN-005
        ('SGN-005', 'L. Grant',  2, 'Removed during corridor two-way conversion.', TIMESTAMPTZ '2024-09-05 16:00:00-04')
)
INSERT INTO public.inspections (asset_id, inspector_name, condition_score, notes, inspected_at)
SELECT
    a.id,
    s.inspector_name,
    s.condition_score,
    s.notes,
    s.inspected_at
FROM inspection_seed AS s
JOIN gis.assets AS a
    ON a.asset_tag = s.asset_tag
WHERE NOT EXISTS (
    SELECT 1
    FROM public.inspections AS existing
    WHERE existing.asset_id = a.id
      AND existing.inspected_at = s.inspected_at
);

-- ----------------------------------------------------------------------------
-- 4. Work Orders (public.work_orders)
-- ----------------------------------------------------------------------------
WITH work_order_seed (
    asset_tag, title, description, priority, status, estimated_cost, due_date, completed_at
) AS (
    VALUES
        (
            'HYD-005',
            'Replace sheared main stem on HYD-005',
            'Excavate barrel collar, install Mueller/Kennedy stem repair kit, pressure-test to 75 PSI, and remove out-of-service bag.',
            'critical',
            'open',
            1850.00,
            CURRENT_DATE - 7,
            NULL::timestamptz
        ),
        (
            'HYD-003',
            'Rebuild packing gland and lubricate operating nut',
            'Address packing leak identified during August flow check on Wasena Greenway hydrant.',
            'high',
            'in_progress',
            420.00,
            CURRENT_DATE + 5,
            NULL::timestamptz
        ),
        (
            'HYD-001',
            'Annual spring barrel repaint and hydrant flush',
            'Touch up red safety enamel and verify static pressure.',
            'low',
            'completed',
            165.00,
            DATE '2026-05-15',
            TIMESTAMPTZ '2026-05-12 10:30:00-04'
        ),
        (
            'CB-002',
            'Repair cracked concrete inlet collar at Elmwood Park',
            'Saw-cut spalled apron, reset frame, and pour high-early concrete collar.',
            'high',
            'open',
            2400.00,
            CURRENT_DATE - 3,
            NULL::timestamptz
        ),
        (
            'CB-004',
            'Replace broken storm grate bar and repoint brick wall',
            'Swap damaged curb hood grate with bicycle-safe vane grate and patch mortar.',
            'high',
            'open',
            980.00,
            CURRENT_DATE + 10,
            NULL::timestamptz
        ),
        (
            'CB-001',
            'Vacuum clean sump and clear debris',
            'Routine pre-summer vactor truck cleaning on Campbell Ave.',
            'medium',
            'completed',
            310.00,
            DATE '2026-04-15',
            TIMESTAMPTZ '2026-04-10 09:00:00-04'
        ),
        (
            'SL-005',
            'Diagnose underground feed fault & upgrade to LED cobrahead',
            'Locate faulted secondary cable along Peters Creek Rd and retrofit aging 250W HPS luminaire to 120W LED.',
            'critical',
            'in_progress',
            1650.00,
            CURRENT_DATE - 2,
            NULL::timestamptz
        ),
        (
            'SL-003',
            'Replace flickering LED driver and wire-brush pole base',
            'Bucket truck dispatch to Mill Mountain Spur overlook.',
            'medium',
            'open',
            540.00,
            CURRENT_DATE + 14,
            NULL::timestamptz
        ),
        (
            'SL-001',
            'Update smart dimming node firmware',
            'Apply scheduled wireless controller patch across Market St corridor.',
            'low',
            'completed',
            95.00,
            DATE '2026-07-25',
            TIMESTAMPTZ '2026-07-20 21:30:00-04'
        ),
        (
            'SGN-003',
            'Straighten bent U-channel post and replace 25 MPH sign face',
            'Install new High Intensity Prismatic R2-1 panel on 13th St SE.',
            'medium',
            'open',
            225.00,
            CURRENT_DATE + 7,
            NULL::timestamptz
        ),
        (
            'SGN-002',
            'Trim street tree foliage obscuring pedestrian sign',
            'Clear low limb within 30-ft sightline envelope.',
            'low',
            'completed',
            140.00,
            DATE '2026-08-01',
            TIMESTAMPTZ '2026-07-30 12:00:00-04'
        ),
        (
            'SGN-005',
            'Refurbish one-way sign panel',
            'Cancelled because Franklin Rd segment was converted to two-way traffic and sign retired.',
            'low',
            'cancelled',
            180.00,
            DATE '2024-09-15',
            NULL::timestamptz
        )
)
INSERT INTO public.work_orders (
    asset_id, inspection_id, title, description, priority, status, estimated_cost, due_date, completed_at
)
SELECT
    a.id,
    latest_insp.id,
    w.title,
    w.description,
    w.priority,
    w.status,
    w.estimated_cost,
    w.due_date,
    w.completed_at
FROM work_order_seed AS w
JOIN gis.assets AS a
    ON a.asset_tag = w.asset_tag
LEFT JOIN LATERAL (
    SELECT i.id
    FROM public.inspections AS i
    WHERE i.asset_id = a.id
    ORDER BY i.inspected_at DESC, i.created_at DESC
    LIMIT 1
) AS latest_insp ON true
WHERE NOT EXISTS (
    SELECT 1
    FROM public.work_orders AS existing
    WHERE existing.asset_id = a.id
      AND existing.title = w.title
);

COMMIT;
