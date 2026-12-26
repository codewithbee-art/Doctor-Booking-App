# Phase 3 — Authentication, Permissions, RLS & Payment Review Report

**Branch:** `phase-14c-specialist-access`
**Inspection type:** Static code inspection + runtime testing. No code or data changes made during audit.
**Last reconciled:** Phase 3 completion (receipt freshness fix, paid_at cleanup, completed-booking payment editing).

---

## 1. Supabase Client Inventory

Four distinct clients are in use. Three are module-level singletons in `lib/`; one is route-local.

| Client | File | Key Used | RLS | Session | Use |
|--------|------|----------|-----|---------|-----|
| Browser | `lib/supabase.ts` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Enforced | Persisted in browser | Login, client-side auth |
| Server anon | `lib/supabaseServer.ts` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Enforced | `autoRefreshToken: false`, `persistSession: false` | **Currently unused — dead code** |
| Admin (service role) | `lib/supabaseAdmin.ts` | `SUPABASE_SERVICE_ROLE_KEY` | **Bypassed** | `autoRefreshToken: false`, `persistSession: false` | All API route data access |
| Receipt (service role) | local in `app/api/receipt/route.ts` | `SUPABASE_SERVICE_ROLE_KEY` | **Bypassed** | `autoRefreshToken: false`, `persistSession: false` | Receipt DB reads only; forces `cache: "no-store"` on every fetch |

**Environment variables:**
- `NEXT_PUBLIC_SUPABASE_URL` — public, exposed to browser. Used by all clients.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — public, exposed to browser. Used by browser and server-anon clients.
- `SUPABASE_SERVICE_ROLE_KEY` — **server-only, not prefixed NEXT_PUBLIC_**. Used only by `supabaseAdmin.ts` and the local receipt client. Never imported into client components.

**Notes:**
- `lib/supabaseServer.ts` defines `createServerClient()` but is not imported anywhere in the application. It is dead code and can be removed in a future cleanup.
- No `import` of `supabaseAdmin` was found in any client component or page file. All `supabaseAdmin` usages are exclusively in `app/api/**` route handlers and `lib/adminAuth.ts`.

---

## 2. Login / Session Flow

### 2a. Login

```
User submits form
  → app/admin/login/page.tsx
    → supabase.auth.signInWithPassword({ email, password })
      → Supabase stores JWT access token + refresh token in browser localStorage/cookies
      → router.replace("/admin/dashboard")
```

`lib/supabase.ts` uses the browser client with session persistence enabled (`autoRefreshToken: true`, `persistSession: true` by default in browser mode). Supabase automatically refreshes the access token before expiry. There is no explicit cookie or localStorage manipulation in application code.

### 2b. Token Attachment (Client → API)

`lib/adminFetch.ts` is the `fetch` wrapper used by all admin pages:
1. Calls `supabase.getSession()` to read the current session from the browser store.
2. Attaches the access token as `Authorization: Bearer <token>` on every request.
3. If no session exists, the request proceeds without a token (and `verifyAdmin` will return 401).

### 2c. Staff Profile Hydration (Client)

`lib/useStaffProfile.ts` React hook:
1. Calls `supabase.getSession()` to get the current session.
2. Fetches `GET /api/admin/staff/me` with the Bearer token.
3. The `/api/admin/staff/me` route (see Section 2e) validates the JWT, loads the profile, and derives `specialistIds`.
4. The hook exposes `{ loading, profile, noSession, inactive, ready, hasRole, hasPermission }`.

### 2d. Logout

Logout is implemented via `supabase.auth.signOut()` in three places:
- `components/AdminSidebar.tsx` — called when staff clicks the logout button in the sidebar.
- `app/admin/dashboard/LogoutButton.tsx` — standalone logout button.
- `components/AdminInactive.tsx` — called when inactive staff choose to sign out.

Supabase `signOut()` clears the browser session. Note: this does not server-side revoke the JWT; the token remains valid until natural expiry on Supabase Auth's side (see SEC-001).

### 2e. `/api/admin/staff/me` — Special Handling

This route performs its own auth check instead of calling `verifyAdmin()`:
1. Extracts the Bearer token. If missing → 401.
2. Calls `supabaseAdmin.auth.getUser(token)` to verify the JWT. If invalid → 401.
3. Queries `staff_profiles` by `auth_user_id`. If not found → returns `{ success: true, profile: null }` (not an error).
4. Does **not** check `is_active`. An inactive profile is returned with `is_active: false`.
5. Derives `specialistIds` from `visiting_specialists` and attaches them to the profile.
6. Returns `{ success: true, profile }`.

