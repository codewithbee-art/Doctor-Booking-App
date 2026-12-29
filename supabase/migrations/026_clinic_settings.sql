-- ================================================================
-- Migration 026: Clinic & Shop Settings (single-row config table)
-- ================================================================
-- Mirrors the security pattern of 014_payment_methods.sql:
--   • RLS enabled, service_role only
--   • Explicit GRANTs to service_role
--   • updated_at trigger
-- ================================================================

BEGIN;

-- ================================================================
-- clinic_settings table
-- ================================================================
CREATE TABLE IF NOT EXISTS public.clinic_settings (
  id                        integer   PRIMARY KEY DEFAULT 1 CHECK (id = 1),

  /* ── Clinic Info ─────────────────────────────────────────── */
  clinic_name               text      NOT NULL DEFAULT 'Dr. Bishnu Acharya Medical Practice',
  doctor_name               text      NOT NULL DEFAULT 'Dr. Bishnu Acharya',
  specialty                 text      NOT NULL DEFAULT 'Ayurvedic General Physician & Family Care',
  address                   text      NOT NULL DEFAULT 'New Baneshwor, Kathmandu',
  phone                     text      NOT NULL DEFAULT '+977-9868617515',
  whatsapp_number           text      NOT NULL DEFAULT '9779868617515',
  email                     text      NOT NULL DEFAULT 'dr.bishnuacharya.np@gmail.com',
  hours_days                text      NOT NULL DEFAULT 'Sunday – Saturday',
  hours_time                text      NOT NULL DEFAULT '9:00 AM – 5:00 PM',
  emergency_note            text      NOT NULL DEFAULT '24/7 Emergency Available',
  facebook_url              text               DEFAULT '',
  instagram_url             text               DEFAULT '',
  linkedin_url              text               DEFAULT '',
  youtube_url               text               DEFAULT '',
  tiktok_url                text               DEFAULT '',

  /* ── Shop Settings ───────────────────────────────────────── */
  shop_name                 text      NOT NULL DEFAULT 'Laxmi Narayan Ayurveda Pharma',
  shop_notice_enabled       boolean   NOT NULL DEFAULT false,
  shop_notice_message       text               DEFAULT '',
  shop_orders_paused        boolean   NOT NULL DEFAULT false,
  shop_closed_message       text      NOT NULL DEFAULT 'Our online shop is temporarily closed for orders. Please check back soon or contact the clinic.',
  default_delivery_fee      numeric(10,2)      DEFAULT NULL,
  delivery_fee_note         text      NOT NULL DEFAULT 'Admin will verify your order and notify you of the delivery fee.',
  min_delivery_order_amount numeric(10,2) NOT NULL DEFAULT 0,
  low_stock_threshold       integer   NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),

  created_at                timestamptz DEFAULT now(),
  updated_at                timestamptz DEFAULT now()
);

-- ── updated_at trigger ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.update_clinic_settings_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_clinic_settings_updated_at ON public.clinic_settings;

CREATE TRIGGER set_clinic_settings_updated_at
  BEFORE UPDATE ON public.clinic_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.update_clinic_settings_updated_at();

-- ── RLS: service_role only ────────────────────────────────────────
ALTER TABLE public.clinic_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_manage_clinic_settings" ON public.clinic_settings;

CREATE POLICY "service_role_manage_clinic_settings"
  ON public.clinic_settings
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.clinic_settings TO service_role;

REVOKE SELECT, INSERT, UPDATE, DELETE ON public.clinic_settings FROM anon;
REVOKE SELECT, INSERT, UPDATE, DELETE ON public.clinic_settings FROM authenticated;

-- ── Seed the single config row ────────────────────────────────────
INSERT INTO public.clinic_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- ================================================================
-- Update sync_stock_status() to read low_stock_threshold dynamically
-- ================================================================
CREATE OR REPLACE FUNCTION public.sync_stock_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_threshold integer := 5;
BEGIN
  -- Preserve hidden status unconditionally.
  IF NEW.stock_status = 'hidden' THEN
    RETURN NEW;
  END IF;

  -- Read dynamic threshold from settings (falls back to 5 if no row or NULL).
  SELECT COALESCE(low_stock_threshold, 5)
  INTO   v_threshold
  FROM   public.clinic_settings
  WHERE  id = 1
  LIMIT  1;

  IF NOT FOUND THEN
    v_threshold := 5;
  END IF;

  -- Auto-derive status from quantity.
  NEW.stock_status := CASE
    WHEN NEW.stock_quantity <= 0            THEN 'out_of_stock'::public.stock_status
    WHEN NEW.stock_quantity <= v_threshold  THEN 'low_stock'::public.stock_status
    ELSE                                         'in_stock'::public.stock_status
  END;

  RETURN NEW;
END;
$$;

