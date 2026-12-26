-- ============================================================
-- Migration 017: Link staff profiles to visiting specialist visits
-- Phase 14C: Specialist-Specific Staff Access
--
-- Adds a nullable FK from visiting_specialists to staff_profiles.
-- A staff account may be linked to multiple specialist visit rows.
-- No UNIQUE constraint is added because visiting_specialists is
-- per-visit, not per-specialist identity.
-- ============================================================

ALTER TABLE public.visiting_specialists
  ADD COLUMN IF NOT EXISTS staff_profile_id UUID
  REFERENCES public.staff_profiles(id)
  ON DELETE SET NULL;

-- Partial index for fast reverse lookups of linked visits.
CREATE INDEX IF NOT EXISTS idx_visiting_specialists_staff_profile_id
  ON public.visiting_specialists(staff_profile_id)
  WHERE staff_profile_id IS NOT NULL;

COMMENT ON COLUMN public.visiting_specialists.staff_profile_id IS
  'Optional staff profile linked to this specialist visit. A staff account may be linked to multiple visits.';