This design is intentional: the frontend uses the returned `is_active: false` flag to render the `<AdminInactive />` state rather than treating an inactive account as an auth failure.

---

## 3. Server-Side Authorization — `verifyAdmin()`

**Location:** `lib/adminAuth.ts`

**Full signature:**
```ts
async function verifyAdmin(
  request: Request,
  options?: { allowedRoles?: StaffRole[]; requiredPermission?: PermissionKey }
): Promise<AdminAuthResult | NextResponse>
```

**Execution path (step by step):**

1. Extract `Authorization: Bearer <token>` header. If missing → return `401 Unauthorized`.
2. Call `supabaseAdmin.auth.getUser(token)` to verify the JWT against Supabase Auth. If invalid/expired → return `401 Unauthorized`.
3. Query `staff_profiles` by `auth_user_id = user.id`. If no profile found → return **`403 Access denied`** (not 401).
4. Check `profile.is_active`. If `false` → return `403 "Account is inactive."`.
5. Check `allowedRoles` (if provided). If `profile.role` is not in the list → return `403 Forbidden`. **Owner is not exempt from this check** — if an owner's role is not in the provided list, the check will reject it. In practice, `allowedRoles` is only ever used as `["owner"]` in this codebase (to gate owner-only routes), which owners always satisfy.
6. Check `requiredPermission` (if provided) via `hasPermission(profile, key)`. **Owner always passes** — `hasPermission()` returns `true` for `profile.role === 'owner'` unconditionally. Non-owners require `profile.permissions[key] === true`.
7. Query `visiting_specialists` where `staff_profile_id = profile.id`. Attach resulting IDs as `profile.specialistIds`.
8. Return `AdminAuthResult { userId, profile }`.

**Owner bypass precision:**
- Owner bypass applies **only** to the `requiredPermission` check (step 6) via `hasPermission()`.
- Owner does **not** automatically bypass `allowedRoles` (step 5); they pass it only if their role is included in the list.
- In practice, no admin route restricts the owner role via `allowedRoles`, so owners have functional access to all routes. However, the bypass mechanism is narrower than a blanket "skip all checks."

**Helper functions in `adminAuth.ts`:**
- `isLinkedSpecialist(profile)` — returns `true` if `role !== 'owner'` AND `specialistIds.length > 0`.
- `specialistOwnsBooking(profile, booking)` — returns `true` if `booking.booking_type === 'specialist'` AND `booking.specialist_id IN profile.specialistIds`.

---

## 4. Route Protection Matrix

### 4a. Public Routes (no authentication required)

| Route | Method | Client Used | Data Restrictions |
|-------|--------|-------------|-------------------|
| `/api/blog` | GET | `supabaseAdmin` | `status = 'published'` filter |
| `/api/blog/[slug]` | GET | `supabaseAdmin` | `status = 'published'` + active slug |
| `/api/products` | GET | `supabaseAdmin` | `is_active = true`, `is_hidden = false` |
| `/api/products/[slug]` | GET | `supabaseAdmin` | `is_active = true` |
| `/api/slots` | GET | `supabaseAdmin` | `is_booked = false`, `is_blocked = false` |
| `/api/specialists` | GET | `supabaseAdmin` | `is_active = true` |
| `/api/specialists/[id]` | GET | `supabaseAdmin` | `is_active = true` |
| `/api/specialists/[id]/slots` | GET | `supabaseAdmin` | Capacity enforcement, no blocked |
| `/api/specialists/[id]/book` | POST | `supabaseAdmin` | Creates specialist booking |
| `/api/health/supabase` | GET | `supabaseAdmin` | `available_slots LIMIT 1` |
| `/api/receipt` | GET | `receiptSupabase` (route-local) | Token-based; public-safe fields only; no clinical data |
| `/api/orders` | POST | `supabaseAdmin` | Public ecommerce order creation |

### 4b. Admin Routes — Protected by `verifyAdmin()`

