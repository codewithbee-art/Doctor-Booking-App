import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/adminAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const PERMISSION = "settings_email" as const;

const EMAIL_FIELDS = [
  "email_sender_name",
  "email_reply_to",
  "notify_patient_booking",
  "notify_patient_specialist",
  "notify_patient_order",
] as const;

const SELECT_STRING = EMAIL_FIELDS.join(", ");

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: PERMISSION });
  if (auth instanceof NextResponse) return auth;

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .select(SELECT_STRING)
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    console.error("[settings/email GET]", error);
    return NextResponse.json({ error: "Failed to fetch email settings." }, { status: 500 });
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

  const TEXT_FIELDS   = ["email_sender_name", "email_reply_to"];
  const BOOL_FIELDS   = ["notify_patient_booking", "notify_patient_specialist", "notify_patient_order"];

  const updates: Record<string, unknown> = {};

  for (const key of TEXT_FIELDS) {
    if (key in body) {
      const val = body[key];
      if (typeof val !== "string") {
        return NextResponse.json({ error: `Field "${key}" must be a string.` }, { status: 400 });
      }
      updates[key] = val.trim();
    }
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

  // email_sender_name must not be empty when provided
  if ("email_sender_name" in updates && (updates["email_sender_name"] as string).length === 0) {
    return NextResponse.json({ error: "Sender name cannot be empty." }, { status: 400 });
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
    console.error("[settings/email PATCH]", error);
    return NextResponse.json({ error: "Failed to update email settings." }, { status: 500 });
  }

  return NextResponse.json({ success: true, settings: data });
}
