import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/adminAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const PERMISSION = "settings_notifications" as const;

const NOTIF_FIELDS = [
  "admin_alert_emails",
  "notify_admin_booking",
  "notify_admin_late_phone",
  "notify_admin_specialist",
  "notify_admin_order",
  "notify_admin_low_stock",
] as const;

const SELECT_STRING = NOTIF_FIELDS.join(", ");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: PERMISSION });
  if (auth instanceof NextResponse) return auth;

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .select(SELECT_STRING)
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    console.error("[settings/notifications GET]", error);
    return NextResponse.json({ error: "Failed to fetch notification settings." }, { status: 500 });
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

  const BOOL_FIELDS = [
    "notify_admin_booking",
    "notify_admin_late_phone",
    "notify_admin_specialist",
    "notify_admin_order",
    "notify_admin_low_stock",
  ];

  const updates: Record<string, unknown> = {};

  // Validate and add admin_alert_emails (comma-separated list)
  if ("admin_alert_emails" in body) {
    const val = body["admin_alert_emails"];
    if (typeof val !== "string") {
      return NextResponse.json({ error: "admin_alert_emails must be a string." }, { status: 400 });
    }
    const emails = val.split(",").map((e) => e.trim()).filter(Boolean);
    const invalid = emails.filter((e) => !EMAIL_REGEX.test(e));
    if (invalid.length > 0) {
      return NextResponse.json(
        { error: `Invalid email address(es): ${invalid.join(", ")}` },
        { status: 400 }
      );
    }
    updates["admin_alert_emails"] = emails.join(", ");
  }

  for (const key of BOOL_FIELDS) {
    if (key in body) {
      const val = body[key];
      if (typeof val !== "boolean") {
        return NextResponse.json({ error: `Field "${key}" must be a boolean.` }, { status: 400 });
      }
      updates[key] = val;
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .update(updates)
    .eq("id", 1)
    .select(SELECT_STRING)
    .maybeSingle();

  if (error) {
    console.error("[settings/notifications PATCH]", error);
    return NextResponse.json({ error: "Failed to update notification settings." }, { status: 500 });
  }

  return NextResponse.json({ success: true, settings: data });
}