| Route | Method | Permission Required | Specialist Scoping |
|-------|--------|--------------------|--------------------|
| `/api/bookings` | GET | `bookings` | Yes — filtered to owned specialist bookings |
| `/api/bookings` | POST | `bookings` | No — creates any booking |
| `/api/bookings/[id]` | GET | `bookings` | Yes — 404 if not owned |
| `/api/bookings/[id]` | PATCH | `bookings` | Yes — 404 if not owned |
| `/api/admin/bookings/[id]/checkup` | GET | `bookings` | Yes — 404 if not owned |
| `/api/admin/bookings/[id]/checkup` | POST | `bookings` | Yes — doctor_id forced to self |
| `/api/admin/bookings/[id]/link` | PATCH | `bookings` | Yes — 404 if not owned |
| `/api/admin/patients` | GET | `patients` | Yes — restricted to owned patient set |
| `/api/admin/patients` | POST | `patients` | Blocked (403) for linked specialists |
| `/api/admin/patients` | PATCH | `patients` | Blocked (403) for linked specialists |
| `/api/admin/patients/identity-search` | GET | **None — any active staff** | No restriction |
| `/api/admin/patients/merge` | POST | `patients` | Blocked (403) for linked specialists |
| `/api/admin/patients/visits` | POST | `patient_visits` | Yes — patient must be in owned scope |
| `/api/admin/patients/visits` | PATCH | `patient_visits` | Yes — booking must be in owned scope |
| `/api/admin/specialist-bookings` | GET | `specialist_bookings` | Yes — clamped to owned specialistIds |
| `/api/admin/specialist-bookings` | POST | `specialist_bookings` | Yes — 404 if specialist not owned |
| `/api/admin/specialists` | GET | `specialists` | Yes — filtered to owned |
| `/api/admin/specialists` | POST | `specialists` | **Owner role only** (beyond permission) |
| `/api/admin/specialists` | PATCH | `specialists` | Yes — 404 if not owned; `staff_profile_id` change owner only |
| `/api/admin/specialists` | DELETE | `specialists` | **Owner role only** |
| `/api/admin/specialists/upload-image` | POST | `specialists` | No scoping |
| `/api/admin/staff` | GET/POST/PATCH | **`owner` role required** | N/A |
| `/api/admin/staff/password` | POST | **`owner` role required** | N/A |
| `/api/admin/orders` | GET | `orders` | None |
| `/api/admin/orders` | PATCH | `orders` | None |
| `/api/admin/orders/[id]` | GET | `orders` | None |
| `/api/admin/products` | GET/POST/PATCH/DELETE | `shop` | None |
| `/api/admin/products/upload-image` | POST | `shop` | None |
| `/api/admin/blog` | GET/POST/PATCH/DELETE | `blog` | None |
| `/api/admin/blog/[id]` | GET | `blog` | None |
| `/api/admin/blog/upload-image` | POST | `blog` | None |
| `/api/admin/payment-methods` | GET/POST/PATCH/DELETE | `payment_methods` | None |
| `/api/admin/payment-methods/upload-qr` | POST | `payment_methods` | None |
| `/api/admin/slots` | GET/PATCH/POST | `availability` | None |
| `/api/admin/slots/generate` | POST | `availability` | None |
| `/api/admin/shop/analytics` | GET | `shop_analytics` | None |

**Note on `/api/admin/staff/me`:** This route validates the JWT but does **not** call `verifyAdmin()`. It is not listed above because it has its own lighter auth path (see Section 2e). It is not an unprotected endpoint.

---

## 5. Admin Frontend Protection

All admin pages under `app/admin/**` are **`"use client"` components**. There is **no Next.js middleware** and no server-side page guard. Protection is entirely client-side via the `useStaffProfile()` hook.

**Universal pattern across all protected pages:**
```
useEffect → if (staffLoading) return
          → if (noSession)  router.replace("/admin/login")
          → if (inactive)   render <AdminInactive />
          → if (!permission/role) render <AdminAccessDenied />
```

| Page | URL | Extra Guard |
|------|-----|-------------|
| Login | `/admin/login` | None — public |
| Dashboard | `/admin/dashboard` | `!hasPermission("bookings")` → AccessDenied; linked specialist → redirect to `/admin/specialist-bookings` |
| Settings | `/admin/settings` | No permitted tabs → AccessDenied; tabs filtered by permission |
| Staff | `/admin/staff` | `!hasRole("owner")` → AccessDenied |
| Availability | `/admin/availability` | Standard pattern |
| Patients | `/admin/patients` | Standard pattern |
| Orders | `/admin/orders` | Standard pattern |
| Shop | `/admin/shop` | Standard pattern |
| Shop Analytics | `/admin/shop/analytics` | Standard pattern |
| Blog | `/admin/blog` | Standard pattern |
| Specialists | `/admin/specialists` | Standard pattern |
| Specialist Bookings | `/admin/specialist-bookings` | Standard pattern |

