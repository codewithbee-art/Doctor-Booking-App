-- ============================================================
-- Migration 018: Add visit_time to patient_visits
-- Phase 14C: Specialist-Specific Staff Access
--
-- Stores the actual clinical consultation time, separate from
-- the booking arrival / appointment time.
-- Nullable so existing historical records are unaffected.
-- No database default; no backfill from booking time.
-- ============================================================

ALTER TABLE public.patient_visits
  ADD COLUMN IF NOT EXISTS visit_time TIME WITHOUT TIME ZONE;

COMMENT ON COLUMN public.patient_visits.visit_time IS
  'Actual clinical consultation time, separate from the booking arrival or appointment time.';
