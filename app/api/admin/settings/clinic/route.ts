import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyAdmin } from "@/lib/adminAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const PERMISSION = "settings_clinic_info" as const;

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: PERMISSION });
  if (auth instanceof NextResponse) return auth;

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .select(
      "clinic_name, doctor_name, specialty, address, phone, whatsapp_number, email, " +
      "hours_days, hours_time, emergency_note, " +
      "facebook_url, instagram_url, linkedin_url, youtube_url, tiktok_url, " +
      "hero_image_url, about_image_url"
    )
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    console.error("[settings/clinic GET]", error);
    return NextResponse.json({ error: "Failed to fetch clinic settings." }, { status: 500 });
  }

  return NextResponse.json({ settings: data ?? {} });
}

export async function PATCH(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: PERMISSION });
  if (auth instanceof NextResponse) return auth;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const allowed = [
    "clinic_name", "doctor_name", "specialty", "address",
    "phone", "whatsapp_number", "email",
    "hours_days", "hours_time", "emergency_note",
    "facebook_url", "instagram_url", "linkedin_url", "youtube_url", "tiktok_url",
    "hero_image_url", "about_image_url",
  ];

  const updates: Record<string, string> = {};
  for (const key of allowed) {
    if (key in body) {
      const val = body[key];
      if (typeof val !== "string") {
        return NextResponse.json({ error: `Field "${key}" must be a string.` }, { status: 400 });
      }
      updates[key] = val.trim();
    }
  }

  // Required non-empty fields
  const required = ["clinic_name", "doctor_name", "address", "phone", "email", "hours_days", "hours_time"];
  for (const key of required) {
    if (key in updates && updates[key].length === 0) {
      return NextResponse.json({ error: `Field "${key}" cannot be empty.` }, { status: 400 });
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .update(updates)
    .eq("id", 1)
    .select(
      "clinic_name, doctor_name, specialty, address, phone, whatsapp_number, email, " +
      "hours_days, hours_time, emergency_note, " +
      "facebook_url, instagram_url, linkedin_url, youtube_url, tiktok_url, " +
      "hero_image_url, about_image_url"
    )
    .maybeSingle();

  if (error) {
    console.error("[settings/clinic PATCH]", error);
    return NextResponse.json({ error: "Failed to update clinic settings." }, { status: 500 });
  }

  revalidatePath("/", "layout");
  return NextResponse.json({ success: true, settings: data });
}