**Admin Layout** (`app/admin/layout.tsx`): Uses `useStaffProfile()` to conditionally render `<AdminSidebar>` (hidden on `/admin/login`). Does NOT itself redirect — individual pages are responsible for auth redirects. The layout renders a shell even before auth resolves.

---

## 6. Roles and Permissions Matrix

### Role Templates (from `lib/permissions.ts`)

| Permission Key | owner | doctor | receptionist | inventory_manager | content_editor |
|----------------|-------|--------|--------------|-------------------|----------------|
| `bookings` | ✓ | ✓ | ✓ | — | — |
| `specialist_bookings` | ✓ | ✓ | ✓ | — | — |
| `patients` | ✓ | ✓ | ✓ | — | — |
| `patient_visits` | ✓ | ✓ | — | — | — |
| `specialists` | ✓ | — | — | — | ✓ |
| `availability` | ✓ | ✓ | ✓ | — | — |
| `shop` | ✓ | — | — | ✓ | — |
| `orders` | ✓ | — | ✓ | ✓ | — |
| `blog` | ✓ | — | — | — | ✓ |
| `payment_methods` | ✓ | — | — | — | — |
| `shop_analytics` | ✓ | — | — | ✓ | — |
| `settings_clinic_info` | ✓ | — | — | — | — |
| `settings_notifications` | ✓ | — | — | — | — |
| `settings_shop` | ✓ | — | — | — | — |
| `settings_seo` | ✓ | — | — | — | — |
| `settings_email` | ✓ (owner-only) | — | — | — | — |
| `settings_security` | ✓ (owner-only) | — | — | — | — |
| `settings_system` | ✓ (owner-only) | — | — | — | — |
| `staff` | ✓ (owner-only) | — | — | — | — |

**Owner-only keys** (`OWNER_ONLY_KEYS` in `lib/permissions.ts`): `staff`, `settings_email`, `settings_security`, `settings_system`.
These four keys are **always forced to `false` for non-owner roles** at write-time via `enforceOwnerOnly()`.

Note: `settings_clinic_info`, `settings_notifications`, `settings_shop`, and `settings_seo` are **not** in `OWNER_ONLY_KEYS` — they are regular permission keys that happen to be settings-related and can be granted to non-owner staff.

Permissions are stored as a JSON object on the `staff_profiles.permissions` column and loaded fresh on every `verifyAdmin()` call.

---

## 7. Specialist Scoping Flow

**Step 1 — Discovery (in `verifyAdmin`):**
After loading the staff profile, a query is issued:
```sql
SELECT id FROM visiting_specialists WHERE staff_profile_id = <profile.id>
```
The resulting IDs are attached to `profile.specialistIds`. Historical/inactive specialist visits are included so ownership scope is never lost.

**Step 2 — Classification:**
`isLinkedSpecialist(profile)` → `profile.role !== 'owner' && profile.specialistIds.length > 0`

**Step 3 — Scoped enforcement (per route):**

| Domain | Enforcement |
|--------|-------------|
| Bookings list | `WHERE specialist_id IN specialistIds AND booking_type='specialist'` |
| Booking detail/update/reschedule | `specialistOwnsBooking()` check → 404 if not owned |
| Checkup (visit on booking) | `specialistOwnsBooking()` → 404; doctor_id **forced** to `auth.profile.id` |
| Patients list | Only patients with a booking linked to `specialistIds` |
| Patient detail | Must be in `allowedPatientIds` set |
| Patient visits | Patient in scope AND booking in scope (if booking-linked) |
| Patient create | Blocked (403) |
| Patient edit | Blocked (403) |
| Patient merge/duplicate | Blocked (403/404) |
| Specialist-bookings view | `WHERE specialist_id IN specialistIds` |
| Walk-in booking create | `specialist_id` must be in `specialistIds` → 404 otherwise |
| Specialists list/edit | Clamped to `specialistIds` |
| Specialists create/delete | Owner role required beyond permission |

**Completed bookings:** `PATCH /api/bookings/[id]` applies `specialistOwnsBooking()` on every request regardless of the booking's clinical `status`. Completed specialist bookings remain within scope enforcement. Payment-only PATCH requests on completed bookings are therefore also scope-protected.

**Unlinked permitted staff:** Staff with `bookings` permission but no linked specialist (`specialistIds = []`) are not classified as linked specialists and retain clinic-wide visibility, as before Phase 14C.

**Important detail:** `isLinkedSpecialist` returns `false` for `owner` accounts even if an owner is also linked to a specialist. Owners always see everything.

---

## 8. Inactive User Behavior

