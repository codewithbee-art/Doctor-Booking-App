import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

/* ------------------------------------------------------------------ */
/*  Receipt-specific Supabase client.                                  */
/*  Uses the same project and service-role key as supabaseAdmin, but   */
/*  overrides global.fetch with cache: "no-store" so every query in   */
/*  this route bypasses the Next.js Data Cache and always reads the    */
/*  latest row state from the database.                                */
/*  Not exported — used only in this file.                             */
/* ------------------------------------------------------------------ */
const receiptSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const receiptSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const receiptSupabase = createClient(receiptSupabaseUrl, receiptSupabaseKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
  global: {
    fetch: (url, options) =>
      fetch(url, { ...(options as RequestInit), cache: "no-store" }),
  },
});

export const dynamic = "force-dynamic";

/* ------------------------------------------------------------------ */
/*  Security headers applied to every receipt response.               */
/*  - Cache-Control: no-store   receipt_token is a bearer credential  */
/*  - Referrer-Policy: no-referrer  token must not leak via Referer   */
/* ------------------------------------------------------------------ */
const SECURE_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

/* ------------------------------------------------------------------ */
/*  Masking helpers — applied server-side before any PII leaves the   */
/*  server. Overloads preserve TypeScript non-nullability for callers  */
/*  that pass a guaranteed non-null value.                             */
/* ------------------------------------------------------------------ */

function maskPhone(phone: string): string;
function maskPhone(phone: string | null): string | null;
function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6) return "****";
  return digits.slice(0, 2) + "*".repeat(digits.length - 5) + digits.slice(-3);
}

function maskEmail(email: string): string;
function maskEmail(email: string | null): string | null;
function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const atIndex = email.indexOf("@");
  if (atIndex < 0) return "****";
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  const maskedLocal = local.length <= 1 ? local + "***" : local[0] + "***";
  return `${maskedLocal}@${domain}`;
}

/* ------------------------------------------------------------------ */
/*  GET /api/receipt?type=order&token=<receipt_token>                  */
/*  GET /api/receipt?type=booking&token=<receipt_token>                */
/*                                                                      */
/*  Public receipt endpoint — lookup by receipt_token only.            */
/*  Database UUIDs are never returned or used as access credentials.  */
/*  Phone and email are masked server-side before returning.           */
/*  Clinical fields (problem), internal IDs, and unused metadata are  */
/*  excluded from the SELECT and never present in the response.        */
/*  Walk-in bookings (booking_reference = NULL) receive a server-     */
/*  computed display_reference of "WALK-IN-YYYY-MM-DD" form.          */
/* ------------------------------------------------------------------ */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type");
  const token = searchParams.get("token");

  if (!token || !type) {
    return NextResponse.json(
      { success: false, error: "Missing type or token." },
      { status: 400, headers: SECURE_HEADERS }
    );
  }

  try {
    if (type === "order") {
      const { data: order, error } = await receiptSupabase
        .from("orders")
        .select(
          "id, order_number, customer_name, customer_phone, customer_email, fulfillment_method, delivery_address, payment_status, subtotal, delivery_fee, total, has_consultation_items, payment_methods_snapshot, payment_reference, created_at"
        )
        .eq("receipt_token", token)
        .single();

      if (error || !order) {
        return NextResponse.json(
          { success: false, error: "Order not found." },
          { status: 404, headers: SECURE_HEADERS }
        );
      }

      const { data: items } = await receiptSupabase
        .from("order_items")
        .select("product_name_snapshot, quantity, unit_price, subtotal, requires_consultation_snapshot")
        .eq("order_id", order.id)
        .order("created_at", { ascending: true });

      return NextResponse.json(
        {
          success: true,
          receipt_type: "order",
          data: {
            order_number: order.order_number,
            customer_name: order.customer_name,
            customer_phone: maskPhone(order.customer_phone),
            customer_email: maskEmail(order.customer_email),
            fulfillment_method: order.fulfillment_method,
            delivery_address: order.delivery_address,
            payment_status: order.payment_status,
            subtotal: order.subtotal,
            delivery_fee: order.delivery_fee,
            total: order.total,
            has_consultation_items: order.has_consultation_items,
            payment_methods_snapshot: order.payment_methods_snapshot,
            payment_reference: order.payment_reference,
            created_at: order.created_at,
            items: items ?? [],
          },
        },
        { headers: SECURE_HEADERS }
      );
    }

    if (type === "booking") {
      const { data: booking, error } = await receiptSupabase
        .from("bookings")
        .select(
          "patient_name, patient_phone, patient_email, appointment_date_ad, appointment_date_bs, appointment_time, booking_type, booking_reference, payment_methods_snapshot, payment_status, paid_amount, payment_reference, payment_note, paid_at, consultation_mode, created_at, specialist_id"
        )
        .eq("receipt_token", token)
        .single();

      if (error || !booking) {
        return NextResponse.json(
          { success: false, error: "Booking not found." },
          { status: 404, headers: SECURE_HEADERS }
        );
      }

      let specialistName: string | null = null;
      let specialistSpecialization: string | null = null;
      let consultationFee: number | null = null;
      if (booking.specialist_id) {
        const { data: specialist } = await receiptSupabase
          .from("visiting_specialists")
          .select("specialist_name, specialization, consultation_fee")
          .eq("id", booking.specialist_id)
          .single();
        if (specialist) {
          specialistName = specialist.specialist_name;
          specialistSpecialization = specialist.specialization;
          consultationFee = specialist.consultation_fee;
        }
      }

      // For legacy NULL rows: use appointment date + time so same-day walk-ins are distinguishable.
      const displayReference =
        booking.booking_reference ??
        `WALK-IN-${booking.appointment_date_ad}-${booking.appointment_time.slice(0, 5)}`;

      return NextResponse.json(
        {
          success: true,
          receipt_type: "booking",
          data: {
            patient_name: booking.patient_name,
            patient_phone: maskPhone(booking.patient_phone),
            patient_email: maskEmail(booking.patient_email),
            appointment_date_ad: booking.appointment_date_ad,
            appointment_date_bs: booking.appointment_date_bs,
            appointment_time: booking.appointment_time,
            booking_type: booking.booking_type,
            display_reference: displayReference,
            payment_methods_snapshot: booking.payment_methods_snapshot,
            payment_status: booking.payment_status,
            paid_amount: booking.paid_amount,
            payment_reference: booking.payment_reference,
            payment_note: booking.payment_note,
            paid_at: booking.paid_at,
            consultation_mode: booking.consultation_mode,
            created_at: booking.created_at,
            specialist_name: specialistName,
            specialist_specialization: specialistSpecialization,
            consultation_fee: consultationFee,
          },
        },
        { headers: SECURE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: false, error: "Invalid receipt type." },
      { status: 400, headers: SECURE_HEADERS }
    );
  } catch (err) {
    console.error("[receipt GET] unexpected error");
    if (err instanceof Error) {
      console.error("[receipt GET]", err.message);
    }
    return NextResponse.json(
      { success: false, error: "Unexpected error." },
      { status: 500, headers: SECURE_HEADERS }
    );
  }
}
