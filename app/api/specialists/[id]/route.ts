import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

/**
 * GET /api/specialists/[id]
 *
 * Returns a single active specialist by ID.
 * Explicit field allowlist — internal fields (staff_profile_id,
 * slot_duration_minutes, max_patients, display_order, is_active,
 * created_at, updated_at) are intentionally excluded.
 */
export async function GET(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { id } = params;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Specialist ID is required." },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("visiting_specialists")
      .select(
        "id, specialist_name, specialization, treatment_type, " +
        "visit_date_bs, visit_date_ad, available_from, available_to, " +
        "consultation_fee, bio, qualifications, experience, work_history, " +
        "treatment_areas, profile_image_url, visit_location, public_note, " +
        "preparation_note, languages, gender, license_number, consultation_mode"
      )
      .eq("id", id)
      .eq("is_active", true)
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: "Specialist not found." },
        { status: 404 }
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