### API Layer (enforced)
`verifyAdmin()` checks `profile.is_active` immediately after loading the profile. If false → `403 "Account is inactive."`. No further code executes.

This means all protected API routes become inaccessible instantly for deactivated staff.

### Frontend Layer
`useStaffProfile()` sets `inactive: true` when `profile.is_active === false`. Pages render `<AdminInactive />` component, blocking all UI interaction. The inactive component itself calls `supabase.auth.signOut()` when the user dismisses or logs out.

### Exception: `/api/admin/staff/me`
This route does not call `verifyAdmin()`. It returns the staff profile including `is_active: false` without blocking. This is intentional — the frontend uses the `is_active` field to render the inactive-account state rather than getting a generic error response.

### Session Token Behavior
Supabase Auth sessions are **not revoked** when `is_active` is set to false. The JWT access token remains valid until its natural expiry (typically 1 hour). During that window:
- All `verifyAdmin()` routes correctly reject the user (403)
- Public routes remain accessible (by design — they have no user-specific data)
- The Supabase Auth admin panel would need to be used to explicitly invalidate the token

---

## 9. Receipt Security

### 9a. Receipt IDOR — RESOLVED

**Original finding (HIGH):** Receipts were accessible using database booking/order UUIDs as public credentials — a direct object reference vulnerability.

**Resolution:** Migration 021 introduced `receipt_token` on both `bookings` and `orders`:
- 40-character, 160-bit cryptographically random hex token.
- `NOT NULL` constraint.
- Unique index on each table.
- Historical rows backfilled when the migration was applied.

**Current architecture:**
- All public receipt access uses `receipt_token` exclusively. Database UUIDs are never accepted as receipt credentials.
- The old `?id=` receipt access path has been removed.
- `booking_reference` and `order_number` remain public display and payment-reconciliation identifiers only — they are **not** receipt credentials.
- Phone and email are masked server-side before any data leaves the server.
- Booking clinical fields (problem/reason) are excluded from the receipt SELECT and never returned.
- Response headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
- Receipt layout: `<meta name="robots" content="noindex">` and `referrer: no-referrer`.

**Bearer-secret semantics:** Possession of a `receipt_token` grants access to that receipt. It is a bearer credential even though the endpoint is unauthenticated. Tokens must be treated with the same care as a password reset link.

### 9b. Receipt Freshness — RESOLVED

**Observed runtime issue:** Admin payment updates persisted correctly in the database, but direct calls to `GET /api/receipt` could return stale `payment_status` values from a prior payment state.

**Root cause:** The `@supabase/supabase-js` client makes HTTP GET requests to Supabase PostgREST. In Next.js 14 App Router, the global `fetch` is wrapped with a Data Cache. For route handlers (as opposed to pages/layouts), `export const dynamic = "force-dynamic"` prevents the route handler's own response from being cached but does **not** propagate `cache: 'no-store'` to internal library fetch calls. The Supabase GET queries within the receipt route were therefore eligible for the Next.js Data Cache, returning cached responses even after the database had been updated.

**Fix:** `app/api/receipt/route.ts` now uses a route-local `receiptSupabase` client created with a `global.fetch` override:
```typescript
const receiptSupabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: {
    fetch: (url, options) =>
      fetch(url, { ...(options as RequestInit), cache: "no-store" }),
  },
});
```
- The shared `lib/supabaseAdmin.ts` singleton was **not** changed.
- No project-wide cache bypass was introduced.
- Only the four database queries inside the receipt route are forced fresh: `orders`, `order_items`, `bookings`, `visiting_specialists`.
- Both booking and order receipts use `receiptSupabase`.
- Runtime testing confirmed: returning to an already-open receipt tab after a payment status change immediately shows the updated status.

---

## 10. Booking Payment Reconciliation

### 10a. Workflow

`PATCH /api/bookings/[id]` was extended to support booking payment updates. Booking payment state is **independent** from clinical booking `status`. Completing a checkup (marking the booking as `completed`) does not automatically change `payment_status`.

**Payment status values:** `unpaid`, `pending`, `paid`, `failed`, `refunded`

**Payment fields updated by PATCH:** `payment_status`, `paid_amount`, `payment_reference`, `payment_note`, `paid_at`

**Admin capabilities added:**
- Search bookings by `booking_reference` across dashboard, specialist-bookings, and patient record.
- Edit payment status and payment details for active bookings.
- Edit payment status and payment details for completed/history bookings (payment editing is not blocked by clinical `status`).
- Specialist bookings use the same scoped PATCH flow — `specialistOwnsBooking()` is enforced on every update.
- Receipt reflects live booking payment state.

