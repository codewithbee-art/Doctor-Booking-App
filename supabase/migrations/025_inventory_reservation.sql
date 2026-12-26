-- ============================================================
-- Migration 025: Atomic Inventory Reservation
-- ============================================================
-- Prerequisites (run these diagnostic queries BEFORE applying
-- this migration and review results with the admin):
--
--   See scripts/diagnostic-inventory.sql
--
-- Do NOT apply this migration until:
--   1. Diagnostic query A shows no products with stock_quantity < 0.
--      If negatives exist, correct them manually FIRST.
--   2. Diagnostic query C has been reviewed for active orders.
--   3. Diagnostic query D has been reviewed for stock consistency.
--
-- Migration 024 (appointment booking concurrency) is planned
-- separately. This migration does not depend on 024.
-- Both may be applied in sequence.
--
-- ROLLBACK: see scripts/diagnostic-inventory.sql (rollback section)
-- ============================================================

BEGIN;

-- ============================================================
-- Step 1: New columns on orders
-- ============================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS stock_reserved    boolean     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS idempotency_key   text,
  ADD COLUMN IF NOT EXISTS idempotency_hash  text;

-- Partial unique index: allows multiple NULL values, enforces
-- uniqueness only among non-null idempotency keys.
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency_key
  ON public.orders (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ============================================================
-- Step 2: Backfill stock_reserved for active confirmed orders
--
-- ASSUMPTION: The old non-atomic reduceStock() correctly
-- deducted stock for all orders currently in confirmed,
-- ready_for_pickup, or out_for_delivery status.
--
-- If diagnostic query D revealed anomalies, reconcile them
-- manually BEFORE running this step.
--
-- pending / needs_review : stock was NOT deducted by the old
--   system → stock_reserved stays false (default).
-- completed  : stock was permanently consumed at confirm;
--   stock_reserved stays false to prevent erroneous restoration.
-- cancelled  : stock was restored (if confirmed) or never
--   deducted (if pending) → stays false.
-- ============================================================

UPDATE public.orders
SET    stock_reserved = true
WHERE  order_status IN ('confirmed', 'ready_for_pickup', 'out_for_delivery');

-- ============================================================
-- Step 3: CHECK constraint on products.stock_quantity
--
-- NOT VALID: applies to new writes immediately but does NOT
-- scan existing rows. This allows the migration to run even if
-- the diagnostic queries have not been reviewed yet.
-- After confirming that no negatives exist (or correcting them),
-- validate manually:
--   ALTER TABLE public.products
--     VALIDATE CONSTRAINT chk_stock_quantity_non_negative;
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE  conname    = 'chk_stock_quantity_non_negative'
      AND  conrelid   = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_stock_quantity_non_negative
      CHECK (stock_quantity >= 0) NOT VALID;
  END IF;
END;
$$;

-- ============================================================
-- Step 4: Trigger — sync stock_status from stock_quantity
--
-- Fires BEFORE INSERT and BEFORE UPDATE OF stock_quantity,
-- stock_status to prevent non-hidden products from having a
-- stock_status that contradicts their stock_quantity.
--
-- Rules:
--   hidden      → preserved regardless of quantity change.
--   qty <= 0    → out_of_stock
--   qty <= 5    → low_stock
--   qty >  5    → in_stock
--
-- If admin changes ONLY stock_status (not stock_quantity),
-- the trigger fires via UPDATE OF stock_status and enforces
-- consistency — except it always preserves 'hidden'.
-- ============================================================

CREATE OR REPLACE FUNCTION public.sync_stock_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Preserve hidden status unconditionally.
  IF NEW.stock_status = 'hidden' THEN
    RETURN NEW;
  END IF;

  -- Auto-derive status from quantity.
  NEW.stock_status := CASE
    WHEN NEW.stock_quantity <= 0 THEN 'out_of_stock'::public.stock_status
    WHEN NEW.stock_quantity <= 5 THEN 'low_stock'::public.stock_status
    ELSE                              'in_stock'::public.stock_status
  END;

  RETURN NEW;
END;
$$;

-- Drop existing trigger if present (idempotent re-run).
DROP TRIGGER IF EXISTS trg_sync_stock_status ON public.products;

CREATE TRIGGER trg_sync_stock_status
  BEFORE INSERT OR UPDATE OF stock_quantity, stock_status
  ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_stock_status();

-- ============================================================
-- Step 5: Backfill stale stock_status values
--
-- Only corrects non-hidden products with stock_quantity >= 0.
-- Products with negative quantities are intentionally left
-- unchanged to surface for manual review.
-- ============================================================

UPDATE public.products
SET    stock_status = CASE
         WHEN stock_quantity <= 0 THEN 'out_of_stock'::public.stock_status
         WHEN stock_quantity <= 5 THEN 'low_stock'::public.stock_status
         ELSE                          'in_stock'::public.stock_status
       END
WHERE  stock_status != 'hidden'
  AND  stock_quantity >= 0;

-- ============================================================
-- Step 6: checkout_and_reserve()
--
-- Atomically:
--   Phase 0  — Advisory lock (serialises duplicate key submissions)
--   Phase 1  — Idempotency check (return existing order if key seen)
--   Phase 2  — Input validation (items non-empty, fulfillment method)
--   Phase 3  — FOR UPDATE lock each product (product_id ORDER to
--              prevent deadlocks), validate active/non-hidden/stock
--   Phase 4  — Fulfillment constraint check (allow_delivery/pickup)
--   Phase 5  — Compute totals using DB prices
--   Phase 6  — Generate unique order_number (loop)
--   Phase 7  — Generate receipt_token
--   Phase 8  — Fetch payment_methods_snapshot
--   Phase 9  — INSERT order (with idempotency_key, stock_reserved=false)
--   Phase 10 — INSERT order_items (original rows, DB prices)
--   Phase 11 — Deduct stock (trigger syncs stock_status)
--   Phase 12 — SET stock_reserved = true
--   Phase 14 — RETURN success JSONB
--
-- On any error before Phase 9: RETURN error JSONB (nothing was
-- written — implicit transaction has nothing to roll back).
-- On any unexpected exception from Phase 9 onward: Postgres
-- automatically rolls back all writes in the transaction.
--
-- p_items JSONB format: [{"product_id": "uuid", "quantity": N}, ...]
-- ============================================================

CREATE OR REPLACE FUNCTION public.checkout_and_reserve(
  p_customer_name       text,
  p_customer_phone      text,
  p_customer_email      text,
  p_fulfillment_method  text,
  p_delivery_address    text,
  p_delivery_notes      text,
  p_payment_preference  text,
  p_notes               text,
  p_idempotency_key     text,
  p_idempotency_hash    text,
  p_items               jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
-- extensions schema required for gen_random_bytes() (pgcrypto),
-- which Supabase installs in the extensions schema rather than public.
SET search_path = public, extensions
AS $$
DECLARE
  v_existing          record;
  v_agg               record;
  v_item_row          record;
  v_product           record;
  v_order_id          uuid;
  v_order_number      text;
  v_receipt_token     text;
  v_order_status      text;
  v_has_consultation  boolean    := false;
  v_subtotal          numeric(10,2) := 0;
  v_delivery_fee      numeric(10,2) := 0;
  v_total             numeric(10,2);
  v_unit_price        numeric(10,2);
  v_line_sub          numeric(10,2);
  v_attempts          int        := 0;
  v_payment_snap      jsonb;
  v_payment_pref      text;
  v_valid_item_count  int;
BEGIN
  -- ── Phase 0: Advisory lock (transaction-level; released on commit) ──
  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key));

  -- ── Phase 1: Idempotency check ──────────────────────────────────────
  SELECT id,
         order_number,
         receipt_token,
         order_status,
         has_consultation_items,
         subtotal,
         total,
         idempotency_hash
  INTO   v_existing
  FROM   public.orders
  WHERE  idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.idempotency_hash IS DISTINCT FROM p_idempotency_hash THEN
      RETURN jsonb_build_object(
        'success', false,
        'error',   'Checkout session conflict. Please refresh the page and try again.'
      );
    END IF;
    -- Exact same request retried — return the original order.
    RETURN jsonb_build_object(
      'success',                true,
      'idempotent',             true,
      'order_id',               v_existing.id,
      'order_number',           v_existing.order_number,
      'receipt_token',          v_existing.receipt_token,
      'order_status',           v_existing.order_status,
      'has_consultation_items', v_existing.has_consultation_items,
      'subtotal',               v_existing.subtotal,
      'total',                  v_existing.total
    );
  END IF;

  -- ── Phase 2: Basic input validation ─────────────────────────────────
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Cart is empty.');
  END IF;

  IF p_fulfillment_method NOT IN ('pickup', 'delivery') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid fulfillment method.');
  END IF;

  -- ── Phase 2b: Strict item validation — reject entire checkout on any malformed entry ──
  -- Every element must have:
  --   • a non-null, non-empty string that matches UUID format for product_id
  --   • a numeric string that casts to an integer >= 1 for quantity
  -- Comparing valid count vs total prevents silent skipping of bad rows and
  -- ensures we never create an empty or incomplete order.
  SELECT COUNT(*)
  INTO   v_valid_item_count
  FROM   jsonb_array_elements(p_items) AS elem
  WHERE  (elem->>'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND  (elem->>'quantity')   ~  '^[0-9]+$'
    AND  (elem->>'quantity')::int >= 1;

  IF v_valid_item_count <> jsonb_array_length(p_items) THEN
    RETURN jsonb_build_object('success', false,
      'error', 'Invalid cart: one or more items have a missing product ID or invalid quantity. Please refresh and try again.');
  END IF;

  -- ── Phase 3 & 4: Lock products, validate, check fulfillment ─────────
  -- Aggregate duplicate product_ids first; then lock in product_id ORDER
  -- to guarantee consistent lock acquisition across concurrent calls.
  FOR v_agg IN
    SELECT
      (elem->>'product_id')::uuid      AS product_id,
      SUM((elem->>'quantity')::int)    AS total_qty
    FROM   jsonb_array_elements(p_items) AS elem
    WHERE  (elem->>'product_id') IS NOT NULL
      AND  (elem->>'quantity')::int > 0
    GROUP  BY (elem->>'product_id')::uuid
    ORDER  BY (elem->>'product_id')::uuid          -- deadlock prevention
  LOOP
    SELECT id, name, price, sale_price,
           stock_quantity, stock_status,
           is_active, requires_consultation,
           allow_delivery, allow_pickup
    INTO   v_product
    FROM   public.products
    WHERE  id = v_agg.product_id
    FOR UPDATE;                                    -- row-level lock held until commit

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false,
        'error', 'One or more products are no longer available.');
    END IF;

    IF NOT v_product.is_active THEN
      RETURN jsonb_build_object('success', false,
        'error', format('"%s" is no longer active.', v_product.name));
    END IF;

    IF v_product.stock_status = 'hidden' THEN
      RETURN jsonb_build_object('success', false,
        'error', format('"%s" is no longer available.', v_product.name));
    END IF;

    IF v_product.stock_quantity < v_agg.total_qty THEN
      RETURN jsonb_build_object('success', false,
        'error', format(
          'Insufficient stock for "%s". Available: %s, Required: %s.',
          v_product.name,
          v_product.stock_quantity,
          v_agg.total_qty
        ));
    END IF;

    -- Fulfillment constraint
    IF p_fulfillment_method = 'delivery' AND NOT v_product.allow_delivery THEN
      RETURN jsonb_build_object('success', false,
        'error', format('"%s" is not available for delivery. Please choose pickup.',
          v_product.name));
    END IF;
    IF p_fulfillment_method = 'pickup' AND NOT v_product.allow_pickup THEN
      RETURN jsonb_build_object('success', false,
        'error', format('"%s" is not available for pickup. Please choose delivery.',
          v_product.name));
    END IF;

    -- ── Phase 5: Accumulate totals (DB prices, effectivePrice logic) ──
    v_unit_price := CASE
      WHEN v_product.sale_price IS NOT NULL
        AND v_product.sale_price > 0
        AND v_product.sale_price < v_product.price
      THEN v_product.sale_price
      ELSE v_product.price
    END;
    v_line_sub   := v_unit_price * v_agg.total_qty;
    v_subtotal   := v_subtotal + v_line_sub;

    IF v_product.requires_consultation THEN
      v_has_consultation := true;
    END IF;
  END LOOP;

  v_total        := v_subtotal + v_delivery_fee;
  v_order_status := CASE WHEN v_has_consultation THEN 'needs_review' ELSE 'pending' END;

  -- ── Phase 6: Generate unique order number (up to 10 attempts) ───────
  LOOP
    v_order_number :=
      'ORD-' || to_char(now(), 'YYMMDD') || '-' ||
      upper(substring(encode(gen_random_bytes(2), 'hex'), 1, 4));

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.orders WHERE order_number = v_order_number
    );

    v_attempts := v_attempts + 1;
    IF v_attempts >= 10 THEN
      RAISE EXCEPTION 'Could not generate a unique order number after 10 attempts';
    END IF;
  END LOOP;

  -- ── Phase 7: Generate receipt token (160-bit hex; same format as TS) ─
  v_receipt_token := encode(gen_random_bytes(20), 'hex');

  -- ── Phase 8: Payment methods snapshot ───────────────────────────────
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'method_type',    m.method_type,
        'display_name',   m.display_name,
        'bank_name',      m.bank_name,
        'account_holder', m.account_holder,
        'account_number', m.account_number,
        'branch',         m.branch,
        'wallet_name',    m.wallet_name,
        'wallet_number',  m.wallet_number,
        'qr_image_url',   m.qr_image_url,
        'instructions',   m.instructions
      ) ORDER BY m.display_order
    ),
    '[]'::jsonb
  )
  INTO v_payment_snap
  FROM public.payment_methods m
  WHERE m.is_enabled = true;

  -- Sanitise payment_preference
  v_payment_pref := CASE
    WHEN p_payment_preference IN
         ('pay_later','pay_on_pickup','pay_on_delivery','pay_now_later_phase')
    THEN p_payment_preference
    ELSE 'pay_later'
  END;

  -- ── Phase 9: INSERT order ────────────────────────────────────────────
  INSERT INTO public.orders (
    order_number,
    customer_name,       customer_phone,     customer_email,
    fulfillment_method,  delivery_address,   delivery_notes,
    order_status,        payment_preference, payment_status,
    subtotal,            delivery_fee,       total,
    has_consultation_items, notes,
    payment_methods_snapshot, payment_reference,
    receipt_token,
    idempotency_key,     idempotency_hash,
    stock_reserved
  )
  VALUES (
    v_order_number,
    p_customer_name,
    p_customer_phone,
    NULLIF(p_customer_email, ''),
    p_fulfillment_method::public.order_fulfillment_method,
    CASE WHEN p_fulfillment_method = 'delivery'
         THEN NULLIF(p_delivery_address, '') ELSE NULL END,
    NULLIF(p_delivery_notes, ''),
    v_order_status::public.shop_order_status,
    v_payment_pref::public.shop_payment_preference,
    'unpaid'::public.shop_payment_status,
    v_subtotal,
    v_delivery_fee,
    v_total,
    v_has_consultation,
    NULLIF(p_notes, ''),
    CASE WHEN jsonb_array_length(v_payment_snap) > 0 THEN v_payment_snap ELSE NULL END,
    v_order_number,      -- payment_reference = order_number (matches TypeScript behaviour)
    v_receipt_token,
    p_idempotency_key,
    p_idempotency_hash,
    false                -- set true in Phase 12 after deductions succeed
  )
  RETURNING id INTO v_order_id;

  -- ── Phase 10: INSERT order_items (one row per input item) ────────────
  -- Uses DB prices; preserves original line-item rows (not aggregated).
  FOR v_item_row IN
    SELECT
      (elem->>'product_id')::uuid  AS product_id,
      (elem->>'quantity')::int     AS quantity
    FROM   jsonb_array_elements(p_items) AS elem
    WHERE  (elem->>'product_id') IS NOT NULL
      AND  (elem->>'quantity')::int > 0
  LOOP
    -- Re-select product data (rows still locked from Phase 3; no FOR UPDATE needed).
    SELECT id, name, price, sale_price,
           requires_consultation, allow_delivery, allow_pickup
    INTO   v_product
    FROM   public.products
    WHERE  id = v_item_row.product_id;

    IF NOT FOUND THEN CONTINUE; END IF;

    v_unit_price := CASE
      WHEN v_product.sale_price IS NOT NULL
        AND v_product.sale_price > 0
        AND v_product.sale_price < v_product.price
      THEN v_product.sale_price
      ELSE v_product.price
    END;

    INSERT INTO public.order_items (
      order_id,          product_id,
      product_name_snapshot,
      quantity,          unit_price,  subtotal,
      requires_consultation_snapshot,
      allow_delivery_snapshot,
      allow_pickup_snapshot
    )
    VALUES (
      v_order_id,        v_item_row.product_id,
      v_product.name,
      v_item_row.quantity,
      v_unit_price,
      v_unit_price * v_item_row.quantity,
      v_product.requires_consultation,
      v_product.allow_delivery,
      v_product.allow_pickup
    );
  END LOOP;

  -- ── Phase 11: Deduct stock (trigger auto-syncs stock_status) ─────────
  FOR v_agg IN
    SELECT
      (elem->>'product_id')::uuid   AS product_id,
      SUM((elem->>'quantity')::int) AS total_qty
    FROM   jsonb_array_elements(p_items) AS elem
    WHERE  (elem->>'product_id') IS NOT NULL
      AND  (elem->>'quantity')::int > 0
    GROUP  BY (elem->>'product_id')::uuid
  LOOP
    UPDATE public.products
    SET    stock_quantity = stock_quantity - v_agg.total_qty
    WHERE  id = v_agg.product_id;
    -- trg_sync_stock_status fires here and updates stock_status automatically.
  END LOOP;

  -- ── Phase 12: Mark reservation ────────────────────────────────────────
  UPDATE public.orders
  SET    stock_reserved = true
  WHERE  id = v_order_id;

  -- ── Phase 14: Return success ──────────────────────────────────────────
  RETURN jsonb_build_object(
    'success',                true,
    'order_id',               v_order_id,
    'order_number',           v_order_number,
    'receipt_token',          v_receipt_token,
    'order_status',           v_order_status,
    'has_consultation_items', v_has_consultation,
    'subtotal',               v_subtotal,
    'total',                  v_total
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.checkout_and_reserve(
  text, text, text, text, text, text, text, text, text, text, jsonb
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.checkout_and_reserve(
  text, text, text, text, text, text, text, text, text, text, jsonb
) TO service_role;

-- ============================================================
-- Step 7: admin_update_order()
--
-- Atomically handles all admin PATCH fields including:
--   - Non-status updates (delivery_fee, consultation, payment fields)
--   - Status transitions with canTransition rules
--   - Consultation gate (block confirm without review)
--   - Payment gates (delivery must be paid; complete must be paid)
--   - Stock: legacy-confirm deduction, cancel release, complete clear
--
-- p_updates JSONB keys (all optional):
--   order_status, payment_status, cancel_reason, delivery_fee,
--   consultation_reviewed, consultation_review_note,
--   payment_reference, paid_amount, payment_note, paid_at
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_update_order(
  p_order_id uuid,
  p_updates  jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
-- Consistent with checkout_and_reserve; extensions schema available for future use.
SET search_path = public, extensions
AS $$
DECLARE
  v_order              record;
  v_new_status         text;
  v_new_pay_status     text;
  v_eff_pay_status     text;
  v_cancel_reason      text;
  v_consult_reviewed   boolean;
  v_is_reviewed        boolean;
  v_item               record;
  v_product            record;
  v_delivery_fee       numeric(10,2);
  v_new_total          numeric(10,2);
  v_stock_reserved_new boolean;
BEGIN
  -- Step 1: Lock the order row.
  SELECT * INTO v_order
  FROM   public.orders
  WHERE  id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Order not found.');
  END IF;

  -- Step 2: Extract update fields.
  v_new_status      := p_updates->>'order_status';
  v_new_pay_status  := p_updates->>'payment_status';
  v_cancel_reason   := p_updates->>'cancel_reason';

  -- Step 3: Validate enum values.
  IF v_new_status IS NOT NULL AND v_new_status NOT IN (
    'pending','needs_review','confirmed',
    'ready_for_pickup','out_for_delivery','completed','cancelled'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid order status.');
  END IF;

  IF v_new_pay_status IS NOT NULL AND v_new_pay_status NOT IN (
    'unpaid','pending','paid','failed','refunded'
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid payment status.');
  END IF;

  IF (p_updates ? 'delivery_fee') AND (p_updates->>'delivery_fee') IS NOT NULL THEN
    v_delivery_fee := (p_updates->>'delivery_fee')::numeric(10,2);
    IF v_delivery_fee < 0 THEN
      RETURN jsonb_build_object('success', false,
        'error', 'Delivery fee cannot be negative.');
    END IF;
  END IF;

  -- Effective payment status (the value that will exist after this update).
  v_eff_pay_status := COALESCE(v_new_pay_status, v_order.payment_status::text);

  -- ── Status transition block ──────────────────────────────────────────
  -- 5a: Terminal state guard. Checked whenever order_status is present in
  -- p_updates — BEFORE the same-status check — so that re-applying
  -- 'cancelled' or 'completed' to a terminal order returns an error
  -- instead of silently succeeding and appending duplicate notes.
  IF v_new_status IS NOT NULL
     AND v_order.order_status::text IN ('cancelled', 'completed') THEN
    RETURN jsonb_build_object('success', false,
      'error', format('Cannot change status from "%s".', v_order.order_status));
  END IF;

  IF v_new_status IS NOT NULL AND v_new_status != v_order.order_status::text THEN

    -- 5b: canTransition rules.
    IF NOT (
      -- pending / needs_review → confirmed, cancelled
      ( v_order.order_status::text IN ('pending','needs_review')
        AND v_new_status IN ('confirmed','cancelled') )
      -- confirmed → ready_for_pickup (pickup only)
      OR ( v_order.order_status::text = 'confirmed'
           AND v_new_status = 'ready_for_pickup'
           AND v_order.fulfillment_method::text = 'pickup' )
      -- confirmed → out_for_delivery (delivery only)
      OR ( v_order.order_status::text = 'confirmed'
           AND v_new_status = 'out_for_delivery'
           AND v_order.fulfillment_method::text = 'delivery' )
      -- confirmed → completed, cancelled
      OR ( v_order.order_status::text = 'confirmed'
           AND v_new_status IN ('completed','cancelled') )
      -- ready_for_pickup / out_for_delivery → completed, cancelled
      OR ( v_order.order_status::text IN ('ready_for_pickup','out_for_delivery')
           AND v_new_status IN ('completed','cancelled') )
    ) THEN
      RETURN jsonb_build_object('success', false,
        'error', format('Cannot change status from "%s" to "%s".',
          v_order.order_status, v_new_status));
    END IF;

    -- 5b: Consultation gate.
    IF v_new_status = 'confirmed' AND v_order.has_consultation_items THEN
      v_consult_reviewed := (p_updates->>'consultation_reviewed')::boolean;
      v_is_reviewed := COALESCE(v_consult_reviewed, v_order.consultation_reviewed, false);
      IF NOT v_is_reviewed THEN
        RETURN jsonb_build_object('success', false,
          'error', 'Consultation must be reviewed before confirming this order. '
                   'Please mark consultation as reviewed first.');
      END IF;
    END IF;

    -- 5c: Payment gates.
    IF v_new_status = 'out_for_delivery' AND v_eff_pay_status != 'paid' THEN
      RETURN jsonb_build_object('success', false,
        'error', 'Delivery orders must be paid before dispatch. '
                 'Please update payment status to Paid first.');
    END IF;

    IF v_new_status = 'ready_for_pickup'
       AND v_eff_pay_status IN ('failed','refunded') THEN
      RETURN jsonb_build_object('success', false,
        'error', 'Cannot mark ready for pickup when payment status is failed or refunded.');
    END IF;

    IF v_new_status = 'completed' AND v_eff_pay_status != 'paid' THEN
      RETURN jsonb_build_object('success', false,
        'error', 'Payment must be marked as paid before completing this order.');
    END IF;

    -- 5d: Stock handling.

    IF v_new_status = 'confirmed' AND NOT v_order.stock_reserved THEN
      -- Legacy path: pre-migration pending order. Validate and deduct now.
      -- Validate first (FOR UPDATE in product_id order).
      FOR v_item IN
        SELECT   oi.product_id,
                 SUM(oi.quantity) AS total_qty,
                 MAX(oi.product_name_snapshot) AS product_name
        FROM     public.order_items oi
        WHERE    oi.order_id = p_order_id
          AND    oi.product_id IS NOT NULL
        GROUP BY oi.product_id
        ORDER BY oi.product_id
      LOOP
        SELECT id, name, stock_quantity INTO v_product
        FROM   public.products
        WHERE  id = v_item.product_id
        FOR UPDATE;

        IF NOT FOUND THEN CONTINUE; END IF;

        IF v_product.stock_quantity < v_item.total_qty THEN
          RETURN jsonb_build_object('success', false,
            'error', format(
              'Insufficient stock for "%s". Available: %s, Required: %s.',
              v_product.name, v_product.stock_quantity, v_item.total_qty
            ));
        END IF;
      END LOOP;

      -- All checks passed — deduct.
      FOR v_item IN
        SELECT   oi.product_id, SUM(oi.quantity) AS total_qty
        FROM     public.order_items oi
        WHERE    oi.order_id = p_order_id AND oi.product_id IS NOT NULL
        GROUP BY oi.product_id
      LOOP
        UPDATE public.products
        SET    stock_quantity = stock_quantity - v_item.total_qty
        WHERE  id = v_item.product_id;
        -- trigger fires, auto-syncs stock_status
      END LOOP;

      v_stock_reserved_new := true;

    ELSIF v_new_status = 'confirmed' AND v_order.stock_reserved THEN
      -- New-system order: stock already deducted at checkout. No action needed.
      v_stock_reserved_new := true;

    ELSIF v_new_status = 'cancelled' AND v_order.stock_reserved THEN
      -- Restore stock. Skips NULL product_ids (deleted products).
      FOR v_item IN
        SELECT   oi.product_id, SUM(oi.quantity) AS total_qty
        FROM     public.order_items oi
        WHERE    oi.order_id = p_order_id AND oi.product_id IS NOT NULL
        GROUP BY oi.product_id
        ORDER BY oi.product_id
      LOOP
        UPDATE public.products
        SET    stock_quantity = stock_quantity + v_item.total_qty
        WHERE  id = v_item.product_id;
        -- trigger fires: stock_status auto-syncs for non-hidden products
      END LOOP;

      v_stock_reserved_new := false;

    ELSIF v_new_status = 'cancelled' AND NOT v_order.stock_reserved THEN
      -- Pending order that was never reserved. No stock action.
      v_stock_reserved_new := false;

    ELSIF v_new_status = 'completed' THEN
      -- Units permanently consumed at checkout. Clear reservation flag only.
      v_stock_reserved_new := false;

    ELSE
      -- Other transitions (ready_for_pickup, out_for_delivery): no stock action.
      v_stock_reserved_new := v_order.stock_reserved;
    END IF;

  ELSE
    -- No status change.
    v_stock_reserved_new := v_order.stock_reserved;
  END IF;
  -- ── End status transition block ──────────────────────────────────────

  -- ── Step 6: Single atomic UPDATE ────────────────────────────────────
  UPDATE public.orders SET
    -- Consultation review (only transition false → true)
    consultation_reviewed = CASE
      WHEN (p_updates->>'consultation_reviewed')::boolean = true
           AND NOT COALESCE(v_order.consultation_reviewed, false)
      THEN true
      ELSE COALESCE(v_order.consultation_reviewed, false)
    END,
    consultation_reviewed_at = CASE
      WHEN (p_updates->>'consultation_reviewed')::boolean = true
           AND NOT COALESCE(v_order.consultation_reviewed, false)
      THEN now()
      ELSE v_order.consultation_reviewed_at
    END,
    consultation_review_note = CASE
      WHEN (p_updates ? 'consultation_review_note')
      THEN NULLIF(trim(COALESCE(p_updates->>'consultation_review_note', '')), '')
      ELSE v_order.consultation_review_note
    END,

    -- Delivery fee + recalculated total
    delivery_fee = CASE
      WHEN (p_updates ? 'delivery_fee') AND (p_updates->>'delivery_fee') IS NOT NULL
      THEN (p_updates->>'delivery_fee')::numeric(10,2)
      ELSE v_order.delivery_fee
    END,
    total = CASE
      WHEN (p_updates ? 'delivery_fee') AND (p_updates->>'delivery_fee') IS NOT NULL
      THEN v_order.subtotal + (p_updates->>'delivery_fee')::numeric(10,2)
      ELSE v_order.total
    END,

    -- Payment status
    payment_status = CASE
      WHEN v_new_pay_status IS NOT NULL
           AND v_new_pay_status != v_order.payment_status::text
      THEN v_new_pay_status::public.shop_payment_status
      ELSE v_order.payment_status
    END,

    -- paid_at: auto-set when marking paid; explicit override respected
    paid_at = CASE
      -- Explicit paid_at value provided
      WHEN (p_updates ? 'paid_at') AND (p_updates->>'paid_at') IS NOT NULL
      THEN (p_updates->>'paid_at')::timestamptz
      -- Explicit null clear
      WHEN (p_updates ? 'paid_at') AND (p_updates->>'paid_at') IS NULL
      THEN NULL
      -- Auto-set when payment transitions to paid and no existing paid_at
      WHEN v_new_pay_status = 'paid'
           AND v_order.payment_status::text != 'paid'
           AND v_order.paid_at IS NULL
      THEN now()
      ELSE v_order.paid_at
    END,

    -- Optional payment reference fields
    payment_reference = CASE
      WHEN (p_updates ? 'payment_reference')
      THEN NULLIF(trim(COALESCE(p_updates->>'payment_reference', '')), '')
      ELSE v_order.payment_reference
    END,
    paid_amount = CASE
      WHEN (p_updates ? 'paid_amount') AND (p_updates->>'paid_amount') IS NOT NULL
           AND (p_updates->>'paid_amount') != ''
      THEN (p_updates->>'paid_amount')::numeric
      WHEN (p_updates ? 'paid_amount')
      THEN NULL
      ELSE v_order.paid_amount
    END,
    payment_note = CASE
      WHEN (p_updates ? 'payment_note')
      THEN NULLIF(trim(COALESCE(p_updates->>'payment_note', '')), '')
      ELSE v_order.payment_note
    END,

    -- Order status
    order_status = CASE
      WHEN v_new_status IS NOT NULL AND v_new_status != v_order.order_status::text
      THEN v_new_status::public.shop_order_status
      ELSE v_order.order_status
    END,

    -- Stock reservation flag (computed in transition block above)
    stock_reserved = v_stock_reserved_new,

    -- Cancel reason appended to notes
    notes = CASE
      WHEN v_new_status = 'cancelled'
           AND v_cancel_reason IS NOT NULL
           AND trim(v_cancel_reason) != ''
      THEN CASE
        WHEN v_order.notes IS NOT NULL AND trim(v_order.notes) != ''
        THEN v_order.notes || E'\n[Cancelled] ' || trim(v_cancel_reason)
        ELSE '[Cancelled] ' || trim(v_cancel_reason)
      END
      ELSE v_order.notes
    END,

    updated_at = now()

  WHERE id = p_order_id;

  RETURN jsonb_build_object('success', true, 'message', 'Order updated.');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_update_order(uuid, jsonb) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.admin_update_order(uuid, jsonb) TO service_role;

-- ============================================================
-- Summary of objects created by this migration:
--
--   orders.stock_reserved    boolean NOT NULL DEFAULT false
--   orders.idempotency_key   text (nullable, unique index)
--   orders.idempotency_hash  text (nullable)
--   products chk_stock_quantity_non_negative CHECK (stock_quantity >= 0) NOT VALID
--   FUNCTION public.sync_stock_status()
--   TRIGGER  trg_sync_stock_status (BEFORE INSERT OR UPDATE OF stock_quantity, stock_status)
--   FUNCTION public.checkout_and_reserve(...)    SECURITY DEFINER TO service_role
--   FUNCTION public.admin_update_order(uuid, jsonb) SECURITY DEFINER TO service_role
-- ============================================================

COMMIT;
