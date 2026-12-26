-- ============================================================
-- Migration 023: Extend safe patient deletion to untouched
--               pending bookings
--
-- Context:
--   Migration 022 restricted Safe Delete to status = 'cancelled'
--   only. In practice, public spam/mistake bookings may remain in
--   status = 'pending' with no financial or administrative action
--   (payment_status unpaid/null, all financial fields empty, zero
--   patient_visits). Those records are equally disposable and the
--   owner should be able to remove them via Safe Delete.
--
-- Change:
--   Safe allowlist condition updated from:
--     v_booking_rec.status = 'cancelled'
--   to:
--     v_booking_rec.status IN ('pending', 'cancelled')
--
--   All other safety checks are unchanged:
--   - payment_status must be NULL, 'unpaid', or 'failed'
--   - paid_amount must be NULL or 0
--   - payment_reference must be NULL
--   - payment_note must be NULL
--   - paid_at must be NULL
--   - zero patient_visits required
--   - COALESCE fail-closed for NULL values
--
--   Force mode, locking behaviour, SECURITY DEFINER, ownership,
--   search_path hardening, and privilege grants are all unchanged.
--
-- The function is callable only by service_role.
-- The Next.js API layer additionally requires
--   verifyAdmin({ allowedRoles: ["owner"] }).
-- ============================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.safe_delete_patient(
  p_patient_id UUID,
  p_force      BOOLEAN DEFAULT FALSE
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  v_patient_id_check  UUID;
  v_visit_count       INTEGER := 0;
  v_booking_count     INTEGER := 0;
  v_protected_count   INTEGER := 0;
  v_booking_rec       RECORD;
BEGIN
  -- 1. Lock the patient row exclusively before any validation.
  --    FOR UPDATE on the parent row prevents concurrent FK-referencing
  --    inserts into public.patient_visits and public.bookings:
  --    child inserts require a KEY SHARE lock on the parent row, which
  --    conflicts with our UPDATE exclusive lock.
  SELECT id INTO v_patient_id_check
  FROM public.patients
  WHERE id = p_patient_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'patient_not_found');
  END IF;

  -- ================================================================
  --  SAFE MODE  (p_force = false / NULL)
  -- ================================================================
  IF NOT COALESCE(p_force, FALSE) THEN

    -- 2. Count clinical visit history while holding the patient lock.
    --    Any visits block safe deletion (CASCADE would destroy clinical records).
    SELECT COUNT(*) INTO v_visit_count
    FROM public.patient_visits
    WHERE patient_id = p_patient_id;

    -- 3. Lock all linked booking rows and apply the strict allowlist.
    --
    --    Safe statuses: 'pending' (untouched spam/mistake) or 'cancelled'.
    --    'confirmed' and 'completed' are always protected.
    --
    --    COALESCE(..., FALSE) ensures full fail-closed behaviour under
    --    SQL three-valued logic:
    --      - If status IS NULL: NULL IN ('pending','cancelled') → NULL (false)
    --        → whole AND chain → NULL
    --        → COALESCE(NULL, FALSE) → FALSE
    --        → NOT FALSE → TRUE → booking is protected.
    --    Unknown/future status or payment_status values fail the positive
    --    IN checks and are treated as protected by default.
    FOR v_booking_rec IN
      SELECT id,
             status,
             payment_status,
             paid_amount,
             payment_reference,
             payment_note,
             paid_at
      FROM public.bookings
      WHERE patient_id = p_patient_id
      FOR UPDATE
    LOOP
      v_booking_count := v_booking_count + 1;

      IF NOT COALESCE((
        v_booking_rec.status IN ('pending', 'cancelled')
        AND (v_booking_rec.payment_status IS NULL
             OR v_booking_rec.payment_status IN ('unpaid', 'failed'))
        AND (v_booking_rec.paid_amount IS NULL OR v_booking_rec.paid_amount = 0)
        AND v_booking_rec.payment_reference IS NULL
        AND v_booking_rec.payment_note    IS NULL
        AND v_booking_rec.paid_at         IS NULL
      ), FALSE) THEN
        v_protected_count := v_protected_count + 1;
      END IF;
    END LOOP;

    -- 4. If any protected history exists, return summary without deleting.
    IF v_visit_count > 0 OR v_protected_count > 0 THEN
      RETURN jsonb_build_object(
        'result',  'force_required',
        'summary', jsonb_build_object(
          'bookings',           v_booking_count,
          'visits',             v_visit_count,
          'protected_bookings', v_protected_count
        )
      );
    END IF;

    -- 5. All checks passed on locked, live data.
    --    Delete all linked bookings (all passed the allowlist).
    --    ON DELETE SET NULL fires on public.patient_visits.booking_id
    --    for any visit referencing these bookings — but safe mode already
    --    confirmed zero visits exist, so no rows are affected.
    DELETE FROM public.bookings WHERE patient_id = p_patient_id;

    -- 6. Delete the patient row.
    --    ON DELETE CASCADE fires on public.patient_visits — none exist (step 2).
    --    ON DELETE SET NULL fires on public.bookings — all deleted (step 5).
    DELETE FROM public.patients WHERE id = p_patient_id;

    RETURN jsonb_build_object(
      'result',           'deleted',
      'mode',             'safe',
      'bookings_deleted', v_booking_count,
      'visits_deleted',   0
    );

  -- ================================================================
  --  FORCE MODE  (p_force = true)
  -- ================================================================
  ELSE

    -- 2. Count visit history while holding the patient lock.
    SELECT COUNT(*) INTO v_visit_count
    FROM public.patient_visits
    WHERE patient_id = p_patient_id;

    -- 3. Lock all linked booking rows and count them.
    --    No allowlist check — force mode bypasses safe restrictions.
    FOR v_booking_rec IN
      SELECT id
      FROM public.bookings
      WHERE patient_id = p_patient_id
      FOR UPDATE
    LOOP
      v_booking_count := v_booking_count + 1;
    END LOOP;

    -- 4. Delete all linked visits first (explicit delete; accurate count;
    --    avoids relying on patient CASCADE order).
    DELETE FROM public.patient_visits WHERE patient_id = p_patient_id;

    -- 5. Delete all linked bookings.
    --    receipt_token, booking_reference, payment data removed with the row.
    --    Receipt URLs stop resolving after this step.
    DELETE FROM public.bookings WHERE patient_id = p_patient_id;

    -- 6. Delete the patient row.
    --    No cascade fires (children already deleted above).
    DELETE FROM public.patients WHERE id = p_patient_id;

    RETURN jsonb_build_object(
      'result',           'deleted',
      'mode',             'force',
      'bookings_deleted', v_booking_count,
      'visits_deleted',   v_visit_count
    );

  END IF;
END;
$$;

-- Ensure the function is owned by postgres so SECURITY DEFINER
-- executes with superuser privileges (required for DELETE on
-- public.bookings and public.patient_visits, which have no DELETE
-- grant for service_role per migration 020).
ALTER FUNCTION public.safe_delete_patient(uuid, boolean) OWNER TO postgres;

-- Revoke the default PUBLIC execute privilege and any role-specific grants.
-- Two-parameter signature must be used for all privilege statements.
REVOKE ALL ON FUNCTION public.safe_delete_patient(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.safe_delete_patient(uuid, boolean) FROM anon;
REVOKE ALL ON FUNCTION public.safe_delete_patient(uuid, boolean) FROM authenticated;

-- Grant execution only to service_role (server-side API exclusively).
GRANT EXECUTE ON FUNCTION public.safe_delete_patient(uuid, boolean) TO service_role;

COMMIT;
