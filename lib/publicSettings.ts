/* ------------------------------------------------------------------ */
/*  Public Settings — shared type + defaults                           */
/*  Used by both client hooks and server utilities.                    */
/*  Do NOT import server-only modules here.                            */
/* ------------------------------------------------------------------ */

import { CLINIC_INFO } from "./clinicInfo";

export interface PublicSettings {
  /* Clinic Info */
  clinic_name: string;
  doctor_name: string;
  specialty: string;
  address: string;
  phone: string;
  whatsapp_number: string;
  email: string;
  hours_days: string;
  hours_time: string;
  emergency_note: string;
  facebook_url: string;
  instagram_url: string;
  linkedin_url: string;
  youtube_url: string;
  tiktok_url: string;
  /* Shop Settings */
  shop_name: string;
  shop_notice_enabled: boolean;
  shop_notice_message: string;
  shop_orders_paused: boolean;
  shop_closed_message: string;
  default_delivery_fee: number | null;
  delivery_fee_note: string;
  min_delivery_order_amount: number;
  low_stock_threshold: number;
  /* Homepage Photos */
  hero_image_url: string;
  about_image_url: string;
}

export const DEFAULT_SETTINGS: PublicSettings = {
  clinic_name: CLINIC_INFO.name,
  doctor_name: CLINIC_INFO.doctor,
  specialty: CLINIC_INFO.specialty,
  address: CLINIC_INFO.address,
  phone: CLINIC_INFO.phone,
  whatsapp_number: CLINIC_INFO.whatsappNumber,
  email: CLINIC_INFO.email,
  hours_days: CLINIC_INFO.hoursDays,
  hours_time: CLINIC_INFO.hoursTime,
  emergency_note: "24/7 Emergency Available",
  facebook_url: "",
  instagram_url: "",
  linkedin_url: "",
  youtube_url: "",
  tiktok_url: "",
  shop_name: "Laxmi Narayan Ayurveda Pharma",
  shop_notice_enabled: false,
  shop_notice_message: "",
  shop_orders_paused: false,
  shop_closed_message:
    "Our online shop is temporarily closed for orders. Please check back soon or contact the clinic.",
  default_delivery_fee: null,
  delivery_fee_note:
    "Admin will verify your order and notify you of the delivery fee.",
  min_delivery_order_amount: 0,
  low_stock_threshold: 5,
  hero_image_url: "",
  about_image_url: "",
};

/** Derive runtime-computed hrefs from raw settings fields. */
export function deriveHrefs(s: PublicSettings) {
  const cleanPhone = s.phone.replace(/[\s\-]/g, ""); // e.g. "+9779868617515"
  return {
    phoneHref: `tel:${cleanPhone}`,
    emailHref: `mailto:${s.email}`,
    whatsappHref:
      `https://wa.me/${s.whatsapp_number}?text=` +
      encodeURIComponent(
        "Hello, I need help with a clinic enquiry from the website."
      ),
  };
}
