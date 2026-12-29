import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { DEFAULT_SETTINGS } from "@/lib/publicSettings";

/** Returns safe public clinic & shop settings needed by storefront consumers. */
export async function GET() {
  try {
    const { data, error } = await supabaseAdmin
      .from("clinic_settings")
      .select("*")
      .eq("id", 1)
      .single();

    if (error || !data) {
      return NextResponse.json(
        { settings: DEFAULT_SETTINGS },
        {
          headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=300" },
        }
      );
    }

    // Return only public-safe fields (omit nothing here — all fields are safe
    // to expose since they're the same values shown on the public site).
    const settings = {
      clinic_name:               data.clinic_name               ?? DEFAULT_SETTINGS.clinic_name,
      doctor_name:               data.doctor_name               ?? DEFAULT_SETTINGS.doctor_name,
      specialty:                 data.specialty                 ?? DEFAULT_SETTINGS.specialty,
      address:                   data.address                   ?? DEFAULT_SETTINGS.address,
      phone:                     data.phone                     ?? DEFAULT_SETTINGS.phone,
      whatsapp_number:           data.whatsapp_number           ?? DEFAULT_SETTINGS.whatsapp_number,
      email:                     data.email                     ?? DEFAULT_SETTINGS.email,
      hours_days:                data.hours_days                ?? DEFAULT_SETTINGS.hours_days,
      hours_time:                data.hours_time                ?? DEFAULT_SETTINGS.hours_time,
      emergency_note:            data.emergency_note            ?? DEFAULT_SETTINGS.emergency_note,
      facebook_url:              data.facebook_url              ?? "",
      instagram_url:             data.instagram_url             ?? "",
      linkedin_url:              data.linkedin_url              ?? "",
      youtube_url:               data.youtube_url               ?? "",
      tiktok_url:                data.tiktok_url                ?? "",
      shop_name:                 data.shop_name                 ?? DEFAULT_SETTINGS.shop_name,
      shop_notice_enabled:       data.shop_notice_enabled       ?? false,
      shop_notice_message:       data.shop_notice_message       ?? "",
      shop_orders_paused:        data.shop_orders_paused        ?? false,
      shop_closed_message:       data.shop_closed_message       ?? DEFAULT_SETTINGS.shop_closed_message,
      default_delivery_fee:      data.default_delivery_fee != null
                                   ? Number(data.default_delivery_fee)
                                   : null,
      delivery_fee_note:         data.delivery_fee_note         ?? DEFAULT_SETTINGS.delivery_fee_note,
      min_delivery_order_amount: data.min_delivery_order_amount != null
                                   ? Number(data.min_delivery_order_amount)
                                   : 0,
      low_stock_threshold:       data.low_stock_threshold       ?? 5,
    };

    return NextResponse.json(
      { settings },
      {
        headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=300" },
      }
    );
  } catch {
    return NextResponse.json(
      { settings: DEFAULT_SETTINGS },
      {
        headers: { "Cache-Control": "public, max-age=30" },
      }
    );
  }
}