### 10b. `paid_at` Semantics

| Condition | `paid_at` result |
|-----------|-----------------|
| `payment_status` = `unpaid` / `pending` / `failed` (any `paid_at` in body) | Always set to `null` — supplied value ignored |
| `payment_status` = `paid`, valid `paid_at` supplied | Supplied value used |
| `payment_status` = `paid`, no `paid_at`, booking already `paid` with timestamp | Existing `paid_at` preserved |
| `payment_status` = `paid`, no `paid_at`, not previously paid | Current timestamp set |
| `payment_status` = `refunded`, no existing `paid_at`, `paid_at` supplied | Supplied value used |
| `payment_status` = `refunded`, existing `paid_at` present | Existing preserved |
| `payment_status` omitted, `paid_at` supplied | Standalone timestamp correction applied |
| `payment_status` omitted, no `paid_at` in body | `paid_at` untouched |

Clinical `status` is untouched by payment-only PATCH requests.

**Orders:** Order `paid_at` lifecycle was intentionally not changed during this booking-specific cleanup. Order payment timestamps may have similar legacy behavior (not clearing `paid_at` when marking as `failed`/`unpaid`). This is tracked as a future low-priority review item.

---

## 11. Booking References

| Type | Format | Stored | Searchable |
|------|--------|--------|------------|
| Regular | `REG-DDMMYYYY-XXXX` | Yes, in `bookings.booking_reference` | Yes |
| Private/counselling | `PRIV-DDMMYYYY-XXXX` | Yes | Yes |
| Specialist (online) | `SPEC-DDMMYYYY-XXXX` | Yes | Yes |
| Specialist walk-in (new) | `WALK-DDMMYYYY-XXXX` | Yes | Yes |

A unique partial index on `bookings(booking_reference)` where `booking_reference IS NOT NULL` protects stored references from duplicates.

**Legacy specialist walk-ins with NULL `booking_reference`** receive a server-computed display-only fallback on the receipt:
```
WALK-IN-2026-07-06-14:00
```
This value is not stored in `booking_reference` and is not searchable from admin. No backfill is required unless a deliberate migration decision is made later.

---

## 12. Regular Walk-in Architecture

Regular walk-ins created from Patient Management are architecturally distinct from specialist walk-ins.

**Regular walk-in creates:**
- `patients` row (if a new patient)
- `patient_visits` row

**Regular walk-in does NOT create:**
- A `bookings` row
- A `booking_reference`
- Payment fields (`payment_status`, `paid_amount`, etc.)
- A `receipt_token`
- A booking receipt URL

There is currently no payment reconciliation workflow for regular walk-ins. Payment for such visits would need to be noted informally in `visit_notes` or a future schema extension.

**Specialist walk-in creates (for comparison):**
- `patients` row (if new)
- `bookings` row with `booking_source = 'walk_in'`, `booking_type = 'specialist'`
- `WALK-DDMMYYYY-XXXX` booking reference
- Full payment fields
- Receipt token and receipt URL
- `patient_visits` row (linked to the booking)

Bringing regular walk-ins into the formal booking/payment workflow is a separate future architecture decision. It is not a Phase 3 blocker.

---

## 13. Payment Method Snapshots

Both bookings and orders store `payment_methods_snapshot` at creation time. This snapshot captures the payment instructions and QR codes as they existed when the patient booked or ordered.

Changing Payment Methods settings later does **not** retroactively alter existing receipts. Older booking/order receipts legitimately display the historical payment options, which may differ from the current settings. This is intended audit/transparency behavior, not a defect.

Runtime verification confirmed:
- Newly created bookings and orders use the current payment methods.
- Existing receipts retain their historical snapshot.

---

## 14. Security Findings

### SEC-001 — MEDIUM: No session revocation on staff deactivation
**Finding:** When a staff member is deactivated (`is_active = false`), their Supabase Auth JWT is not revoked. The token remains valid until natural expiry (~1 hour by default).
**Impact:** Deactivated staff can call `/api/admin/staff/me` and receive their own profile during the expiry window. They cannot call any `verifyAdmin()`-protected route.
**Mitigation path:** Call `supabaseAdmin.auth.admin.signOutUser(auth_user_id)` in the staff PATCH handler when `is_active` changes to `false`.
**Status:** Open — not addressed in Phase 3.

---

