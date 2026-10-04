import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { normalizePhone } from "@/lib/normalizePhone";
import { verifyAdmin, isLinkedSpecialist } from "@/lib/adminAuth";

/**
 * GET /api/admin/patients
 *
 * Query params:
 *   ?search=<term>       — searches name, phone, email (case-insensitive, partial)
 *   ?id=<uuid>           — fetch single patient with bookings + visits
 *   ?duplicates=<uuid>   — find potential duplicates for a patient
 *
 * Returns:
 *   { success: true, patients: [...] }           (list mode)
 *   { success: true, patient: {...}, bookings: [...], visits: [...] }  (detail mode)
 *   { success: true, duplicates: [...] }          (duplicates mode)
 */
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "patients" });
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = request.nextUrl;
  const id = searchParams.get("id");
  const duplicatesFor = searchParams.get("duplicates");
  const search = searchParams.get("search")?.trim() || "";

  const linkedSpecialist = isLinkedSpecialist(auth.profile);

  // Derive the set of patient IDs a linked specialist is allowed to see.
  // These are patients connected to at least one owned specialist booking.
  // Computed once and reused across all GET modes.
  let allowedPatientIds: Set<string> | null = null;
  if (linkedSpecialist) {
    const { data: ownedBookings } = await supabaseAdmin
      .from("bookings")
      .select("patient_id")
      .eq("booking_type", "specialist")
      .in("specialist_id", auth.profile.specialistIds)
      .not("patient_id", "is", null);
    allowedPatientIds = new Set((ownedBookings ?? []).map((b) => b.patient_id as string));
  }

  try {
    // ---- Duplicates mode ----
    if (duplicatesFor) {
      // Linked specialists may not use the duplicates/merge workflow.
      if (linkedSpecialist) {
        return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
      }
      const { data: source, error: srcErr } = await supabaseAdmin
        .from("patients")
        .select("id, phone, email, name, date_of_birth")
        .eq("id", duplicatesFor)
        .single();

      if (srcErr || !source) {
        return NextResponse.json(
          { success: false, error: "Patient not found." },
          { status: 404 }
        );
      }

      const { data: allPatients } = await supabaseAdmin
        .from("patients")
        .select("*")
        .neq("id", source.id)
        .limit(500);

      const srcNorm = normalizePhone(source.phone);
      const srcNameLower = source.name.toLowerCase();
      const srcNameParts = srcNameLower.split(/\s+/);

      const duplicates = (allPatients ?? []).filter((p) => {
        // Exact phone match
        if (p.phone === source.phone) return true;
        // Normalized phone match
        if (normalizePhone(p.phone) === srcNorm) return true;
        // Email match
        if (source.email && p.email && source.email.toLowerCase() === p.email.toLowerCase()) return true;
        // Similar name: share at least one name part AND (same dob OR same phone prefix)
        const pNameParts = p.name.toLowerCase().split(/\s+/);
        const sharedParts = srcNameParts.filter((part: string) => part.length >= 2 && pNameParts.includes(part));
        if (sharedParts.length > 0) {
          // Same DOB
          if (source.date_of_birth && p.date_of_birth && source.date_of_birth === p.date_of_birth) return true;
          // Exact full name match (case-insensitive)
          if (p.name.toLowerCase() === srcNameLower) return true;
        }
        return false;
      });

      return NextResponse.json({ success: true, duplicates });
    }

    // ---- Detail mode: single patient + related data ----
    if (id) {
      // Linked specialists: reject if this patient is not in their allowed set.
      if (linkedSpecialist && !allowedPatientIds!.has(id)) {
        return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
      }

      const { data: patient, error: patientError } = await supabaseAdmin
        .from("patients")
        .select("*")
        .eq("id", id)
        .single();

      if (patientError || !patient) {
        return NextResponse.json(
          { success: false, error: "Patient not found." },
          { status: 404 }
        );
      }

      // Fetch linked bookings
      const { data: bookings } = await supabaseAdmin
        .from("bookings")
        .select(
          "id, patient_name, patient_phone, patient_email, problem, appointment_date_bs, appointment_date_ad, appointment_time, booking_type, specialist_id, status, cancellation_reason, cancelled_at, created_at, booking_source, consultation_mode, privacy_preference, payment_preference, payment_status, counselling_reason, booking_reference, paid_amount, payment_reference, payment_note, paid_at"
        )
        .eq("patient_id", id)
        .order("appointment_date_ad", { ascending: false })
        .order("appointment_time", { ascending: false });

      // Enrich specialist bookings with specialist name
      const specialistIds = Array.from(new Set((bookings ?? []).filter((b) => b.specialist_id).map((b) => b.specialist_id))) as string[];
      let specialistNameMap: Record<string, string> = {};
      if (specialistIds.length > 0) {
        const { data: specialists } = await supabaseAdmin
          .from("visiting_specialists")
          .select("id, specialist_name")
          .in("id", specialistIds);
        if (specialists) {
          for (const sp of specialists) {
            specialistNameMap[sp.id] = sp.specialist_name;
          }
        }
      }
      const enrichedBookings = (bookings ?? []).map((b) => ({
        ...b,
        specialist_name: b.specialist_id ? (specialistNameMap[b.specialist_id] || null) : null,
      }));

      // Fetch visits
      const { data: visits } = await supabaseAdmin
        .from("patient_visits")
        .select(
          "id, booking_id, visit_date_ad, visit_date_bs, visit_time, chief_complaint, visit_notes, prescribed_medicines, follow_up_instructions, condition_summary, doctor_id, doctor_name_snapshot, created_at, updated_at"
        )
        .eq("patient_id", id)
        .order("visit_date_ad", { ascending: false });

      // Linked specialists: restrict visits to those tied to their owned bookings
      // or to their own standalone visit records.
      let scopedVisits = visits ?? [];
      if (linkedSpecialist) {
        const ownedBookingIds = new Set(
          (enrichedBookings ?? [])
            .filter((b) => b.booking_type === "specialist" && auth.profile.specialistIds.includes(b.specialist_id as string))
            .map((b) => b.id)
        );
        scopedVisits = scopedVisits.filter(
          (v) =>
            (v.booking_id && ownedBookingIds.has(v.booking_id)) ||
            v.doctor_id === auth.profile.id
        );
      }

      return NextResponse.json({
        success: true,
        patient,
        bookings: enrichedBookings,
        visits: scopedVisits,
      });
    }

    // ---- List mode: all patients (optionally filtered by search) ----

    // Linked specialists: restrict list to their allowed patient IDs only.
    if (linkedSpecialist) {
      if (allowedPatientIds!.size === 0) {
        return NextResponse.json({ success: true, patients: [] });
      }
      const allowedArray = Array.from(allowedPatientIds!);
      const { data: scopedPatients, error: scopedErr } = await supabaseAdmin
        .from("patients")
        .select("id, phone, email, name, created_at, updated_at")
        .in("id", allowedArray)
        .order("created_at", { ascending: false });
      if (scopedErr) {
        return NextResponse.json({ success: false, error: "Failed to fetch patients." }, { status: 500 });
      }
      let scopedList = scopedPatients ?? [];
      if (search) {
        const normalizedSearch = normalizePhone(search);
        const isPhoneSearch = /\d/.test(search);
        scopedList = scopedList.filter((p) => {
          const nameMatch = p.name.toLowerCase().includes(search.toLowerCase());
          const emailMatch = p.email && p.email.toLowerCase().includes(search.toLowerCase());
          const phoneMatch = isPhoneSearch && normalizePhone(p.phone).includes(normalizedSearch);
          return nameMatch || emailMatch || phoneMatch;
        });
      }
      return NextResponse.json({ success: true, patients: scopedList });
    }

    let query = supabaseAdmin
      .from("patients")
      .select("id, phone, email, name, created_at, updated_at")
      .order("created_at", { ascending: false })
      .limit(200);

    if (search) {
      // Check if search looks like a phone number (contains digits)
      const isPhoneSearch = /\d/.test(search);
      if (isPhoneSearch) {
        // For phone searches, normalize both the search term and stored numbers
        const normalizedSearch = normalizePhone(search);
        // Fetch all patients and filter client-side for phone normalization
        const { data: allPatients, error } = await supabaseAdmin
          .from("patients")
          .select("id, phone, email, name, created_at, updated_at")
          .order("created_at", { ascending: false })
          .limit(200);
        
        if (error) {
          return NextResponse.json(
            { success: false, error: "Failed to fetch patients." },
            { status: 500 }
          );
        }
        
        // Filter patients: name/email partial match OR normalized phone match
        const filtered = (allPatients ?? []).filter((p) => {
          const nameMatch = p.name.toLowerCase().includes(search.toLowerCase());
          const emailMatch = p.email && p.email.toLowerCase().includes(search.toLowerCase());
          const phoneMatch = normalizePhone(p.phone).includes(normalizedSearch);
          return nameMatch || emailMatch || phoneMatch;
        });
        
        return NextResponse.json({ success: true, patients: filtered });
      } else {
        // For non-phone searches, use database query for name/email
        query = query.or(
          `name.ilike.%${search}%,email.ilike.%${search}%`
        );
      }
    }

    const { data, error } = await query;

    if (error) {
      return NextResponse.json(
        { success: false, error: "Failed to fetch patients." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, patients: data ?? [] });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/patients
 *
 * Create a new patient manually (walk-in / admin registration).
 *
 * Body:
 *   name              (required)
 *   phone             (required)
 *   email             (optional)
 *   date_of_birth     (optional, YYYY-MM-DD)
 *   notes             (optional)
 *   identity_notes    (optional)
 *   identity_status   (optional, default "normal")
 */
export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "patients" });
  if (auth instanceof NextResponse) return auth;

  // Linked specialists must not create patients via this generic endpoint.
  // New patients for specialist walk-ins are created through /api/admin/specialist-bookings.
  if (isLinkedSpecialist(auth.profile)) {
    return NextResponse.json(
      { success: false, error: "Not permitted." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { name, phone, email, date_of_birth, notes, identity_notes, identity_status } = body;

    if (!name || typeof name !== "string" || name.trim().length < 2) {
      return NextResponse.json(
        { success: false, error: "Patient name is required (at least 2 characters)." },
        { status: 400 }
      );
    }

    if (!phone || typeof phone !== "string" || phone.trim().length < 5) {
      return NextResponse.json(
        { success: false, error: "Phone number is required (at least 5 characters)." },
        { status: 400 }
      );
    }

    const validStatuses = ["normal", "possible_duplicate", "shared_contact", "needs_review"];
    const insertPayload: Record<string, unknown> = {
      name: name.trim(),
      phone: phone.trim(),
      email: email && typeof email === "string" ? email.trim() || null : null,
      date_of_birth: date_of_birth || null,
      notes: notes && typeof notes === "string" ? notes.trim() || null : null,
      identity_notes: identity_notes && typeof identity_notes === "string" ? identity_notes.trim() || null : null,
      identity_status: identity_status && validStatuses.includes(identity_status) ? identity_status : "normal",
    };

    const { data: patient, error: insertErr } = await supabaseAdmin
      .from("patients")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insertErr) {
      return NextResponse.json(
        { success: false, error: "Failed to create patient." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, patient }, { status: 201 });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/patients
 *
 * Update patient info. Body:
 *   id                (required)
 *   name              (optional)
 *   phone             (optional)
 *   email             (optional, send null to clear)
 *   date_of_birth     (optional, send null to clear)
 *   identity_notes    (optional, send null to clear)
 */
export async function PATCH(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "patients" });
  if (auth instanceof NextResponse) return auth;

  // Linked specialists may not edit patient profiles.
  if (isLinkedSpecialist(auth.profile)) {
    return NextResponse.json(
      { success: false, error: "Not permitted." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { id } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Patient id is required." },
        { status: 400 }
      );
    }

    // Verify patient exists
    const { data: existing, error: findErr } = await supabaseAdmin
      .from("patients")
      .select("id, phone, email")
      .eq("id", id)
      .single();

    if (findErr || !existing) {
      return NextResponse.json(
        { success: false, error: "Patient not found." },
        { status: 404 }
      );
    }

    const updates: Record<string, unknown> = {};

    // Name
    if ("name" in body && body.name && typeof body.name === "string" && body.name.trim().length >= 2) {
      updates.name = body.name.trim();
    }

    // Phone — no longer unique, just validate non-empty
    if ("phone" in body && body.phone && typeof body.phone === "string") {
      const newPhone = body.phone.trim();
      if (newPhone && newPhone !== existing.phone) {
        updates.phone = newPhone;
      }
    }

    // Email — no longer unique, just update
    if ("email" in body) {
      const newEmail = body.email && typeof body.email === "string" ? body.email.trim() : null;
      if (newEmail !== (existing.email || null)) {
        updates.email = newEmail;
      }
    }

    // Date of birth
    if ("date_of_birth" in body) {
      updates.date_of_birth = body.date_of_birth || null;
    }

    // General notes
    if ("notes" in body) {
      updates.notes = body.notes || null;
    }

    // Identity notes
    if ("identity_notes" in body) {
      updates.identity_notes = body.identity_notes || null;
    }

    // Identity status
    if ("identity_status" in body) {
      const validStatuses = ["normal", "possible_duplicate", "shared_contact", "needs_review"];
      if (validStatuses.includes(body.identity_status)) {
        updates.identity_status = body.identity_status;
      }
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { success: false, error: "No fields to update." },
        { status: 400 }
      );
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from("patients")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (updateErr) {
      return NextResponse.json(
        { success: false, error: "Failed to update patient." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, patient: updated });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
