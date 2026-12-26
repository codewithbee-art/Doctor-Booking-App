import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { normalizePhone } from "@/lib/normalizePhone";
import { verifyAdmin } from "@/lib/adminAuth";

/**
 * GET /api/admin/patients/identity-search
 *
 * Searches the canonical patient directory to prevent duplicate patient creation.
 * Returns only identity-confirmation fields — no bookings, visits, or clinical notes.
 *
 * At least one meaningful criterion is required:
 *   ?phone=<value>         — exact/normalised phone match
 *   ?email=<value>         — exact email match
 *   ?patient_id=<uuid>     — direct ID lookup
 *   ?name=<value>&dob=<YYYY-MM-DD>  — name + date of birth combined
 *
 * Empty or global listing requests (no criteria) are rejected with 400.
 *
 * Access:
 *   - Requires authenticated active staff.
 *   - Linked specialists are allowed (for the specialist walk-in workflow).
 *   - Owner and unlinked authorised staff have full access.
 *
 * Results are capped at 10 records.
 * Response fields per patient:
 *   id, full_name, date_of_birth, masked_phone, masked_email
 */
export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = request.nextUrl;
  const phone     = searchParams.get("phone")?.trim() || "";
  const email     = searchParams.get("email")?.trim().toLowerCase() || "";
  const patientId = searchParams.get("patient_id")?.trim() || "";
  const name      = searchParams.get("name")?.trim() || "";
  const dob       = searchParams.get("dob")?.trim() || "";

  // Require at least one meaningful criterion.
  const hasPhone     = phone.length >= 5;
  const hasEmail     = email.length >= 5;
  const hasId        = patientId.length > 0;
  const hasNameDob   = name.length >= 2 && dob.length === 10;

  if (!hasPhone && !hasEmail && !hasId && !hasNameDob) {
    return NextResponse.json(
      { success: false, error: "At least one search criterion is required: phone, email, patient_id, or name+dob." },
      { status: 400 }
    );
  }

  const RESULT_LIMIT = 10;

  try {
    let candidates: { id: string; name: string; phone: string; email: string | null; date_of_birth: string | null }[] = [];

    // ---- Direct ID lookup ----
    if (hasId) {
      const { data } = await supabaseAdmin
        .from("patients")
        .select("id, name, phone, email, date_of_birth")
        .eq("id", patientId)
        .limit(1);
      candidates = data ?? [];
    }

    // ---- Phone lookup (exact + normalised) ----
    if (candidates.length === 0 && hasPhone) {
      const normalised = normalizePhone(phone);

      const { data: exact } = await supabaseAdmin
        .from("patients")
        .select("id, name, phone, email, date_of_birth")
        .eq("phone", phone)
        .limit(RESULT_LIMIT);

      if (exact && exact.length > 0) {
        candidates = exact;
      } else {
        // Fall back to normalised match against a bounded sample.
        const { data: sample } = await supabaseAdmin
          .from("patients")
          .select("id, name, phone, email, date_of_birth")
          .limit(500);
        candidates = (sample ?? []).filter(
          (p) => normalizePhone(p.phone) === normalised
        ).slice(0, RESULT_LIMIT);
      }
    }

    // ---- Email lookup ----
    if (candidates.length === 0 && hasEmail) {
      const { data } = await supabaseAdmin
        .from("patients")
        .select("id, name, phone, email, date_of_birth")
        .ilike("email", email)
        .limit(RESULT_LIMIT);
      candidates = data ?? [];
    }

    // ---- Name + DOB lookup ----
    if (candidates.length === 0 && hasNameDob) {
      const { data } = await supabaseAdmin
        .from("patients")
        .select("id, name, phone, email, date_of_birth")
        .eq("date_of_birth", dob)
        .ilike("name", `%${name}%`)
        .limit(RESULT_LIMIT);
      candidates = data ?? [];
    }

    // ---- Mask sensitive fields ----
    const masked = candidates.slice(0, RESULT_LIMIT).map((p) => ({
      id: p.id,
      full_name: p.name,
      date_of_birth: p.date_of_birth ?? null,
      masked_phone: maskPhone(p.phone),
      masked_email: p.email ? maskEmail(p.email) : null,
    }));

    return NextResponse.json({ success: true, patients: masked });
  } catch {
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}

/* ---- Masking helpers ---- */

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 4) return "****";
  return digits.slice(0, 2) + "*".repeat(digits.length - 4) + digits.slice(-2);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "****";
  const visibleLocal = local.length <= 2 ? local[0] + "*" : local.slice(0, 2) + "*".repeat(Math.min(local.length - 2, 4));
  const domainParts = domain.split(".");
  const maskedDomain = domainParts[0].slice(0, 1) + "***" + "." + domainParts.slice(1).join(".");
  return `${visibleLocal}@${maskedDomain}`;
}