### SEC-002 — MEDIUM: Admin frontend protected by client-side guards only
**Finding:** No Next.js middleware exists at `middleware.ts`. All admin page auth enforcement runs client-side via `useStaffProfile()`.
**Impact:** A browser can render admin page HTML/JS bundles before the auth redirect fires. Server-rendered content is not exposed since pages are `"use client"` components with no RSC data fetching. All actual data is behind properly protected API calls.
**Middleware consideration:** A proper Next.js middleware guard would require a cookie-based session architecture (e.g. Supabase SSR with `@supabase/ssr`). The current auth model uses browser-stored sessions and Bearer tokens on API calls. Simply adding middleware without redesigning to cookie-based auth would not provide meaningful protection for the API layer and would require significant work. This is not a small Phase 3 fix.
**Status:** Informational / accepted architecture. SSR-cookie auth redesign deferred.

---

### SEC-003 — RESOLVED: Logout mechanism
**Previous finding:** No explicit logout was found.
**Actual state:** `supabase.auth.signOut()` is called in `components/AdminSidebar.tsx`, `app/admin/dashboard/LogoutButton.tsx`, and `components/AdminInactive.tsx`. Staff can log out from the sidebar and from the inactive-account screen.
**Note:** `signOut()` clears the browser session but does not server-side revoke the JWT (see SEC-001 for that separate concern).

---

### SEC-004 — LOW: Health check endpoint uses service_role key
**Finding:** `GET /api/health/supabase` imports and uses `supabaseAdmin` (service role) to run a trivial `SELECT LIMIT 1` against `available_slots`. This endpoint is unauthenticated.
**Impact:** The query itself is read-only and returns no sensitive data.
**Note:** Migration 020 explicitly revoked anon/authenticated role access to application tables. Switching the health endpoint to the anon key would cause the health check to fail. The service role client is therefore necessary here unless the health check is rewritten against a system table or a separately granted view. Do not recommend simply swapping to the anon key.
**Status:** Informational — the service role exposure is minimal (read-only, no data returned).

---

### SEC-005 — LOW: `console.error` leaks DB error details in server logs
**Finding:** Multiple routes log `error.message` and `error.code` via `console.error()`.
**Impact:** In production, server logs may contain Supabase/PostgreSQL error messages that could hint at schema structure. These are server-side logs only (not returned to clients).
**Assessment:** Standard logging practice. No PII is logged. Risk is informational.

---

### SEC-006 — LOW: Public ecommerce and specialist booking endpoints have no rate limiting
**Finding:** `POST /api/orders` and `POST /api/specialists/[id]/book` are publicly accessible with no rate limiting, CAPTCHA, or bot protection.
**Impact:** Spam order/booking creation could exhaust specialist capacity, create junk patient records, or consume server resources.
**Assessment:** Accepted risk for public-facing workflows. Mitigation requires external rate-limiting (e.g., Vercel Edge Middleware, Upstash, Cloudflare).

---

### SEC-007 — LOW: `identity-search` accessible to any authenticated staff without a specific permission
**Finding:** `GET /api/admin/patients/identity-search` calls `verifyAdmin(request)` with no `requiredPermission` or `allowedRoles`. Any authenticated, active staff member (including linked specialists) can search the patient directory.
**Assessment:** Intentional — linked specialists need identity search for the specialist walk-in workflow. Results are masked (phone, email). No unmasked PII is returned.

---

### SEC-008 — INFORMATIONAL: Owner bypass in `verifyAdmin` applies to `requiredPermission` only
**Finding:** `hasPermission()` returns `true` for `profile.role === 'owner'` regardless of stored permissions, which means owner always passes the `requiredPermission` check in `verifyAdmin()`.
**Precision:** This bypass applies **only** to step 6 (`requiredPermission` via `hasPermission()`). Step 5 (`allowedRoles`) is not bypassed — owner passes it because their role is `"owner"` and routes that use `allowedRoles` always include `"owner"` in the list. There is no early-return bypass before the `allowedRoles` check.
**Assessment:** By design. Owner accounts have effective full access, but through the normal check paths rather than a blanket skip.

---

### SEC-009 — INFORMATIONAL: Doctor ID injection correctly prevented for linked specialists
**Positive finding:** In both `app/api/admin/bookings/[id]/checkup/route.ts` and `app/api/admin/patients/visits/route.ts`, when a linked specialist submits a visit record, `doctor_id` and `doctor_name_snapshot` are **forced to the authenticated profile's values**, ignoring any client-supplied values. This correctly prevents a linked specialist from attributing visit records to another doctor's account.

---

