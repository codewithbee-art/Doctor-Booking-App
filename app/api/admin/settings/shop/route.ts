import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { verifyAdmin } from "@/lib/adminAuth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

const PERMISSION = "settings_shop" as const;

const SHOP_COLUMNS =
  "shop_name, shop_notice_enabled, shop_notice_message, " +
  "shop_orders_paused, shop_closed_message, " +
  "default_delivery_fee, delivery_fee_note, " +
  "min_delivery_order_amount, low_stock_threshold";

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: PERMISSION });
  if (auth instanceof NextResponse) return auth;

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .select(SHOP_COLUMNS)
    .eq("id", 1)
    .maybeSingle();

  if (error) {
    console.error("[settings/shop GET]", error);
    return NextResponse.json({ error: "Failed to fetch shop settings." }, { status: 500 });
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

  const updates: Record<string, unknown> = {};

  // String fields
  const stringFields = [
    "shop_name", "shop_notice_message", "shop_closed_message",
    "delivery_fee_note",
  ];
  for (const key of stringFields) {
    if (key in body) {
      if (typeof body[key] !== "string") {
        return NextResponse.json({ error: `Field "${key}" must be a string.` }, { status: 400 });
      }
      updates[key] = (body[key] as string).trim();
    }
  }

  // Required non-empty string fields
  if ("shop_name" in updates && (updates.shop_name as string).length === 0) {
    return NextResponse.json({ error: "shop_name cannot be empty." }, { status: 400 });
  }

  // Boolean fields
  const boolFields = ["shop_notice_enabled", "shop_orders_paused"];
  for (const key of boolFields) {
    if (key in body) {
      if (typeof body[key] !== "boolean") {
        return NextResponse.json({ error: `Field "${key}" must be a boolean.` }, { status: 400 });
      }
      updates[key] = body[key];
    }
  }

  // Numeric: default_delivery_fee (nullable — null | 0 | positive)
  if ("default_delivery_fee" in body) {
    const val = body.default_delivery_fee;
    if (val === null) {
      updates.default_delivery_fee = null;
    } else {
      const n = Number(val);
      if (isNaN(n) || n < 0) {
        return NextResponse.json(
          { error: "default_delivery_fee must be null, 0, or a positive number." },
          { status: 400 }
        );
      }
      updates.default_delivery_fee = n;
    }
  }

  // Numeric: min_delivery_order_amount (non-negative)
  if ("min_delivery_order_amount" in body) {
    const n = Number(body.min_delivery_order_amount);
    if (isNaN(n) || n < 0) {
      return NextResponse.json(
        { error: "min_delivery_order_amount must be a non-negative number." },
        { status: 400 }
      );
    }
    updates.min_delivery_order_amount = n;
  }

  // Integer: low_stock_threshold (non-negative integer)
  if ("low_stock_threshold" in body) {
    const n = Number(body.low_stock_threshold);
    if (!Number.isInteger(n) || n < 0) {
      return NextResponse.json(
        { error: "low_stock_threshold must be a non-negative integer." },
        { status: 400 }
      );
    }
    updates.low_stock_threshold = n;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("site_settings")
    .update(updates)
    .eq("id", 1)
    .select(SHOP_COLUMNS)
    .maybeSingle();

  if (error) {
    console.error("[settings/shop PATCH]", error);
    return NextResponse.json({ error: "Failed to update shop settings." }, { status: 500 });
  }

  revalidatePath("/", "layout");
  return NextResponse.json({ success: true, settings: data });
}
