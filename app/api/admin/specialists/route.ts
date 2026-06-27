import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { verifyAdmin, isLinkedSpecialist } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

/**
 * GET /api/admin/specialists
 *
 * Returns all visiting specialists (active and inactive), ordered by visit_date_ad desc.
 */
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "specialists" });
  if (auth instanceof NextResponse) return auth;

  const linkedSpecialist = isLinkedSpecialist(auth.profile);

  try {
    let query = supabaseAdmin
      .from("visiting_specialists")
      .select("*")
      .order("visit_date_ad", { ascending: false });

    if (linkedSpecialist) {
      query = query.in("id", auth.profile.specialistIds);
    }

    const { data, error } = await query;

    if (error) {
      console.error("[admin/specialists GET]", error);
      return NextResponse.json(
        { success: false, error: "Failed to fetch specialists.", detail: error.message, code: error.code },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, specialists: data ?? [] });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/specialists
 *
 * Create a new specialist visit.
 */
export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "specialists" });
  if (auth instanceof NextResponse) return auth;

  // Specialist visit creation is owner-only to avoid ambiguous assignment.
  if (auth.profile.role !== "owner") {
    return NextResponse.json(
      { success: false, error: "Not permitted." },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const {
      specialist_name,
      specialization,
      treatment_type,
      visit_date_bs,
      visit_date_ad,
      available_from,
      available_to,
      consultation_fee,
      staff_profile_id,
    } = body;

    const isOwner = auth.profile.role === "owner";

    if ("staff_profile_id" in body && !isOwner) {
      return NextResponse.json(
        { success: false, error: "Only the owner can link a staff account to a specialist visit." },
        { status: 403 }
      );
    }

    let resolvedStaffProfileId: string | null = null;
    if (isOwner && "staff_profile_id" in body) {
      if (staff_profile_id === null || staff_profile_id === "" || staff_profile_id === undefined) {
        resolvedStaffProfileId = null;
      } else if (isValidUuid(staff_profile_id)) {
        const { data: targetStaff } = await supabaseAdmin
          .from("staff_profiles")
          .select("id, role, is_active")
          .eq("id", staff_profile_id)
          .single();
        if (!targetStaff) {
          return NextResponse.json(
            { success: false, error: "Staff account not found." },
            { status: 400 }
          );
        }
        if (!targetStaff.is_active) {
          return NextResponse.json(
            { success: false, error: "Staff account is inactive." },
            { status: 400 }
          );
        }
        if (targetStaff.role === "owner") {
          return NextResponse.json(
            { success: false, error: "Cannot link an owner account to a specialist visit." },
            { status: 400 }
          );
        }
        resolvedStaffProfileId = staff_profile_id;
      } else {
        return NextResponse.json(
          { success: false, error: "Invalid staff account ID." },
          { status: 400 }
        );
      }
    }

    if (!specialist_name || typeof specialist_name !== "string" || specialist_name.trim().length < 2) {
      return NextResponse.json(
        { success: false, error: "Specialist name is required (at least 2 characters)." },
        { status: 400 }
      );
    }
    if (!specialization || typeof specialization !== "string") {
      return NextResponse.json(
        { success: false, error: "Specialization is required." },
        { status: 400 }
      );
    }
    if (!treatment_type || typeof treatment_type !== "string") {
      return NextResponse.json(
        { success: false, error: "Treatment type is required." },
        { status: 400 }
      );
    }
    if (!visit_date_ad || !/^\d{4}-\d{2}-\d{2}$/.test(visit_date_ad)) {
      return NextResponse.json(
        { success: false, error: "Valid visit date (AD) is required (YYYY-MM-DD)." },
        { status: 400 }
      );
    }
    if (!available_from || !available_to) {
      return NextResponse.json(
        { success: false, error: "Available from/to times are required." },
        { status: 400 }
      );
    }

    const optionalText = (key: string) => key in body ? (body[key] ? String(body[key]).trim() : null) : undefined;

    const insertData: Record<string, unknown> = {
      specialist_name: specialist_name.trim(),
      specialization: specialization.trim(),
      treatment_type: treatment_type.trim(),
      visit_date_bs: visit_date_bs || "",
      visit_date_ad,
      available_from,
      available_to,
      consultation_fee: consultation_fee != null ? Number(consultation_fee) : null,
      is_active: true,
      staff_profile_id: resolvedStaffProfileId,
    };

    const textFields = ["bio", "qualifications", "experience", "work_history", "treatment_areas", "profile_image_url", "visit_location", "public_note", "preparation_note", "languages", "license_number"];
    for (const f of textFields) {
      const v = optionalText(f);
      if (v !== undefined) insertData[f] = v;
    }
    if ("gender" in body) {
      const g = body.gender;
      insertData.gender = g && ["male", "female", "other"].includes(g) ? g : null;
    }
    if ("consultation_mode" in body) {
      const cm = body.consultation_mode;
      insertData.consultation_mode = cm && ["in_person", "online", "both"].includes(cm) ? cm : null;
    }
    if ("display_order" in body) {
      insertData.display_order = Number(body.display_order) || 0;
    }
    if ("slot_duration_minutes" in body) {
      const sd = Number(body.slot_duration_minutes);
      insertData.slot_duration_minutes = sd > 0 ? sd : 30;
    }
    if ("max_patients" in body) {
      const mp = Number(body.max_patients);
      insertData.max_patients = mp > 0 ? mp : null;
    }

    const { data, error } = await supabaseAdmin
      .from("visiting_specialists")
      .insert(insertData)
      .select("*")
      .single();

    if (error) {
      console.error("[admin/specialists POST]", error);
      return NextResponse.json(
        { success: false, error: "Failed to create specialist visit.", detail: error.message, code: error.code },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, specialist: data });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/specialists
 *
 * Update an existing specialist visit.
 * Body must include { id, ...fields_to_update }
 */
export async function PATCH(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "specialists" });
  if (auth instanceof NextResponse) return auth;

  const linkedSpecialist = isLinkedSpecialist(auth.profile);

  try {
    const body = await request.json();
    const { id } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Specialist visit id is required." },
        { status: 400 }
      );
    }

    // Linked specialists may only edit their own specialist visits.
    if (linkedSpecialist && !auth.profile.specialistIds.includes(id)) {
      return NextResponse.json({ success: false, error: "Not found." }, { status: 404 });
    }

    const isOwner = auth.profile.role === "owner";

    if ("staff_profile_id" in body && !isOwner) {
      return NextResponse.json(
        { success: false, error: "Only the owner can link or unlink a staff account from a specialist visit." },
        { status: 403 }
      );
    }

    const updates: Record<string, unknown> = {};

    if (isOwner && "staff_profile_id" in body) {
      const { staff_profile_id } = body;
      if (staff_profile_id === null || staff_profile_id === "" || staff_profile_id === undefined) {
        updates.staff_profile_id = null;
      } else if (isValidUuid(staff_profile_id)) {
        const { data: targetStaff } = await supabaseAdmin
          .from("staff_profiles")
          .select("id, role, is_active")
          .eq("id", staff_profile_id)
          .single();
        if (!targetStaff) {
          return NextResponse.json(
            { success: false, error: "Staff account not found." },
            { status: 400 }
          );
        }
        if (!targetStaff.is_active) {
          return NextResponse.json(
            { success: false, error: "Staff account is inactive." },
            { status: 400 }
          );
        }
        if (targetStaff.role === "owner") {
          return NextResponse.json(
            { success: false, error: "Cannot link an owner account to a specialist visit." },
            { status: 400 }
          );
        }
        updates.staff_profile_id = staff_profile_id;
      } else {
        return NextResponse.json(
          { success: false, error: "Invalid staff account ID." },
          { status: 400 }
        );
      }
    }

    if ("specialist_name" in body && body.specialist_name) {
      updates.specialist_name = String(body.specialist_name).trim();
    }
    if ("specialization" in body && body.specialization) {
      updates.specialization = String(body.specialization).trim();
    }
    if ("treatment_type" in body && body.treatment_type) {
      updates.treatment_type = String(body.treatment_type).trim();
    }
    if ("visit_date_ad" in body && body.visit_date_ad) {
      updates.visit_date_ad = body.visit_date_ad;
    }
    if ("visit_date_bs" in body) {
      updates.visit_date_bs = body.visit_date_bs || "";
    }
    if ("available_from" in body && body.available_from) {
      updates.available_from = body.available_from;
    }
    if ("available_to" in body && body.available_to) {
      updates.available_to = body.available_to;
    }
    if ("consultation_fee" in body) {
      updates.consultation_fee = body.consultation_fee != null ? Number(body.consultation_fee) : null;
    }
    if ("is_active" in body && typeof body.is_active === "boolean") {
      updates.is_active = body.is_active;
    }

    const textFields = ["bio", "qualifications", "experience", "work_history", "treatment_areas", "profile_image_url", "visit_location", "public_note", "preparation_note", "languages", "license_number"];
    for (const f of textFields) {
      if (f in body) {
        updates[f] = body[f] ? String(body[f]).trim() : null;
      }
    }
    if ("gender" in body) {
      const g = body.gender;
      updates.gender = g && ["male", "female", "other"].includes(g) ? g : null;
    }
    if ("consultation_mode" in body) {
      const cm = body.consultation_mode;
      updates.consultation_mode = cm && ["in_person", "online", "both"].includes(cm) ? cm : null;
    }
    if ("display_order" in body) {
      updates.display_order = Number(body.display_order) || 0;
    }
    if ("slot_duration_minutes" in body) {
      const sd = Number(body.slot_duration_minutes);
      updates.slot_duration_minutes = sd > 0 ? sd : 30;
    }
    if ("max_patients" in body) {
      const mp = Number(body.max_patients);
      updates.max_patients = mp > 0 ? mp : null;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { success: false, error: "No fields to update." },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("visiting_specialists")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      console.error("[admin/specialists PATCH]", error);
      return NextResponse.json(
        { success: false, error: "Failed to update specialist visit.", detail: error.message, code: error.code },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, specialist: data });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/admin/specialists
 *
 * Delete a specialist visit. Only deletes if there are no linked bookings.
 * Body: { id }
 */
export async function DELETE(request: NextRequest) {
  const auth = await verifyAdmin(request, { requiredPermission: "specialists" });
  if (auth instanceof NextResponse) return auth;

  // Deletion is owner-only to avoid a linked specialist removing another visit or clinic data.
  if (auth.profile.role !== "owner") {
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
        { success: false, error: "Specialist visit id is required." },
        { status: 400 }
      );
    }

    // Check if any bookings reference this specialist
    const { data: linkedBookings } = await supabaseAdmin
      .from("bookings")
      .select("id")
      .eq("specialist_id", id)
      .limit(1);

    if (linkedBookings && linkedBookings.length > 0) {
      return NextResponse.json(
        { success: false, error: "Cannot delete: this specialist visit has linked bookings. Deactivate instead." },
        { status: 409 }
      );
    }

    const { error } = await supabaseAdmin
      .from("visiting_specialists")
      .delete()
      .eq("id", id);

    if (error) {
      console.error("[admin/specialists DELETE]", error);
      return NextResponse.json(
        { success: false, error: "Failed to delete specialist visit.", detail: error.message, code: error.code },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
