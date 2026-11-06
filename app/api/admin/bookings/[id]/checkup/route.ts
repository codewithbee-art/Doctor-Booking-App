import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { verifyAdmin, isLinkedSpecialist, specialistOwnsBooking } from "@/lib/adminAuth";
import { adToBS, BS_MONTHS } from "@/lib/dateConvert";

/**
 * GET /api/admin/bookings/[id]/checkup
 *
 * Returns the existing visit linked to this booking, or null.
 */
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await verifyAdmin(_request, { requiredPermission: "bookings" });
  if (auth instanceof NextResponse) return auth;

  const { id: bookingId } = params;

  try {
    // For linked specialists: verify this booking belongs to their specialist visit.
    if (isLinkedSpecialist(auth.profile)) {
      const { data: booking } = await supabaseAdmin
        .from("bookings")
        .select("id, booking_type, specialist_id")
        .eq("id", bookingId)
        .single();

      if (!booking || !specialistOwnsBooking(auth.profile, booking)) {
        return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
      }
    }

    const { data: visit } = await supabaseAdmin
      .from("patient_visits")
      .select("id, visit_date_ad, visit_date_bs, visit_time, chief_complaint, visit_notes, prescribed_medicines, follow_up_instructions, condition_summary, doctor_id, doctor_name_snapshot, created_at, updated_at")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

    return NextResponse.json({ success: true, visit: visit || null });
  } catch {
    return NextResponse.json({ success: true, visit: null });
  }
}

/**
 * POST /api/admin/bookings/[id]/checkup
 *
 * Creates or updates the visit record linked to this booking.
 * If a visit already exists for this booking_id, it is updated.
 * Optionally marks the booking as "completed".
 *
 * Body:
 *   visit_date_ad          (required, YYYY-MM-DD)
 *   chief_complaint        (optional)
 *   visit_notes            (optional)
 *   prescribed_medicines   (optional)
 *   follow_up_instructions (optional)
 *   condition_summary      (optional)
 *   doctor_id              (optional, uuid — staff_profiles.id)
 *   doctor_name_snapshot   (optional, text — doctor name at time of visit)
 *   complete_booking       (optional, boolean — if true, marks booking as completed)
 */
