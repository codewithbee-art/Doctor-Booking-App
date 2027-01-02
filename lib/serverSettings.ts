/* ------------------------------------------------------------------ */
/*  Server-only settings helper (uses supabaseAdmin — never import    */
/*  this in a "use client" component).                                 */
/* ------------------------------------------------------------------ */

import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
import { DEFAULT_SETTINGS, PublicSettings } from "./publicSettings";

/* ------------------------------------------------------------------ */
/*  Email & Admin Notification Settings (server-only — never public)  */
/* ------------------------------------------------------------------ */

export interface EmailNotificationSettings {
  email_sender_name: string;
  email_reply_to: string;
  notify_patient_booking: boolean;
  notify_patient_specialist: boolean;
  notify_patient_order: boolean;
  /** Comma-separated list of admin email addresses. */
  admin_alert_emails: string;
  notify_admin_booking: boolean;
  notify_admin_late_phone: boolean;
  notify_admin_specialist: boolean;
  notify_admin_order: boolean;
  notify_admin_low_stock: boolean;
}

export const DEFAULT_EMAIL_NOTIFICATION_SETTINGS: EmailNotificationSettings = {
  email_sender_name: "Dr. Bishnu Acharya Clinic",
  email_reply_to: "dr.bishnuacharya.np@gmail.com",
  notify_patient_booking: true,
  notify_patient_specialist: true,
  notify_patient_order: true,
  admin_alert_emails: process.env.ADMIN_NOTIFICATION_EMAIL ?? "",
  notify_admin_booking: true,
  notify_admin_late_phone: true,
  notify_admin_specialist: true,
  notify_admin_order: true,
  notify_admin_low_stock: true,
};

/** Fetch clinic settings from the database, falling back to defaults. */
export async function getServerSettings(): Promise<PublicSettings> {
  try {
    const { data, error } = await supabaseAdmin
      .from("site_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (error || !data) return DEFAULT_SETTINGS;

    // Merge DB row over defaults so any missing column still has a value.
    return {
      ...DEFAULT_SETTINGS,
      clinic_name: data.clinic_name ?? DEFAULT_SETTINGS.clinic_name,
      doctor_name: data.doctor_name ?? DEFAULT_SETTINGS.doctor_name,
      specialty: data.specialty ?? DEFAULT_SETTINGS.specialty,
      address: data.address ?? DEFAULT_SETTINGS.address,
      phone: data.phone ?? DEFAULT_SETTINGS.phone,
      whatsapp_number: data.whatsapp_number ?? DEFAULT_SETTINGS.whatsapp_number,
      email: data.email ?? DEFAULT_SETTINGS.email,
      hours_days: data.hours_days ?? DEFAULT_SETTINGS.hours_days,
      hours_time: data.hours_time ?? DEFAULT_SETTINGS.hours_time,
      emergency_note: data.emergency_note ?? DEFAULT_SETTINGS.emergency_note,
      facebook_url: data.facebook_url ?? "",
      instagram_url: data.instagram_url ?? "",
      linkedin_url: data.linkedin_url ?? "",
      youtube_url: data.youtube_url ?? "",
      tiktok_url: data.tiktok_url ?? "",
      shop_name: data.shop_name ?? DEFAULT_SETTINGS.shop_name,
      shop_notice_enabled: data.shop_notice_enabled ?? false,
      shop_notice_message: data.shop_notice_message ?? "",
      shop_orders_paused: data.shop_orders_paused ?? false,
      shop_closed_message:
        data.shop_closed_message ?? DEFAULT_SETTINGS.shop_closed_message,
      default_delivery_fee:
        data.default_delivery_fee != null
          ? Number(data.default_delivery_fee)
          : null,
      delivery_fee_note:
        data.delivery_fee_note ?? DEFAULT_SETTINGS.delivery_fee_note,
      min_delivery_order_amount: data.min_delivery_order_amount != null
        ? Number(data.min_delivery_order_amount)
        : 0,
      low_stock_threshold: data.low_stock_threshold ?? 5,
      hero_image_url: data.hero_image_url ?? "",
      about_image_url: data.about_image_url ?? "",
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Fetch email & notification settings from DB (server-only). Never exposed publicly. */
export async function getEmailNotificationSettings(): Promise<EmailNotificationSettings> {
  try {
    const { data, error } = await supabaseAdmin
      .from("site_settings")
      .select("email_sender_name, email_reply_to, notify_patient_booking, notify_patient_specialist, notify_patient_order, admin_alert_emails, notify_admin_booking, notify_admin_late_phone, notify_admin_specialist, notify_admin_order, notify_admin_low_stock")
      .eq("id", 1)
      .maybeSingle();

    if (error) console.error("[email-settings GET]", error);
    if (error || !data) return DEFAULT_EMAIL_NOTIFICATION_SETTINGS;

    return {
      email_sender_name:         data.email_sender_name         ?? DEFAULT_EMAIL_NOTIFICATION_SETTINGS.email_sender_name,
      email_reply_to:            data.email_reply_to            ?? DEFAULT_EMAIL_NOTIFICATION_SETTINGS.email_reply_to,
      notify_patient_booking:    data.notify_patient_booking    ?? true,
      notify_patient_specialist: data.notify_patient_specialist ?? true,
      notify_patient_order:      data.notify_patient_order      ?? true,
      admin_alert_emails:        data.admin_alert_emails        ?? DEFAULT_EMAIL_NOTIFICATION_SETTINGS.admin_alert_emails,
      notify_admin_booking:      data.notify_admin_booking      ?? true,
      notify_admin_late_phone:   data.notify_admin_late_phone   ?? true,
      notify_admin_specialist:   data.notify_admin_specialist   ?? true,
      notify_admin_order:        data.notify_admin_order        ?? true,
      notify_admin_low_stock:    data.notify_admin_low_stock    ?? true,
    };
  } catch {
    return DEFAULT_EMAIL_NOTIFICATION_SETTINGS;
  }
}
