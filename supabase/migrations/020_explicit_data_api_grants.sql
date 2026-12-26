-- ============================================================
-- Migration 020: Explicit least-privilege Data API grants
--
-- The application does not access public tables directly from
-- browser-side supabase-js. All table access goes through
-- server-side supabaseAdmin using the service_role key.
--
-- This migration removes unnecessary Data API privileges from
-- anon/authenticated and restricts service_role to the CRUD
-- operations actually required by application code.
-- ============================================================

BEGIN;
-- ------------------------------------------------------------
-- 1. Remove direct application-table access from browser roles
-- ------------------------------------------------------------

REVOKE ALL PRIVILEGES ON TABLE public.available_slots FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.blog_posts FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.bookings FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.order_items FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.orders FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.patient_visits FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.patients FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.payment_methods FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.products FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.staff_profiles FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.visiting_specialists FROM anon, authenticated;


-- ------------------------------------------------------------
-- 2. Reset service_role table privileges
-- ------------------------------------------------------------

REVOKE ALL PRIVILEGES ON TABLE public.available_slots FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.blog_posts FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.bookings FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.order_items FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.orders FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.patient_visits FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.patients FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.payment_methods FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.products FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.staff_profiles FROM service_role;
REVOKE ALL PRIVILEGES ON TABLE public.visiting_specialists FROM service_role;


-- ------------------------------------------------------------
-- 3. Grant only the operations used by server-side application
-- ------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE
ON TABLE public.available_slots
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.blog_posts
TO service_role;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.bookings
TO service_role;

GRANT SELECT, INSERT
ON TABLE public.order_items
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.orders
TO service_role;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.patient_visits
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.patients
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.payment_methods
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.products
TO service_role;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.staff_profiles
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.visiting_specialists
TO service_role;


-- ------------------------------------------------------------
-- 4. Remove browser-facing RLS policies that are no longer used
-- ------------------------------------------------------------

DROP POLICY IF EXISTS "Public can read published blog posts"
ON public.blog_posts;

DROP POLICY IF EXISTS "anon_read_active_products"
ON public.products;

DROP POLICY IF EXISTS "authenticated_read_active_products"
ON public.products;


-- RLS remains enabled on all application tables.
-- service_role bypasses RLS but is only used by trusted server code.
COMMIT;