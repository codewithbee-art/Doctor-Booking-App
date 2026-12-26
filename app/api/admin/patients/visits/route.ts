import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { verifyAdmin, isLinkedSpecialist } from "@/lib/adminAuth";
import { adToBS, BS_MONTHS } from "@/lib/dateConvert";

/**
 * Derive the set of patient IDs a linked specialist is allowed to access.
 * Patients must be connected to at least one owned specialist booking.
 */
async function getAllowedPatientIds(profile: { role: string; specialistIds: string[] }): Promise<Set<string> | null> {
  if (profile.role === "owner" || profile.specialistIds.length === 0) return null;
  const { data: ownedBookings } = await supabaseAdmin
    .from("bookings")
    .select("patient_id")
    .eq("booking_type", "specialist")
    .in("specialist_id", profile.specialistIds)
    .not("patient_id", "is", null);
  return new Set((ownedBookings ?? []).map((b) => b.patient_id as string));
}

/**
 * POST /api/admin/patients/visits
 *
 * Creates a new patient visit / treatment record.
 *
 * Body:
 *   patient_id             (required, uuid)
 *   visit_date_ad          (required, YYYY-MM-DD)
 *   visit_date_bs          (optional, text — default "")
 *   booking_id             (optional, uuid)
 *   chief_complaint        (optional, text)
 *   visit_notes            (optional, text)
 *   prescribed_medicines   (optional, text)
 *   follow_up_instructions (optional, text)
 *   condition_summary      (optional, text)
 *   doctor_id              (optional, uuid — ignored for linked specialists; forced to auth profile)
 *   doctor_name_snapshot   (optional, text — ignored for linked specialists; forced to auth profile)
 */
