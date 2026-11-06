import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { verifyAdmin } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

/* ------------------------------------------------------------------ */
/*  GET /api/admin/orders/[id]                                         */
/*  Fetch single order with its items                                  */
/* ------------------------------------------------------------------ */

export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await verifyAdmin(_request, { requiredPermission: "orders" });
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Order ID required." }, { status: 400 });
    }

    const { data: order, error: orderErr } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, customer_phone, customer_email, fulfillment_method, delivery_address, delivery_notes, order_status, payment_preference, payment_status, subtotal, delivery_fee, total, has_consultation_items, consultation_reviewed, consultation_reviewed_at, consultation_review_note, notes, payment_reference, paid_amount, payment_note, paid_at, created_at, updated_at, receipt_token"
      )
      .eq("id", id)
      .single();

    if (orderErr || !order) {
      return NextResponse.json({ success: false, error: "Order not found." }, { status: 404 });
    }

    const { data: items, error: itemsErr } = await supabaseAdmin
      .from("order_items")
      .select(
        "id, order_id, product_id, product_name_snapshot, quantity, unit_price, subtotal, requires_consultation_snapshot, allow_delivery_snapshot, allow_pickup_snapshot, created_at"
      )
      .eq("order_id", id)
      .order("created_at", { ascending: true });

    if (itemsErr) {
      console.error("[admin orders/id GET]", itemsErr.message);
      return NextResponse.json({ success: false, error: "Failed to fetch order items." }, { status: 500 });
    }

    // Returning customer count by phone
    let returningCount = 0;
    if (order.customer_phone) {
      const { count } = await supabaseAdmin
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("customer_phone", order.customer_phone);
      returningCount = (count ?? 1) - 1; // exclude current order
    }

    return NextResponse.json({
      success: true,
      order,
      items: items ?? [],
      returning_customer_orders: returningCount,
    });
  } catch {
    return NextResponse.json({ success: false, error: "An unexpected error occurred." }, { status: 500 });
  }
}
