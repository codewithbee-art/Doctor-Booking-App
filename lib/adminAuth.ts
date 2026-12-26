import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { StaffProfileWithSpecialistIds, StaffRole } from "@/types/database";
import { hasPermission, type PermissionKey } from "@/lib/permissions";

/* ------------------------------------------------------------------ */
/*  Shared admin API authentication helper                             */
/*  Phase 14A: Admin API Authentication Lockdown                       */
/*  Phase 14B: Extended with permission-based checks                   */
/* ------------------------------------------------------------------ */

export interface AdminAuthResult {
  userId: string;
  profile: StaffProfileWithSpecialistIds;
}

/**
 * Verify the incoming request is from an authenticated, active staff member.
 *
 * Usage in API routes:
 *   const auth = await verifyAdmin(request);
 *   if (auth instanceof NextResponse) return auth;
 *   // auth.userId, auth.profile available
 *
 * @param request  — the incoming Request object
 * @param options  — optional config
 *   allowedRoles: restrict to specific roles
 *   requiredPermission: require a specific permission key (owner always passes)
 */
export async function verifyAdmin(
  request: Request,
  options?: { allowedRoles?: StaffRole[]; requiredPermission?: PermissionKey }
): Promise<AdminAuthResult | NextResponse> {
  try {
    // 1. Extract Bearer token
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401 }
      );
    }

    // 2. Verify token with Supabase Auth
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired session." },
        { status: 401 }
      );
    }

    // 3. Load staff profile (including permissions)
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("staff_profiles")
      .select("id, auth_user_id, full_name, email, role, phone, is_active, permissions")
      .eq("auth_user_id", user.id)
      .single();

    if (profileError || !profile) {
      return NextResponse.json(
        { success: false, error: "Access denied." },
        { status: 403 }
      );
    }

    // 4. Check active status
    if (!profile.is_active) {
      return NextResponse.json(
        { success: false, error: "Account is inactive." },
        { status: 403 }
      );
    }

    // 5. Check allowed roles if specified
    if (options?.allowedRoles && options.allowedRoles.length > 0) {
      if (!options.allowedRoles.includes(profile.role as StaffRole)) {
        return NextResponse.json(
          { success: false, error: "Insufficient permissions." },
          { status: 403 }
        );
      }
    }

    // 6. Check required permission if specified (owner always passes)
    if (options?.requiredPermission) {
      if (!hasPermission(profile, options.requiredPermission)) {
        return NextResponse.json(
          { success: false, error: "Insufficient permissions." },
          { status: 403 }
        );
      }
    }

    // 7. Derive all specialist visit IDs linked to this staff profile
    //    Includes inactive/historical visits so ownership scope is never lost.
    let specialistIds: string[] = [];
    try {
      const { data: linkedVisits, error: visitsError } = await supabaseAdmin
        .from("visiting_specialists")
        .select("id")
        .eq("staff_profile_id", profile.id);

      if (!visitsError) {
        specialistIds = (linkedVisits ?? []).map((v) => v.id);
      }
    } catch (err) {
      console.error("[verifyAdmin] failed to derive specialistIds:", err);
    }

    // 8. Return authenticated result
    return {
      userId: user.id,
      profile: { ...(profile as AdminAuthResult["profile"]), specialistIds },
    };
  } catch {
    return NextResponse.json(
      { success: false, error: "Authentication failed." },
      { status: 401 }
    );
  }
}

/* ------------------------------------------------------------------ */
/*  Phase 14C: Specialist ownership helpers                            */
/* ------------------------------------------------------------------ */

/**
 * Returns true when the authenticated user is a non-owner staff member
 * who is linked to at least one specialist visit.
 *
 * Owner is NEVER considered a linked specialist — they bypass all
 * ownership scoping.
 */
export function isLinkedSpecialist(profile: AdminAuthResult["profile"]): boolean {
  return profile.role !== "owner" && profile.specialistIds.length > 0;
}

/**
 * Returns true when a booking is within the linked specialist's ownership
 * scope: it must be a specialist booking whose specialist_id is in the
 * authenticated profile's specialistIds.
 *
 * Never call this for owners — they bypass scoping entirely.
 */
export function specialistOwnsBooking(
  profile: AdminAuthResult["profile"],
  booking: { booking_type: string; specialist_id: string | null }
): boolean {
  if (booking.booking_type !== "specialist" || !booking.specialist_id) return false;
  return profile.specialistIds.includes(booking.specialist_id);
}
