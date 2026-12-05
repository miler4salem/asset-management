-- ============================================================================
-- 09_permitting_triggers.sql — Permitting Automations, Compliance Gates & Audit
-- Run after 07_audit_layer.sql and 08_permitting_schema.sql.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Auto-Generate Permit Number, Sync `x/y <-> geom`, & Lifecycle Timestamps
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION permitting.sync_permit_number_and_geom()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_prefix text;
    v_seq bigint;
BEGIN
    IF TG_OP = 'INSERT' AND NULLIF(BTRIM(COALESCE(NEW.permit_number, '')), '') IS NULL THEN
        SELECT s.prefix
        INTO v_prefix
        FROM permitting.permit_subtypes AS s
        WHERE s.id = NEW.permit_subtype_id;

        v_prefix := UPPER(COALESCE(NULLIF(BTRIM(v_prefix), ''), 'PRM'));
        v_seq := nextval('permitting.permit_number_seq');
        NEW.permit_number := v_prefix || '-' || EXTRACT(YEAR FROM CURRENT_DATE)::int::text || '-' || LPAD(v_seq::text, 5, '0');
    END IF;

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

    IF NEW.status = 'submitted' AND NEW.submitted_at IS NULL THEN
        NEW.submitted_at := now();
    END IF;

    IF NEW.status = 'closed' AND NEW.closed_at IS NULL THEN
        NEW.closed_at := now();
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_permits_sync_number_geom ON permitting.permits;
CREATE TRIGGER trg_permits_sync_number_geom
    BEFORE INSERT OR UPDATE ON permitting.permits
    FOR EACH ROW
    EXECUTE FUNCTION permitting.sync_permit_number_and_geom();

-- ----------------------------------------------------------------------------
-- 2. Trigger 1: Workflow & Fee Auto-Instantiation upon Submission
-- ----------------------------------------------------------------------------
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
                permit_id,
                template_id,
                step_order,
                task_name,
                assigned_role_code,
                is_blocking,
                due_date
            )
            SELECT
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
                permit_id,
                fee_schedule_id,
                fee_code,
                description,
                amount_assessed,
                is_required,
                status
            )
            SELECT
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

DROP TRIGGER IF EXISTS trg_permits_instantiate_workflow ON permitting.permits;
CREATE TRIGGER trg_permits_instantiate_workflow
    AFTER INSERT OR UPDATE OF status ON permitting.permits
    FOR EACH ROW
    EXECUTE FUNCTION permitting.instantiate_permit_workflow_and_fees();

-- ----------------------------------------------------------------------------
-- 3. Trigger 2: Task-to-Permit Status Rollup
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION permitting.rollup_permit_status_from_tasks()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_permit_id uuid;
    v_permit_status text;
    v_blocking_total integer;
    v_blocking_incomplete integer;
    v_any_activity boolean;
BEGIN
    v_permit_id := COALESCE(NEW.permit_id, OLD.permit_id);

    SELECT p.status
    INTO v_permit_status
    FROM permitting.permits AS p
    WHERE p.id = v_permit_id;

    IF v_permit_status NOT IN ('submitted', 'in_review') THEN
        RETURN NULL;
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE t.is_blocking),
        COUNT(*) FILTER (WHERE t.is_blocking AND t.status NOT IN ('approved', 'waived')),
        COALESCE(
            BOOL_OR(t.status IN ('in_progress', 'approved', 'revisions_required', 'waived')),
            false
        )
    INTO v_blocking_total, v_blocking_incomplete, v_any_activity
    FROM permitting.permit_tasks AS t
    WHERE t.permit_id = v_permit_id;

    IF v_blocking_total > 0 AND v_blocking_incomplete = 0 THEN
        UPDATE permitting.permits
        SET status = 'approved',
            approved_at = COALESCE(approved_at, now())
        WHERE id = v_permit_id;
    ELSIF v_permit_status = 'submitted' AND v_any_activity THEN
        UPDATE permitting.permits
        SET status = 'in_review'
        WHERE id = v_permit_id;
    END IF;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_permit_tasks_rollup_status ON permitting.permit_tasks;
CREATE TRIGGER trg_permit_tasks_rollup_status
    AFTER INSERT OR UPDATE OF status, is_blocking OR DELETE ON permitting.permit_tasks
    FOR EACH ROW
    EXECUTE FUNCTION permitting.rollup_permit_status_from_tasks();

-- ----------------------------------------------------------------------------
-- 4. Trigger 3: License & Issuance Compliance Gate
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION permitting.enforce_permit_issuance_gate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_req_contractor boolean;
    v_req_design_pro boolean;
    v_default_exp_days integer;
    v_has_valid_contractor boolean;
    v_has_valid_design_pro boolean;
    v_has_unpaid_required boolean;
