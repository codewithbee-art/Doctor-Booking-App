-- ============================================================
-- Inventory Diagnostic Queries
-- Run these BEFORE applying migration 025_inventory_reservation.sql
-- Review ALL results with the admin before proceeding.
-- ============================================================

-- ── A: Products with negative stock_quantity ─────────────────────────
-- Expected result: zero rows.
-- If rows exist: correct them manually before migration. Do NOT
-- automatically reset to 0 — investigate the cause first.
-- Migration step 3 uses NOT VALID so it will not block on negatives,
-- but the trigger backfill (step 5) intentionally skips negative rows.
SELECT
  id,
  name,
  slug,
  stock_quantity,
  stock_status,
  is_active
FROM public.products
WHERE stock_quantity < 0
ORDER BY stock_quantity ASC;

-- ── B: Products where stock_status contradicts stock_quantity ─────────
-- Expected result: zero rows (after migration backfill these will be fixed).
-- Review before migration to understand current inconsistencies.
SELECT
  id,
  name,
  stock_quantity,
  stock_status::text            AS current_status,
  CASE
    WHEN stock_quantity <= 0 THEN 'out_of_stock'
    WHEN stock_quantity <= 5 THEN 'low_stock'
    ELSE 'in_stock'
  END                           AS computed_status
FROM public.products
WHERE stock_status::text != 'hidden'
  AND stock_status::text != CASE
    WHEN stock_quantity <= 0 THEN 'out_of_stock'
    WHEN stock_quantity <= 5 THEN 'low_stock'
    ELSE 'in_stock'
  END
ORDER BY name;

-- ── C: Active orders to review before stock_reserved backfill ─────────
-- These are the orders that will receive stock_reserved = true in step 2.
-- Verify this list looks correct before migration.
SELECT
  o.id,
  o.order_number,
  o.order_status::text,
  o.created_at::date,
  jsonb_agg(
    jsonb_build_object(
      'product', oi.product_name_snapshot,
      'qty',     oi.quantity,
      'pid',     oi.product_id
    ) ORDER BY oi.created_at
  ) AS items
FROM public.orders o
JOIN public.order_items oi ON oi.order_id = o.id
WHERE o.order_status IN ('confirmed', 'ready_for_pickup', 'out_for_delivery')
GROUP BY o.id, o.order_number, o.order_status, o.created_at
ORDER BY o.order_status, o.created_at;

-- ── D: Stock consistency check for active confirmed orders ─────────────
-- For each product in a confirmed/dispatched order, computes how much
-- stock the old system SHOULD have deducted and compares to current qty.
-- implied_original_qty = current_qty + qty_in_active_orders.
-- If implied_original_qty looks implausible, the old reduceStock() may
-- have failed silently for some orders. Manual reconciliation required.
SELECT
  p.id,
  p.name,
  p.stock_quantity                                       AS current_qty,
  SUM(oi.quantity)                                       AS qty_in_active_confirmed_orders,
  p.stock_quantity + SUM(oi.quantity)::int               AS implied_original_qty,
  p.stock_status::text
FROM public.products p
JOIN public.order_items oi ON oi.product_id = p.id
JOIN public.orders o       ON o.id = oi.order_id
WHERE o.order_status IN ('confirmed', 'ready_for_pickup', 'out_for_delivery')
GROUP BY p.id, p.name, p.stock_quantity, p.stock_status
ORDER BY p.name;

-- ── E: Pending / needs_review orders (will keep stock_reserved = false) ─
-- These are legacy pending orders. When confirmed under the new system,
-- admin_update_order() will validate and deduct stock at that point.
-- Review to understand expected stock pressure on confirmation.
SELECT
  o.id,
  o.order_number,
  o.order_status::text,
  o.created_at::date,
  jsonb_agg(
    jsonb_build_object(
      'product', oi.product_name_snapshot,
      'qty',     oi.quantity
    ) ORDER BY oi.created_at
  ) AS items
FROM public.orders o
JOIN public.order_items oi ON oi.order_id = o.id
WHERE o.order_status IN ('pending', 'needs_review')
GROUP BY o.id, o.order_number, o.order_status, o.created_at
ORDER BY o.order_status, o.created_at;

-- ============================================================
-- ROLLBACK PLAN
-- ============================================================
-- Before any new-system orders exist (clean rollback):
--
--   DROP TRIGGER IF EXISTS trg_sync_stock_status ON public.products;
--   DROP FUNCTION IF EXISTS public.sync_stock_status();
--   DROP FUNCTION IF EXISTS public.checkout_and_reserve(text,text,text,text,text,text,text,text,text,text,jsonb);
--   DROP FUNCTION IF EXISTS public.admin_update_order(uuid, jsonb);
--   DROP INDEX IF EXISTS idx_orders_idempotency_key;
--   ALTER TABLE public.orders
--     DROP COLUMN IF EXISTS stock_reserved,
--     DROP COLUMN IF EXISTS idempotency_key,
--     DROP COLUMN IF EXISTS idempotency_hash;
--   ALTER TABLE public.products
--     DROP CONSTRAINT IF EXISTS chk_stock_quantity_non_negative;
--
-- After new-system orders exist (staged rollback):
--
--   Step 1: Identify new-system pending orders (placed after migration):
--
--     SELECT id, order_number, order_status, created_at
--     FROM public.orders
--     WHERE stock_reserved = true
--       AND order_status IN ('pending', 'needs_review')
--       AND created_at > '<migration_timestamp>';
--
--   Step 2: For each — restore stock and clear flag manually:
--
--     UPDATE public.products p
--     SET stock_quantity = stock_quantity + oi.quantity
--     FROM public.order_items oi
--     WHERE oi.order_id = '<order_id>'
--       AND oi.product_id = p.id;
--
--     UPDATE public.orders
--     SET stock_reserved = false
--     WHERE id = '<order_id>';
--
--   Step 3: Drop migration objects (above) and redeploy old code.
--
--   RISK: Confirmed orders processed under the new system have
--   stock_reserved = true. If old code runs restoreStock() on those
--   during cancellation it will over-restore. Document and monitor.
-- ============================================================

-- ── F: Validate constraint (run AFTER negatives are manually resolved) ─
-- ALTER TABLE public.products
--   VALIDATE CONSTRAINT chk_stock_quantity_non_negative;