export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await verifyAdmin(request, { requiredPermission: "bookings" });
  if (auth instanceof NextResponse) return auth;
  const { id: bookingId } = params;

  try {
    const body = await request.json();
    const {
      visit_date_ad,
      chief_complaint = null,
      visit_notes = null,
      prescribed_medicines = null,
      follow_up_instructions = null,
      condition_summary = null,
      complete_booking = false,
    } = body;

    if (!visit_date_ad || typeof visit_date_ad !== "string") {
      return NextResponse.json(
        { success: false, error: "visit_date_ad is required." },
        { status: 400 }
      );
    }

    // Derive visit_date_bs server-side; reject if AD date is out of supported range.
    const bsResult = adToBS(visit_date_ad);
    if (!bsResult) {
      return NextResponse.json(
        { success: false, error: "visit_date_ad is not a valid date or is outside the supported range." },
        { status: 400 }
      );
    }
    const derivedDateBS = `${bsResult.day} ${BS_MONTHS[bsResult.month]} ${bsResult.year}`;

    // Validate and normalise visit_time (HH:mm or HH:mm:ss) — nullable.
    // Hours 00-23, minutes 00-59, optional seconds 00-59.
    let effectiveVisitTime: string | null = null;
    if (body.visit_time && typeof body.visit_time === "string") {
      const trimmed = body.visit_time.trim();
      const parts = trimmed.split(":").map(Number);
      const validShape = /^\d{2}:\d{2}(:\d{2})?$/.test(trimmed);
      const validRange =
        validShape &&
        parts[0] >= 0 && parts[0] <= 23 &&
        parts[1] >= 0 && parts[1] <= 59 &&
        (parts[2] === undefined || (parts[2] >= 0 && parts[2] <= 59));
      if (!validRange) {
        return NextResponse.json(
          { success: false, error: "visit_time must be a valid time in HH:mm or HH:mm:ss format (hours 00-23, minutes/seconds 00-59)." },
          { status: 400 }
        );
      }
      effectiveVisitTime = trimmed.length === 5 ? `${trimmed}:00` : trimmed;
    }

    // Fetch booking (always needed; also used for linked-specialist ownership check)
    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from("bookings")
      .select("id, patient_id, status, booking_type, specialist_id")
      .eq("id", bookingId)
      .single();

    if (bookingErr || !booking) {
      return NextResponse.json(
        { success: false, error: "Booking not found." },
        { status: 404 }
      );
    }

    // For linked specialists: reject if booking is not within their specialist scope.
    if (isLinkedSpecialist(auth.profile) && !specialistOwnsBooking(auth.profile, booking)) {
      return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
    }

    // For linked specialists: force doctor_id to their own profile; ignore client value.
    const effectiveDoctorId = isLinkedSpecialist(auth.profile)
      ? auth.profile.id
      : (body.doctor_id || null);
    const effectiveDoctorName = isLinkedSpecialist(auth.profile)
      ? auth.profile.full_name
      : (body.doctor_name_snapshot || null);

    if (!booking.patient_id) {
      return NextResponse.json(
        { success: false, error: "No patient linked to this booking. Cannot create visit." },
        { status: 400 }
      );
    }

    // Check if visit already exists for this booking
    const { data: existingVisit } = await supabaseAdmin
      .from("patient_visits")
      .select("id")
      .eq("booking_id", bookingId)
      .limit(1)
      .single();

    let visitId: string;

    if (existingVisit) {
      // Update existing visit
      const updatePayload: Record<string, unknown> = {
        visit_date_ad,
        visit_date_bs: derivedDateBS,
        chief_complaint: chief_complaint || null,
        visit_notes: visit_notes || null,
        prescribed_medicines: prescribed_medicines || null,
        follow_up_instructions: follow_up_instructions || null,
        condition_summary: condition_summary || null,
        doctor_id: effectiveDoctorId || null,
        doctor_name_snapshot: effectiveDoctorName || null,
      };
      // Only overwrite visit_time if the caller explicitly supplied it
      if ("visit_time" in body) updatePayload.visit_time = effectiveVisitTime;
      const { error: updateErr } = await supabaseAdmin
        .from("patient_visits")
        .update(updatePayload)
        .eq("id", existingVisit.id);

      if (updateErr) {
        return NextResponse.json(
          { success: false, error: "Failed to update visit record." },
          { status: 500 }
        );
      }
      visitId = existingVisit.id;
    } else {
      // Require at least one clinical field for new visit records.
      const hasNewClinical = [chief_complaint, visit_notes, prescribed_medicines, follow_up_instructions, condition_summary]
        .some((f) => typeof f === "string" && f.trim().length > 0);
      if (!hasNewClinical) {
        return NextResponse.json(
          { success: false, error: "Enter at least one clinical detail before saving this visit." },
          { status: 400 }
        );
      }

      // Insert new visit
      const { data: newVisit, error: insertErr } = await supabaseAdmin
        .from("patient_visits")
        .insert({
          patient_id: booking.patient_id,
          booking_id: bookingId,
          visit_date_ad,
          visit_date_bs: derivedDateBS,
          visit_time: effectiveVisitTime,
          chief_complaint: chief_complaint || null,
          visit_notes: visit_notes || null,
          prescribed_medicines: prescribed_medicines || null,
          follow_up_instructions: follow_up_instructions || null,
          condition_summary: condition_summary || null,
          doctor_id: effectiveDoctorId || null,
          doctor_name_snapshot: effectiveDoctorName || null,
        })
        .select("id")
        .single();

      if (insertErr || !newVisit) {
        return NextResponse.json(
          { success: false, error: "Failed to create visit record." },
          { status: 500 }
        );
      }
      visitId = newVisit.id;
    }

    // Optionally mark booking as completed
    if (complete_booking && booking.status !== "completed") {
      await supabaseAdmin
        .from("bookings")
        .update({ status: "completed" })
        .eq("id", bookingId);
    }

    return NextResponse.json({
      success: true,
      visit_id: visitId,
      booking_completed: !!complete_booking,
      updated: !!existingVisit,
    }, { status: existingVisit ? 200 : 201 });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
