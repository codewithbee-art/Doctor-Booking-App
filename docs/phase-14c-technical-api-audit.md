# Phase 14C — Technical API Security Audit

**Scope:** Static inspection of all 38 `app/api/**/route.ts` files
**Method:** Code review — auth, permissions, data scoping, field leakage, business logic
**Date:** Phase 8 completion

---

## Severity Classification

| Severity | Description |
|----------|-------------|
| 🔴 HIGH | Exploitable without elevated privilege; exposes PII or enables privilege escalation |
| 🟠 MEDIUM | Requires authentication or specific conditions; degrades security posture |
| 🟡 LOW | Code quality / defence-in-depth; no immediate exploitability |
| 🟢 INFO | Observation; no action required but worth documenting |

---

## Findings

---

### [H-1] 🔴 Unauthenticated PII exposure via `/api/receipt`

**File:** `app/api/receipt/route.ts`
**Method:** GET
**Auth required:** None

**Description:**
The receipt endpoint accepts `?type=booking&id=<uuid>` or `?type=order&id=<uuid>` and returns full PII without any authentication. For a booking receipt it returns:
- `patient_name`, `patient_phone`, `patient_email`
- `problem` (the patient's stated medical reason for visit)
- `payment_methods_snapshot`

For an order receipt it returns: `customer_name`, `customer_phone`, `customer_email`, `delivery_address`, full order items.

The only "protection" is that the caller must know the booking/order UUID. UUIDs are not secrets — they are stored in emails, URLs, and admin interfaces. This is a textbook example of **Insecure Direct Object Reference (IDOR) without authentication**.

**Impact:** Any person or automated scanner that discovers a booking/order UUID can retrieve the patient's full contact details and medical complaint.

**Recommended fix:**
- Require authentication **or** couple access to a `booking_reference` code (the short reference sent to the patient in their confirmation email) rather than the internal UUID.
- Alternatively, require the caller to supply matching `patient_phone` as a challenge to prove ownership.
- At minimum, strip `problem` and `patient_email` from unauthenticated responses; return only what the patient strictly needs for their own receipt.

---

### [H-2] 🔴 Internal field `staff_profile_id` exposed via public specialist detail endpoint

**File:** `app/api/specialists/[id]/route.ts`
**Method:** GET
**Auth required:** None

**Description:**
The public specialist detail endpoint uses `select("*")`, which returns every column from the `visiting_specialists` table, including `staff_profile_id`. This field is the Supabase database UUID of the admin staff account linked to this specialist.

Exposing `staff_profile_id` to the public:
1. Reveals the existence and ID of an admin user account.
2. Enables targeted attacks (e.g., targeting a known staff UUID in password-reset or session fixation flows).
3. May also expose internal fields: `bio`, `qualifications`, `work_history`, `license_number`, `display_order`.

**Recommended fix:**
Replace `select("*")` with an explicit column list that excludes `staff_profile_id` and other internal/administrative fields. Example safe public field set:

```typescript
.select("id, specialist_name, specialization, treatment_type, visit_date_bs, visit_date_ad, available_from, available_to, consultation_fee, visit_location, consultation_mode, preparation_note, profile_image_url, slot_duration_minutes, max_patients, bio, qualifications")
```

---

### [H-3] 🔴 DB error details leaked in HTTP responses for `/api/admin/specialists`

**File:** `app/api/admin/specialists/route.ts`
**Methods:** GET, POST, PATCH, DELETE (all four handlers)

**Description:**
All four handlers return `{ detail: error.message, code: error.code }` in their 500 responses:

```typescript
return NextResponse.json(
  { success: false, error: "...", detail: error.message, code: error.code },
  { status: 500 }
);
```

Although this route requires authentication, this pattern discloses raw Supabase/PostgreSQL error messages (including column names, constraint names, and table names) to authenticated clients. A compromised staff account or a logged-in attacker could exploit these to map the database schema.

**Recommended fix:**
Remove `detail` and `code` from the JSON response. Log them server-side only via `console.error` (which already happens). This pattern is not present in any other route in the codebase and should be made consistent.

---

### [M-1] 🟠 No rate limiting on public mutation endpoints

**Files:**
- `app/api/bookings/route.ts` (POST)
- `app/api/orders/route.ts` (POST)
- `app/api/specialists/[id]/book/route.ts` (POST)

**Description:**
All three patient-facing POST endpoints have no rate limiting, CAPTCHA, or IP-based throttling. An attacker can:
- Spam bookings with fake patient data, consuming all available appointment slots.
- Submit thousands of orders, creating noise in the order queue.
- Enumerate valid specialist IDs and dates by issuing repeated requests.

The patient-matching logic in POST `/api/bookings` and POST `/api/specialists/[id]/book` also fetches up to 500 patient records from the database on every request where an exact phone match isn't found (the normalized-phone fallback). Repeated unauthenticated calls are an unbounded database-read amplification vector.

**Recommended fix:**
- Add middleware-level rate limiting (e.g., Upstash Redis or Vercel's rate-limit middleware).
- Add a CAPTCHA (e.g., Cloudflare Turnstile, hCaptcha) to the public booking and order forms.
- For the normalized-phone fallback, consider storing a normalized column in the DB indexed for lookup instead of fetching 500 rows.

---

### [M-2] 🟠 `GET /api/health/supabase` is unauthenticated

**File:** `app/api/health/supabase/route.ts`
**Method:** GET
**Auth required:** None

**Description:**
This endpoint performs a live DB query and returns `{ success: true, rowsFound: <n> }` or `{ success: false, error: "Supabase query failed" }`. It is accessible without any authentication. This:
- Confirms whether the Supabase database is reachable from the server.
- Confirms whether the `available_slots` table has data.
- Provides a timing side-channel for connectivity mapping.

**Recommended fix:**
Guard with a secret header check or remove from production. If keeping for internal monitoring, require a `verifyAdmin` check or restrict to internal IPs/Vercel Edge config.

---

### [M-3] 🟠 `GET /api/admin/patients/identity-search` bypasses the permission system

**File:** `app/api/admin/patients/identity-search/route.ts`
**Method:** GET
**Auth required:** `verifyAdmin(request)` — no permission key

**Description:**
This endpoint searches the patient directory and returns masked PII (masked phone, masked email, name, DOB). It is accessible to **any authenticated active staff member**, including roles with `patients: false` in their permission set (e.g., `content_editor`, `inventory_manager`).

The stated design intent is to allow linked specialists to use this endpoint for the walk-in booking workflow. However, the broad access grants identity-search capability to staff roles that have no legitimate need for patient data.

**Recommended fix options:**
1. Add `allowedRoles: ["owner", "doctor", "receptionist"]` to the `verifyAdmin` call.
2. Or, check `hasPermission(auth.profile, "patients") || isLinkedSpecialist(auth.profile)` explicitly.

If the current behaviour is intentional (all staff need this), document the justification clearly in code comments.

---

### [M-4] 🟠 `PATCH /api/admin/blog` silently succeeds for non-existent post IDs

**File:** `app/api/admin/blog/route.ts`
**Method:** PATCH

**Description:**
The PATCH handler updates by `id` without first verifying the post exists. When an update is applied to a non-existent ID, Supabase returns `{ error: null, count: 0 }` — no error — and the handler returns `{ success: true }`. The caller receives a false positive.

This is low-impact in practice (blog posts require `blog` permission), but it is an inconsistency: the DELETE handler *does* fetch the post first to verify existence and status.

**Recommended fix:**
Check the affected row count after the update:

```typescript
const { error: updateError, count } = await supabaseAdmin
  .from("blog_posts")
  .update(updateData)
  .eq("id", id);

if (!count || count === 0) {
  return NextResponse.json({ success: false, error: "Blog post not found." }, { status: 404 });
}
```

---

### [L-1] 🟡 `GET /api/admin/staff/me` returns profile for inactive staff

**File:** `app/api/admin/staff/me/route.ts`
**Method:** GET

**Description:**
This endpoint uses a custom authentication flow (manual Bearer token check + `supabaseAdmin.auth.getUser`) rather than `verifyAdmin`. It does **not** check `profile.is_active` before returning the profile. An inactive staff member whose token is still valid can call this endpoint and retrieve their own profile.

By contrast, every other admin endpoint calls `verifyAdmin`, which explicitly rejects inactive staff with a 403.

**Recommended fix:**
Add an `is_active` check after loading the profile:

```typescript
if (profile && !profile.is_active) {
  return NextResponse.json(
    { success: true, profile: null }, // treat as "no active profile"
    { status: 200 }
  );
}
```

---

### [L-2] 🟡 `DELETE /api/admin/products` has no guard against deleting products with active order items

**File:** `app/api/admin/products/route.ts`
**Method:** DELETE

**Description:**
The DELETE endpoint hard-deletes a product record unconditionally (if the staff member has `shop` permission). It does not check whether any confirmed/pending orders reference this product via `order_items.product_id`.

Historical data is not lost because `product_name_snapshot` is stored at order-item creation time. However, deleting a product that has open (pending/confirmed) orders may confuse order processing and analytics, since `order_items.product_id` will become null.

**Recommended fix:**
Before deletion, check for active orders referencing the product:

```typescript
const { count } = await supabaseAdmin
  .from("order_items")
  .select("id", { count: "exact", head: true })
  .eq("product_id", id);

if (count && count > 0) {
  return NextResponse.json({
    success: false,
    error: "Cannot delete — product is referenced in existing orders. Deactivate it instead.",
  }, { status: 409 });
}
```

---

### [L-3] 🟡 `.limit(500)` full-table-sample in patient phone-matching fallback

**Files:**
- `app/api/bookings/route.ts` (POST, line ~160)
- `app/api/specialists/[id]/book/route.ts` (POST, line ~166)
- `app/api/admin/specialist-bookings/route.ts` (POST, line ~307)

**Description:**
When an exact phone match against the `patients` table fails, all three endpoints fall back to fetching up to 500 patient rows and performing in-process normalized-phone comparison. As the patient table grows, this pattern degrades in performance and becomes a bulk-data-read vector when triggered repeatedly without rate limiting.

**Recommended fix:**
Store a `phone_normalized` column in the `patients` table (populated at insert/update time, indexed). Replace the 500-row fetch with a direct indexed query on `phone_normalized`.

---

### [I-1] 🟢 `supabaseAdmin` (service role) is used in all API routes — no RLS fallback

**File:** `lib/supabaseAdmin.ts`

**Description:**
Every API route imports `supabaseAdmin`, which uses the service role key and bypasses Row Level Security entirely. All access control is enforced at the application layer (`verifyAdmin`, `isLinkedSpecialist`, `specialistOwnsBooking`, permission checks).

This is a deliberate architectural choice documented in `lib/supabaseAdmin.ts` comments. The implication is that **a single bug in any route's application-layer auth check becomes a full data breach** — there is no DB-level safety net to limit blast radius.

**Observation:**
- `.gitignore` correctly excludes `.env*.local` files.
- `SUPABASE_SERVICE_ROLE_KEY` is server-only (never prefixed with `NEXT_PUBLIC_`).
- No hardcoded secrets were found in source files.

**Recommended enhancement:**
Consider adding RLS policies as a defence-in-depth layer, even if `supabaseAdmin` is used for mutations. A separate `createServerClient()` using the anon key (already exists in `lib/supabaseServer.ts`) could be used for reads where the caller's JWT is available.

---

### [I-2] 🟢 Linked-specialist scoping — verified consistent across 20 endpoints

All 20 endpoints that should enforce linked-specialist scoping were verified to do so correctly:

| Check Type | Endpoints |
|------------|-----------|
| `specialistOwnsBooking` | GET/PATCH/PUT `/api/bookings/[id]`, GET/POST `/api/admin/bookings/[id]/checkup`, PATCH `/api/admin/bookings/[id]/link` |
| `specialistIds` filter on list | GET `/api/bookings`, GET `/api/admin/specialist-bookings`, GET `/api/admin/specialists` |
| `specialistIds.includes(id)` check | PATCH `/api/admin/specialists`, POST `/api/admin/specialist-bookings` |
| `allowedPatientIds` derivation | GET `/api/admin/patients`, POST/PATCH `/api/admin/patients/visits` |
| Hard block (403) | POST/PATCH `/api/admin/patients`, POST `/api/admin/patients/merge` |
| Owner-only block | POST/DELETE `/api/admin/specialists`, all `/api/admin/staff/*` |

No gaps found in specialist scope enforcement relative to the intended access model.

---

### [I-3] 🟢 Email sending never blocks responses

**Files:** All booking/order creation endpoints

**Description:**
All email-sending calls are wrapped in `try/catch` blocks and failures are logged server-side but never returned to the caller. The `emailSent` and `adminEmailSent` fields in success responses are informational only. This is a correct pattern — email failures should not roll back a successful booking.

---

### [I-4] 🟢 Storage upload endpoints are consistent

All four upload endpoints (`blog-images`, `product-images`, `payment-qr-codes`, `specialist-images`) share an identical pattern:
- 2 MB file size limit
- JPEG/PNG/WebP/GIF type whitelist
- `upsert: false` (no overwrites)
- Random timestamp-based filenames (no user-controlled path injection)
- Permission-gated via `verifyAdmin`

No issues found.

---

## Summary Table

| ID | Severity | Location | Title | Status |
|----|----------|----------|-------|--------|
| H-1 | 🔴 HIGH | `/api/receipt` | Unauthenticated PII exposure (IDOR) | Open |
| H-2 | 🔴 HIGH | `/api/specialists/[id]` | `staff_profile_id` leaked to public | Open |
| H-3 | 🔴 HIGH | `/api/admin/specialists` | DB error details in HTTP responses | Open |
| M-1 | 🟠 MEDIUM | POST bookings/orders/book | No rate limiting on public mutations | Open |
| M-2 | 🟠 MEDIUM | `/api/health/supabase` | Unauthenticated connectivity probe | Open |
| M-3 | 🟠 MEDIUM | `/api/admin/patients/identity-search` | Permission bypass for patient search | Open |
| M-4 | 🟠 MEDIUM | PATCH `/api/admin/blog` | Silent success on non-existent post ID | Open |
| L-1 | 🟡 LOW | `/api/admin/staff/me` | Inactive staff can retrieve their profile | Open |
| L-2 | 🟡 LOW | DELETE `/api/admin/products` | No guard against deleting active-order products | Open |
| L-3 | 🟡 LOW | Patient phone matching | `.limit(500)` full-table scan fallback | Open |
| I-1 | 🟢 INFO | `lib/supabaseAdmin.ts` | Service role bypasses RLS — no DB safety net | Accepted |
| I-2 | 🟢 INFO | 20 endpoints | Linked-specialist scoping verified consistent | Passed |
| I-3 | 🟢 INFO | Booking/order creation | Email sending non-blocking | Passed |
| I-4 | 🟢 INFO | 4 upload endpoints | Storage upload pattern consistent | Passed |