-- ================================================================
-- Update checkout_and_reserve() to honour shop settings:
--   • shop_orders_paused  → reject early with shop_closed_message
--   • default_delivery_fee → set v_delivery_fee (NULL→0)
--   • min_delivery_order_amount → enforce for delivery if > 0
-- ================================================================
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
SET search_path = public, extensions
AS $$
DECLARE
  v_existing          record;
  v_agg               record;
  v_item_row          record;
  v_product           record;
  v_settings          record;
  v_has_settings      boolean        := false;
  v_order_id          uuid;
  v_order_number      text;
  v_receipt_token     text;
  v_order_status      text;
  v_has_consultation  boolean        := false;
  v_subtotal          numeric(10,2)  := 0;
  v_delivery_fee      numeric(10,2)  := 0;
  v_total             numeric(10,2);
  v_unit_price        numeric(10,2);
  v_line_sub          numeric(10,2);
  v_attempts          int            := 0;
  v_payment_snap      jsonb;
  v_payment_pref      text;
  v_valid_item_count  int;
BEGIN
  -- ── Phase 0: Advisory lock (transaction-level; released on commit) ──
  PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key));

  -- ── Load clinic settings (best-effort; fallback to defaults if absent) ──
  SELECT * INTO v_settings FROM public.clinic_settings WHERE id = 1;
  v_has_settings := FOUND;

  -- ── Shop pause gate ──────────────────────────────────────────────────
  IF v_has_settings AND v_settings.shop_orders_paused THEN
    RETURN jsonb_build_object(
      'success', false,
      'error',   COALESCE(
        NULLIF(trim(v_settings.shop_closed_message), ''),
        'Our online shop is temporarily closed for orders. Please check back soon or contact the clinic.'
      )
    );
  END IF;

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

  -- ── Phase 2b: Strict item validation ────────────────────────────────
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
  FOR v_agg IN
    SELECT
      (elem->>'product_id')::uuid      AS product_id,
      SUM((elem->>'quantity')::int)    AS total_qty
    FROM   jsonb_array_elements(p_items) AS elem
    WHERE  (elem->>'product_id') IS NOT NULL
      AND  (elem->>'quantity')::int > 0
    GROUP  BY (elem->>'product_id')::uuid
    ORDER  BY (elem->>'product_id')::uuid
  LOOP
    SELECT id, name, price, sale_price,
           stock_quantity, stock_status,
           is_active, requires_consultation,
           allow_delivery, allow_pickup
    INTO   v_product
    FROM   public.products
    WHERE  id = v_agg.product_id
    FOR UPDATE;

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
          v_product.name, v_product.stock_quantity, v_agg.total_qty
        ));
    END IF;

    IF p_fulfillment_method = 'delivery' AND NOT v_product.allow_delivery THEN
      RETURN jsonb_build_object('success', false,
        'error', format('"%s" is not available for delivery. Please choose pickup.', v_product.name));
    END IF;
    IF p_fulfillment_method = 'pickup' AND NOT v_product.allow_pickup THEN
      RETURN jsonb_build_object('success', false,
        'error', format('"%s" is not available for pickup. Please choose delivery.', v_product.name));
    END IF;

    -- ── Phase 5: Accumulate totals ─────────────────────────────────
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

  -- ── Phase 5b: Apply delivery fee and minimum order from settings ─────
  IF p_fulfillment_method = 'delivery' THEN
    IF v_has_settings THEN
      -- Minimum delivery order check (only when > 0)
      IF v_settings.min_delivery_order_amount > 0
         AND v_subtotal < v_settings.min_delivery_order_amount THEN
        RETURN jsonb_build_object(
          'success', false,
          'error',   format(
            'Minimum order amount for home delivery is NPR %s. Your current subtotal is NPR %s. Please add more items.',
            v_settings.min_delivery_order_amount::integer,
            v_subtotal::integer
          )
        );
      END IF;
      -- Default delivery fee (NULL in settings → 0 on the order; admin updates later)
      v_delivery_fee := COALESCE(v_settings.default_delivery_fee, 0);
    END IF;
    -- Without settings row: v_delivery_fee stays 0 (admin confirms later)
  END IF;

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

  -- ── Phase 7: Generate receipt token ─────────────────────────────────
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
    v_order_number,
    v_receipt_token,
    p_idempotency_key,
    p_idempotency_hash,
    false
  )
  RETURNING id INTO v_order_id;

  -- ── Phase 10: INSERT order_items ─────────────────────────────────────
  FOR v_item_row IN
    SELECT
      (elem->>'product_id')::uuid  AS product_id,
      (elem->>'quantity')::int     AS quantity
    FROM   jsonb_array_elements(p_items) AS elem
    WHERE  (elem->>'product_id') IS NOT NULL
      AND  (elem->>'quantity')::int > 0
  LOOP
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

COMMIT;