### SEC-010 — INFORMATIONAL: Token-based auth eliminates standard CSRF risk
**Finding:** All admin API calls require `Authorization: Bearer <token>` in the header. Standard HTML forms and `<img>` tags cannot set arbitrary request headers. Cookie-based CSRF attacks are not applicable to this auth model.
**Assessment:** No CSRF mitigation is needed given the token-based architecture.

---

## 15. Architecture Strengths Summary

- The service role key (`SUPABASE_SERVICE_ROLE_KEY`) is verifiably server-side only — not present in any `NEXT_PUBLIC_` variable or client component.
- All protected admin API routes call `verifyAdmin()` on every request. `/api/admin/staff/me` is the only admin-facing route with its own lighter auth path, and it validates the JWT directly.
- `is_active` check in `verifyAdmin()` provides immediate API-level blocking for deactivated staff.
- Specialist scoping is consistently applied across all routes that handle specialist-owned data, including PATCH on completed bookings.
- Owner-only permissions are enforced at write-time (`enforceOwnerOnly()`) and effectively at runtime via `hasPermission()` returning true for owners while non-owners are checked against stored permissions.
- Destructive operations (patient merge, delete specialist, staff password reset) have additional guards beyond permission keys.
- Doctor ID attribution in visit records is server-forced for linked specialists — client cannot inject a different doctor.
- Receipt IDOR is fully resolved: receipt tokens are opaque, high-entropy, and the only accepted public credential.
- Receipt data freshness is resolved: the route-local Supabase client bypasses Next.js Data Cache for all receipt database reads.
- Booking payment state is cleanly separated from clinical booking status.

---

## 16. Phase 3 Final Status

### RESOLVED

| Item | Resolution |
|------|-----------|
| Receipt IDOR (HIGH) | `receipt_token` replaces UUID as public credential; migration 021 backfilled all rows |
| Receipt stale data | Route-local `receiptSupabase` with `cache: "no-store"` forces fresh DB reads |
| Receipt React state staleness | `visibilitychange` listener re-fetches receipt data on tab return |
| Booking payment workflow | `PATCH /api/bookings/[id]` supports full payment fields; specialist scoping preserved |
| Completed-booking payment editing | "View" button added to Booking History in Patient Record |
| `paid_at` stale timestamps | `paid_at` cleared for `unpaid`/`pending`/`failed`; preserved for `refunded`; set on `paid` |
| Logout gap (SEC-003) | `signOut()` exists in sidebar, logout button, and inactive screen |

### INFORMATIONAL / ACCEPTED ARCHITECTURE

| Item | Notes |
|------|-------|
| Client-side-only admin page guards (SEC-002) | Accepted; SSR redesign would be substantial |
| Owner bypass scope (SEC-008) | Owner bypasses `requiredPermission` via `hasPermission()`; `allowedRoles` is not bypassed but always satisfied in practice |
| `identity-search` open to all staff (SEC-007) | Intentional for specialist walk-in workflow; results are masked |
| Token CSRF immunity (SEC-010) | Positive; no action required |
| Doctor ID server-forced (SEC-009) | Positive; no action required |
| Service role on health check (SEC-004) | Read-only; anon key cannot be used after migration 020 |
| `console.error` logging (SEC-005) | Standard practice; no PII in logs |
| No rate limiting on public endpoints (SEC-006) | Accepted; requires external solution |
| Payment method snapshot history | Intentional transparency; old receipts show historical options |
| Regular walk-in visit-only architecture | Intentional; no bookings row, no receipt |
| `lib/supabaseServer.ts` dead code | Safe to remove in future cleanup |

### DEFERRED / FUTURE REVIEW

| Item | Notes |
|------|-------|
| Session revocation on deactivation (SEC-001) | Call `signOutUser()` in staff PATCH when `is_active → false` |
| Admin SSR/cookie-auth middleware | Requires `@supabase/ssr` redesign; not a small change |
| Regular walk-in payment architecture | Would require schema changes (new columns on `patient_visits` or booking row per walk-in) |
| Order `paid_at` lifecycle review | Same pattern as booking `paid_at` bug; not changed in Phase 3 |
| Legacy NULL `booking_reference` backfill | Optional; no runtime defect |
| Patient spam / deletion safety audit | Public booking endpoint creates patient records; no deduplication or spam guard currently; separate future audit item |
| Centralized Clinic Info settings | Admin settings page has Clinic Info fields; not yet propagated to all booking/receipt/email contexts; separate feature scope |

---

## 17. Confirmation

**No application code was modified.** **No migrations were written.** **No Supabase configuration was changed.** **No commits were made.** This document reflects the final verified state of the codebase at the close of Phase 3.
