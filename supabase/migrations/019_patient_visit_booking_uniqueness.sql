-- Enforce one patient visit per booking.
-- Walk-in visits remain allowed because NULL booking_id values are excluded.

CREATE UNIQUE INDEX IF NOT EXISTS
  idx_patient_visits_unique_booking_id
ON public.patient_visits (booking_id)
WHERE booking_id IS NOT NULL;

COMMENT ON INDEX public.idx_patient_visits_unique_booking_id IS
  'Ensures that a booking can be linked to at most one patient visit while allowing walk-in visits with no booking.';
