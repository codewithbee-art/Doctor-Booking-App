-- ============================================================
-- Migration 027: Email & Admin Notification Settings
-- Adds 11 columns to public.site_settings
-- Safe to run on an already-created table (ADD COLUMN IF NOT EXISTS)
-- ============================================================

-- ── Email Settings ───────────────────────────────────────────────────
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS email_sender_name        text        NOT NULL DEFAULT 'Dr. Bishnu Acharya Clinic';

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS email_reply_to           text                 DEFAULT 'dr.bishnuacharya.np@gmail.com';

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_patient_booking   boolean     NOT NULL DEFAULT true;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_patient_specialist boolean    NOT NULL DEFAULT true;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_patient_order     boolean     NOT NULL DEFAULT true;

-- ── Admin Notifications ──────────────────────────────────────────────
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS admin_alert_emails       text                 DEFAULT 'dr.bishnuacharya.np@gmail.com';

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_admin_booking     boolean     NOT NULL DEFAULT true;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_admin_late_phone  boolean     NOT NULL DEFAULT true;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_admin_specialist  boolean     NOT NULL DEFAULT true;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_admin_order       boolean     NOT NULL DEFAULT true;

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS notify_admin_low_stock   boolean     NOT NULL DEFAULT true;
