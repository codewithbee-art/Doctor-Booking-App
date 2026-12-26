-- ============================================================
-- Migration 021: Add opaque high-entropy receipt token
--
-- Purpose: Replace database UUID as the public receipt
-- credential with an independent, cryptographically secure
-- token stored separately on both bookings and orders.
--
-- Strategy:
--   1. Add nullable column first (safe for live tables).
--   2. Backfill all existing rows immediately using
--      encode(gen_random_bytes(20), 'hex') — 160-bit entropy,
--      same format as the application-side generator.
--   3. Tighten to NOT NULL.
--   4. Add UNIQUE index.
--
-- Does not change RLS, existing grants, or application code.
-- ============================================================

BEGIN;

-- ----------------------------------------------------------------
-- bookings
-- ----------------------------------------------------------------

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS receipt_token text;

UPDATE public.bookings
  SET receipt_token = encode(gen_random_bytes(20), 'hex')
  WHERE receipt_token IS NULL;

ALTER TABLE public.bookings
  ALTER COLUMN receipt_token SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_receipt_token
  ON public.bookings(receipt_token);

-- ----------------------------------------------------------------
-- orders
-- ----------------------------------------------------------------

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS receipt_token text;

UPDATE public.orders
  SET receipt_token = encode(gen_random_bytes(20), 'hex')
  WHERE receipt_token IS NULL;

ALTER TABLE public.orders
  ALTER COLUMN receipt_token SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_receipt_token
  ON public.orders(receipt_token);

COMMIT;