export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "patient_visits" });
  if (auth instanceof NextResponse) return auth;

  const linkedSpecialist = isLinkedSpecialist(auth.profile);

  try {
    const body = await request.json();

    const {
      patient_id,
      visit_date_ad,
      booking_id = null,
      chief_complaint = null,
      visit_notes = null,
      prescribed_medicines = null,
      follow_up_instructions = null,
      condition_summary = null,
    } = body;

    // Validate required fields
    if (!patient_id || typeof patient_id !== "string") {
      return NextResponse.json(
        { success: false, error: "patient_id is required." },
        { status: 400 }
      );
    }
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
    const visit_date_bs = `${bsResult.day} ${BS_MONTHS[bsResult.month]} ${bsResult.year}`;

    // Require at least one clinical field for new visit records.
    const hasClinicalContent = [chief_complaint, visit_notes, prescribed_medicines, follow_up_instructions, condition_summary]
      .some((f) => typeof f === "string" && f.trim().length > 0);
    if (!hasClinicalContent) {
      return NextResponse.json(
        { success: false, error: "Enter at least one clinical detail before saving this visit." },
        { status: 400 }
      );
    }

    // Validate and normalise visit_time (HH:mm or HH:mm:ss) — nullable.
    // Hours 00-23, minutes 00-59, optional seconds 00-59.
    let effectiveVisitTime: string | null = null;
    if (body.visit_time && typeof body.visit_time === "string") {
      const trimmed = (body.visit_time as string).trim();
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

    // Linked specialists must only create visits for patients in their owned scope.
    if (linkedSpecialist) {
      const allowedPatientIds = await getAllowedPatientIds(auth.profile);
      if (!allowedPatientIds || !allowedPatientIds.has(patient_id)) {
        return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
      }
    }

    // Verify patient exists
    const { data: patient, error: patientErr } = await supabaseAdmin
      .from("patients")
      .select("id")
      .eq("id", patient_id)
      .single();

    if (patientErr || !patient) {
      return NextResponse.json(
        { success: false, error: "Patient not found." },
        { status: 404 }
      );
    }

    // If booking_id is provided, verify it exists and (for linked specialists) is owned.
    if (booking_id) {
      const { data: booking, error: bookingErr } = await supabaseAdmin
        .from("bookings")
        .select("id, booking_type, specialist_id")
        .eq("id", booking_id)
        .single();

      if (bookingErr || !booking) {
        return NextResponse.json(
          { success: false, error: "Linked booking not found." },
          { status: 404 }
        );
      }

      if (linkedSpecialist && (booking.booking_type !== "specialist" || !auth.profile.specialistIds.includes(booking.specialist_id as string))) {
        return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
      }
    }

    // Insert visit. For linked specialists, the author is always the authenticated profile.
    const { data: visit, error: insertErr } = await supabaseAdmin
      .from("patient_visits")
      .insert({
        patient_id,
        visit_date_ad,
        visit_date_bs,
        visit_time: effectiveVisitTime,
        booking_id: booking_id || null,
        chief_complaint: chief_complaint || null,
        visit_notes: visit_notes || null,
        prescribed_medicines: prescribed_medicines || null,
        follow_up_instructions: follow_up_instructions || null,
        condition_summary: condition_summary || null,
        doctor_id: linkedSpecialist ? auth.profile.id : (body.doctor_id || null),
        doctor_name_snapshot: linkedSpecialist ? auth.profile.full_name : (body.doctor_name_snapshot || null),
      })
      .select("id, visit_date_ad, visit_date_bs, visit_time, chief_complaint, visit_notes, prescribed_medicines, follow_up_instructions, condition_summary, doctor_id, doctor_name_snapshot, created_at")
      .single();

    if (insertErr) {
      return NextResponse.json(
        { success: false, error: "Failed to create visit record." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, visit }, { status: 201 });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/patients/visits
 *
 * Updates an existing visit record.
 *
 * Body:
 *   visit_id               (required, uuid)
 *   visit_date_ad          (optional)
 *   chief_complaint        (optional)
 *   visit_notes            (optional)
 *   prescribed_medicines   (optional)
 *   follow_up_instructions (optional)
 *   condition_summary      (optional)
 *   doctor_id              (optional, uuid — ignored for linked specialists; forced to auth profile)
 *   doctor_name_snapshot   (optional, text — ignored for linked specialists; forced to auth profile)
 */
export async function PATCH(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "patient_visits" });
  if (auth instanceof NextResponse) return auth;

  const linkedSpecialist = isLinkedSpecialist(auth.profile);

  try {
    const body = await request.json();
    const { visit_id } = body;

    if (!visit_id || typeof visit_id !== "string") {
      return NextResponse.json(
        { success: false, error: "visit_id is required." },
        { status: 400 }
      );
    }

    // Verify visit exists and fetch its patient_id for scoping.
    const { data: existing, error: findErr } = await supabaseAdmin
      .from("patient_visits")
      .select("id, patient_id, booking_id")
      .eq("id", visit_id)
      .single();

    if (findErr || !existing) {
      return NextResponse.json(
        { success: false, error: "Visit not found." },
        { status: 404 }
      );
    }

    // Linked specialists may only update visits for patients in their owned scope.
    if (linkedSpecialist) {
      const allowedPatientIds = await getAllowedPatientIds(auth.profile);
      if (!allowedPatientIds || !allowedPatientIds.has(existing.patient_id)) {
        return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
      }

      // If the visit is tied to a booking, the booking must be owned.
      if (existing.booking_id) {
        const { data: booking } = await supabaseAdmin
          .from("bookings")
          .select("booking_type, specialist_id")
          .eq("id", existing.booking_id)
          .single();
        if (!booking || booking.booking_type !== "specialist" || !auth.profile.specialistIds.includes(booking.specialist_id as string)) {
          return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
        }
      }
    }

    // Validate visit_time if provided — hours 00-23, minutes/seconds 00-59.
    let patchVisitTime: string | null | undefined;
    if ("visit_time" in body) {
      if (body.visit_time && typeof body.visit_time === "string") {
        const trimmed = (body.visit_time as string).trim();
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
        patchVisitTime = trimmed.length === 5 ? `${trimmed}:00` : trimmed;
      } else {
        patchVisitTime = null;
      }
    }

    // Build update payload (only include fields that are present in the body)
    const updates: Record<string, unknown> = {};
    if ("visit_date_ad" in body && body.visit_date_ad) {
      const patchBsResult = adToBS(body.visit_date_ad);
      if (!patchBsResult) {
        return NextResponse.json(
          { success: false, error: "visit_date_ad is not a valid date or is outside the supported range." },
          { status: 400 }
        );
      }
      updates.visit_date_ad = body.visit_date_ad;
      updates.visit_date_bs = `${patchBsResult.day} ${BS_MONTHS[patchBsResult.month]} ${patchBsResult.year}`;
    }
    if ("visit_time" in body) updates.visit_time = patchVisitTime ?? null;
    if ("chief_complaint" in body) updates.chief_complaint = body.chief_complaint || null;
    if ("visit_notes" in body) updates.visit_notes = body.visit_notes || null;
    if ("prescribed_medicines" in body) updates.prescribed_medicines = body.prescribed_medicines || null;
    if ("follow_up_instructions" in body) updates.follow_up_instructions = body.follow_up_instructions || null;
    if ("condition_summary" in body) updates.condition_summary = body.condition_summary || null;
    if ("doctor_id" in body) updates.doctor_id = linkedSpecialist ? auth.profile.id : (body.doctor_id || null);
    if ("doctor_name_snapshot" in body) updates.doctor_name_snapshot = linkedSpecialist ? auth.profile.full_name : (body.doctor_name_snapshot || null);

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { success: false, error: "No fields to update." },
        { status: 400 }
      );
    }

    const { data: visit, error: updateErr } = await supabaseAdmin
      .from("patient_visits")
      .update(updates)
      .eq("id", visit_id)
      .select("id, visit_date_ad, visit_date_bs, visit_time, booking_id, chief_complaint, visit_notes, prescribed_medicines, follow_up_instructions, condition_summary, doctor_id, doctor_name_snapshot, created_at, updated_at")
      .single();

    if (updateErr) {
      return NextResponse.json(
        { success: false, error: "Failed to update visit record." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, visit });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