BEGIN
    IF NEW.status = 'issued' AND OLD.status IS DISTINCT FROM 'issued' THEN
        SELECT
            s.requires_licensed_contractor,
            s.requires_design_professional,
            s.default_expiration_days
        INTO
            v_req_contractor,
            v_req_design_pro,
            v_default_exp_days
        FROM permitting.permit_subtypes AS s
        WHERE s.id = NEW.permit_subtype_id;

        IF COALESCE(v_req_contractor, false) THEN
            SELECT EXISTS (
                SELECT 1
                FROM permitting.permit_people AS pp
                JOIN permitting.person_licenses AS pl
                    ON pl.id = pp.person_license_id
                JOIN permitting.licenses AS l
                    ON l.id = pl.license_id
                WHERE pp.permit_id = NEW.id
                  AND pp.party_role = 'contractor'
                  AND pl.effective_date <= CURRENT_DATE
                  AND (pl.end_date IS NULL OR pl.end_date >= CURRENT_DATE)
                  AND l.status = 'active'
                  AND l.expiration_date >= CURRENT_DATE
            )
            INTO v_has_valid_contractor;

            IF NOT v_has_valid_contractor THEN
                RAISE EXCEPTION
                    'Cannot issue permit: an active, unexpired licensed contractor must be attached to this permit.';
            END IF;
        END IF;

        IF COALESCE(v_req_design_pro, false) THEN
            SELECT EXISTS (
                SELECT 1
                FROM permitting.permit_people AS pp
                JOIN permitting.person_licenses AS pl
                    ON pl.id = pp.person_license_id
                JOIN permitting.licenses AS l
                    ON l.id = pl.license_id
                WHERE pp.permit_id = NEW.id
                  AND pp.party_role = 'design_professional'
                  AND pl.effective_date <= CURRENT_DATE
                  AND (pl.end_date IS NULL OR pl.end_date >= CURRENT_DATE)
                  AND l.status = 'active'
                  AND l.expiration_date >= CURRENT_DATE
            )
            INTO v_has_valid_design_pro;

            IF NOT v_has_valid_design_pro THEN
                RAISE EXCEPTION
                    'Cannot issue permit: an active, unexpired licensed design professional must be attached to this permit.';
            END IF;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM permitting.permit_fees AS f
            WHERE f.permit_id = NEW.id
              AND f.is_required = true
              AND f.status = 'unpaid'
        )
        INTO v_has_unpaid_required;

        IF v_has_unpaid_required THEN
            RAISE EXCEPTION
                'Cannot issue permit: all required permit fees must be paid or waived before issuance.';
        END IF;

        NEW.issued_at := COALESCE(NEW.issued_at, now());
        NEW.expires_at := COALESCE(
            NEW.expires_at,
            NEW.issued_at + make_interval(days => COALESCE(v_default_exp_days, 180))
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_permits_issuance_gate ON permitting.permits;
CREATE TRIGGER trg_permits_issuance_gate
    BEFORE UPDATE OF status ON permitting.permits
    FOR EACH ROW
    EXECUTE FUNCTION permitting.enforce_permit_issuance_gate();

-- ----------------------------------------------------------------------------
-- 5. Trigger 4: Payment-to-Fee Reconciliation
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION permitting.reconcile_permit_fees_from_payments()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_permit_id uuid;
    v_total_paid numeric(12, 2);
    v_allocated numeric(12, 2) := 0.00;
    v_fee record;
BEGIN
    v_permit_id := COALESCE(NEW.permit_id, OLD.permit_id);

    SELECT COALESCE(SUM(p.amount_paid), 0.00)::numeric(12, 2)
    INTO v_total_paid
    FROM permitting.permit_payments AS p
    WHERE p.permit_id = v_permit_id;

    FOR v_fee IN
        SELECT id, amount_assessed, status
        FROM permitting.permit_fees
        WHERE permit_id = v_permit_id
          AND status <> 'waived'
        ORDER BY is_required DESC, created_at ASC, id ASC
    LOOP
        IF v_allocated + v_fee.amount_assessed <= v_total_paid THEN
            IF v_fee.status <> 'paid' THEN
                UPDATE permitting.permit_fees
                SET status = 'paid'
                WHERE id = v_fee.id;
            END IF;
            v_allocated := v_allocated + v_fee.amount_assessed;
        ELSE
            IF v_fee.status = 'paid' THEN
                UPDATE permitting.permit_fees
                SET status = 'unpaid'
                WHERE id = v_fee.id;
            END IF;
        END IF;
    END LOOP;

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_permit_payments_reconcile_fees ON permitting.permit_payments;
CREATE TRIGGER trg_permit_payments_reconcile_fees
    AFTER INSERT OR UPDATE OR DELETE ON permitting.permit_payments
    FOR EACH ROW
    EXECUTE FUNCTION permitting.reconcile_permit_fees_from_payments();

-- ----------------------------------------------------------------------------
-- 6. Trigger 5: Unified Audit Logging across Permitting Tables
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_audit_permitting_people ON permitting.people;
CREATE TRIGGER trg_audit_permitting_people
    AFTER INSERT OR UPDATE OR DELETE ON permitting.people
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permitting_licenses ON permitting.licenses;
CREATE TRIGGER trg_audit_permitting_licenses
    AFTER INSERT OR UPDATE OR DELETE ON permitting.licenses
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permitting_person_licenses ON permitting.person_licenses;
CREATE TRIGGER trg_audit_permitting_person_licenses
    AFTER INSERT OR UPDATE OR DELETE ON permitting.person_licenses
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permits ON permitting.permits;
CREATE TRIGGER trg_audit_permits
    AFTER INSERT OR UPDATE OR DELETE ON permitting.permits
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permit_people ON permitting.permit_people;
CREATE TRIGGER trg_audit_permit_people
    AFTER INSERT OR UPDATE OR DELETE ON permitting.permit_people
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permit_tasks ON permitting.permit_tasks;
CREATE TRIGGER trg_audit_permit_tasks
    AFTER INSERT OR UPDATE OR DELETE ON permitting.permit_tasks
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permit_fees ON permitting.permit_fees;
CREATE TRIGGER trg_audit_permit_fees
    AFTER INSERT OR UPDATE OR DELETE ON permitting.permit_fees
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

DROP TRIGGER IF EXISTS trg_audit_permit_payments ON permitting.permit_payments;
CREATE TRIGGER trg_audit_permit_payments
    AFTER INSERT OR UPDATE OR DELETE ON permitting.permit_payments
    FOR EACH ROW EXECUTE FUNCTION public.log_table_changes();

COMMIT;
