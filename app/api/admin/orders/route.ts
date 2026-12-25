import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { verifyAdmin } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const VALID_ORDER_STATUSES = [
  "pending", "needs_review", "confirmed",
  "ready_for_pickup", "out_for_delivery", "completed", "cancelled",
];

const VALID_PAYMENT_STATUSES = ["unpaid", "pending", "paid", "failed", "refunded"];

const VALID_FULFILLMENT_METHODS = ["pickup", "delivery"];

/* ------------------------------------------------------------------ */
/*  GET /api/admin/orders                                              */
/* ------------------------------------------------------------------ */

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "orders" });
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(request.url);
    const status       = searchParams.get("status");
    const fulfillment  = searchParams.get("fulfillment");
    const paymentStatus = searchParams.get("payment_status");
    const search       = searchParams.get("search")?.trim().toLowerCase();
    const dateFrom     = searchParams.get("date_from");
    const dateTo       = searchParams.get("date_to");

    let query = supabaseAdmin
      .from("orders")
      .select("id, order_number, customer_name, customer_phone, customer_email, fulfillment_method, delivery_address, delivery_notes, order_status, payment_preference, payment_status, subtotal, delivery_fee, total, has_consultation_items, consultation_reviewed, consultation_reviewed_at, consultation_review_note, notes, payment_reference, paid_amount, payment_note, paid_at, stock_reserved, created_at, updated_at")
      .order("created_at", { ascending: false });

    if (status && VALID_ORDER_STATUSES.includes(status)) {
      query = query.eq("order_status", status);
    }
    if (fulfillment && VALID_FULFILLMENT_METHODS.includes(fulfillment)) {
      query = query.eq("fulfillment_method", fulfillment);
    }
    if (paymentStatus && VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
      query = query.eq("payment_status", paymentStatus);
    }
    if (dateFrom) {
      query = query.gte("created_at", `${dateFrom}T00:00:00`);
    }
    if (dateTo) {
      query = query.lte("created_at", `${dateTo}T23:59:59`);
    }

    const { data: orders, error } = await query;

    if (error) {
      console.error("[admin orders GET]", error.message);
      return NextResponse.json(
        { success: false, error: "Failed to fetch orders." },
        { status: 500 }
      );
    }

    let result = orders ?? [];

    if (search) {
      result = result.filter(
        (o) =>
          o.order_number?.toLowerCase().includes(search) ||
          o.customer_name?.toLowerCase().includes(search) ||
          o.customer_phone?.toLowerCase().includes(search)
      );
    }

    return NextResponse.json({ success: true, orders: result });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/* ------------------------------------------------------------------ */
/*  PATCH /api/admin/orders                                            */
/*  Delegates all status transitions and stock effects to the atomic   */
/*  admin_update_order() PostgreSQL function (migration 025).          */
/*                                                                     */
/*  All existing rules are preserved inside the DB function:           */
/*   - canTransition() logic (permitted status edges)                  */
/*   - Consultation gate (block confirm without review)                */
/*   - Payment gates (delivery/completion must be paid)                */
/*   - Inventory: legacy-confirm deduction, cancel release, complete   */
/*   - Idempotent stock_reserved flag updates                          */
/* ------------------------------------------------------------------ */

export async function PATCH(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "orders" });
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();
    const {
      id,
      order_status,
      payment_status,
      cancel_reason,
      delivery_fee,
      consultation_reviewed,
      consultation_review_note,
      payment_reference,
      paid_amount,
      payment_note,
      paid_at,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Order ID is required." },
        { status: 400 }
      );
    }

    // TypeScript-layer enum validation (prevents garbage reaching the DB function).
    if (order_status !== undefined && !VALID_ORDER_STATUSES.includes(order_status)) {
      return NextResponse.json(
        { success: false, error: "Invalid order status." },
        { status: 400 }
      );
    }
    if (payment_status !== undefined && !VALID_PAYMENT_STATUSES.includes(payment_status)) {
      return NextResponse.json(
        { success: false, error: "Invalid payment status." },
        { status: 400 }
      );
    }
    if (
      delivery_fee !== undefined &&
      delivery_fee !== null &&
      (typeof delivery_fee !== "number" || delivery_fee < 0)
    ) {
      return NextResponse.json(
        { success: false, error: "Delivery fee cannot be negative." },
        { status: 400 }
      );
    }

    // Build the p_updates JSONB object (only include keys that were provided).
    const updates: Record<string, unknown> = {};
    if (order_status !== undefined)              updates.order_status             = order_status;
    if (payment_status !== undefined)            updates.payment_status           = payment_status;
    if (cancel_reason !== undefined)             updates.cancel_reason            = cancel_reason;
    if (delivery_fee !== undefined)              updates.delivery_fee             = delivery_fee;
    if (consultation_reviewed !== undefined)     updates.consultation_reviewed    = consultation_reviewed;
    if (consultation_review_note !== undefined)  updates.consultation_review_note = consultation_review_note;
    if (payment_reference !== undefined)         updates.payment_reference        = payment_reference;
    if (paid_amount !== undefined)               updates.paid_amount              = paid_amount;
    if (payment_note !== undefined)              updates.payment_note             = payment_note;
    if (paid_at !== undefined)                   updates.paid_at                  = paid_at;

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ success: true, message: "No changes." });
    }

    // ── Atomic update via DB function (migration 025) ─────────────────
    // All transition validation, consultation/payment gates, and stock
    // changes (reserve, release, complete) happen inside one transaction.
    const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
      "admin_update_order",
      {
        p_order_id: id,
        p_updates:  updates,
      }
    );

    if (rpcErr) {
      console.error("[admin orders PATCH] admin_update_order RPC error:", rpcErr.message);
      return NextResponse.json(
        { success: false, error: "Failed to update order." },
        { status: 500 }
      );
    }

    if (!rpcData?.success) {
      return NextResponse.json(
        { success: false, error: rpcData?.error ?? "Failed to update order." },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true, message: rpcData.message ?? "Order updated." });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
