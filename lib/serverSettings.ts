/* ------------------------------------------------------------------ */
/*  Server-only settings helper (uses supabaseAdmin — never import    */
/*  this in a "use client" component).                                 */
/* ------------------------------------------------------------------ */

import "server-only";
import { supabaseAdmin } from "./supabaseAdmin";
import { DEFAULT_SETTINGS, PublicSettings } from "./publicSettings";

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
