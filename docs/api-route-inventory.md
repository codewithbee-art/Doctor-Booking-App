# API Route Inventory

**Route files: 38** | **HTTP handlers: 64** | Phase 4 audit | Branch: `phase-14c-specialist-access` | Commit: `be976ba`

Last audited: Phase 4 (source-derived, full re-read of every route file)

---

## Legend

| Symbol | Meaning |
|--------|---------|
| 🔓 | Unauthenticated (public) |
| 🔑 | `verifyAdmin` — any active staff member (no permission key) |
| 🔐 | `verifyAdmin` + specific permission key |
| 👑 | Owner-only — either `verifyAdmin({ allowedRoles: ["owner"] })` or `verifyAdmin({ requiredPermission: "..." })` + inline `role === "owner"` check |
| 🔒 | Custom auth (manual Bearer → `auth.getUser`; no `verifyAdmin`) |

All verifyAdmin routes use `supabaseAdmin` (service role) and require an active staff profile with a valid JWT.

---

## Handler count by method

| Method | Count |
|--------|------:|
| GET | 27 |
| POST | 20 |
| PATCH | 11 |
| PUT | 1 |
| DELETE | 5 |
| **Total** | **64** |

---

## Public Routes — No Authentication

All 13 handlers are open to the internet. `supabaseAdmin` (service role) is used server-side; no client-side table access.

| Method | Path | File | Notes |
|--------|------|------|-------|
| 🔓 GET | `/api/health/supabase` | `app/api/health/supabase/route.ts` | DB connectivity probe; returns `rowsFound` count |
| 🔓 GET | `/api/slots` | `app/api/slots/route.ts` | Available general booking slots for a date (`?date=YYYY-MM-DD`); excludes blocked slots |
| 🔓 GET | `/api/specialists` | `app/api/specialists/route.ts` | Active visiting specialists list; explicit field select |
| 🔓 GET | `/api/specialists/[id]` | `app/api/specialists/[id]/route.ts` | Single active specialist — `select("*")` on `visiting_specialists`; see SEC-M-001 |
| 🔓 GET | `/api/specialists/[id]/slots` | `app/api/specialists/[id]/slots/route.ts` | Time slot availability + specialist details for specialist booking page |
| 🔓 POST | `/api/specialists/[id]/book` | `app/api/specialists/[id]/book/route.ts` | Patient-facing specialist booking; creates/matches patient; generates `receipt_token`; sends emails |
| 🔓 POST | `/api/bookings` | `app/api/bookings/route.ts` | Patient-facing general booking; slot reservation with race-condition guard; creates/matches patient; generates `receipt_token`; sends emails; see SEC-M-004 |
| 🔓 POST | `/api/orders` | `app/api/orders/route.ts` | Patient-facing shop order; validates products and stock server-side; generates `receipt_token`; sends emails |
| 🔓 GET | `/api/products` | `app/api/products/route.ts` | Active non-hidden products; filters: category, search, featured |
| 🔓 GET | `/api/products/[slug]` | `app/api/products/[slug]/route.ts` | Single active non-hidden product by slug — `select("*")` |
| 🔓 GET | `/api/blog` | `app/api/blog/route.ts` | Published blog posts; filters: search, category, limit, homepage |
| 🔓 GET | `/api/blog/[slug]` | `app/api/blog/[slug]/route.ts` | Single published blog post + recent/related posts — `select("*")` |
| 🔓 GET | `/api/receipt` | `app/api/receipt/route.ts` | Receipt data for booking or order by bearer `receipt_token` (not UUID); dedicated `receiptSupabase` client with `cache: "no-store"`; masks `patient_phone` and `patient_email` server-side; `Cache-Control: no-store`, `Referrer-Policy: no-referrer` response headers; intentional public design |

---

## Admin Routes — Booking Management

Permission key: `bookings`. All 7 handlers use `supabaseAdmin`.

Tables touched: `bookings`, `available_slots`, `patient_visits`, `visiting_specialists`.

| Method | Path | File | Permission | Specialist Scoping |
|--------|------|------|------------|--------------------|
| 🔐 GET | `/api/bookings` | `app/api/bookings/route.ts` | `bookings` | ✅ filtered to own specialist IDs; response includes `receipt_token` — see SEC-M-002 |
| 🔐 GET | `/api/bookings/[id]` | `app/api/bookings/[id]/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check; response includes `receipt_token` — see SEC-M-002 |
| 🔐 PATCH | `/api/bookings/[id]` | `app/api/bookings/[id]/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check; manages slot booking/release; see SEC-M-004 |
| 🔐 PUT | `/api/bookings/[id]` | `app/api/bookings/[id]/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check; reschedule — releases old slot, books new slot |
| 🔐 GET | `/api/admin/bookings/[id]/checkup` | `app/api/admin/bookings/[id]/checkup/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check; returns visit record for booking |
| 🔐 POST | `/api/admin/bookings/[id]/checkup` | `app/api/admin/bookings/[id]/checkup/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check; creates/updates patient visit record (upsert by booking_id) |
| 🔐 PATCH | `/api/admin/bookings/[id]/link` | `app/api/admin/bookings/[id]/link/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check; links/unlinks a patient record to a booking |

---

## Admin Routes — Patient Management

Tables touched: `patients`, `bookings`, `patient_visits`, `visiting_specialists`, RPC `safe_delete_patient`.

| Method | Path | File | Permission | Specialist Scoping |
|--------|------|------|------------|--------------------|
| 🔐 GET | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `patients` | ✅ filtered to own specialist's patient IDs; returns full patient list with booking/visit counts |
| 🔐 POST | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `patients` | ✅ **blocked** for linked specialists (403); creates new patient record |
| 🔐 PATCH | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `patients` | ✅ **blocked** for linked specialists (403); updates patient fields |
| 👑 DELETE | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `allowedRoles: ["owner"]` | Owner-only; `?id=<uuid>` + `{ force: bool }` body; delegates to `safe_delete_patient` RPC (SECURITY DEFINER); returns `mode`, `bookings_deleted`, `visits_deleted` |
| 🔑 GET | `/api/admin/patients/identity-search` | `app/api/admin/patients/identity-search/route.ts` | *(none — any active staff)* | All active staff including linked specialists; returns `id`, `full_name` (unmasked), `date_of_birth` (unmasked), `masked_phone`, `masked_email`; at least one search criterion required; results capped at 10 |
| 🔐 POST | `/api/admin/patients/merge` | `app/api/admin/patients/merge/route.ts` | `patients` | ✅ **blocked** for linked specialists (403); merges two patient records; no explicit transaction — see SEC-M-005 |
| 🔐 POST | `/api/admin/patients/visits` | `app/api/admin/patients/visits/route.ts` | `patient_visits` | ✅ patient must be in specialist's allowed-patient set; creates visit record |
| 🔐 PATCH | `/api/admin/patients/visits` | `app/api/admin/patients/visits/route.ts` | `patient_visits` | ✅ patient must be in specialist's allowed-patient set; updates visit record |

---

## Admin Routes — Specialist Management

Tables touched: `visiting_specialists`, `staff_profiles`, `bookings`, Supabase Storage `specialist-images`.

**Auth note:** `POST` and `DELETE` use `verifyAdmin({ requiredPermission: "specialists" })` followed by an **inline** `if (auth.profile.role !== "owner") return 403` check — this is distinct from `allowedRoles: ["owner"]` and is not a `verifyAdmin` configuration. All four methods return `{ detail: error.message, code: error.code }` on 500 errors — see SEC-L-001.

| Method | Path | File | Permission | Specialist Scoping |
|--------|------|------|------------|--------------------|
| 🔐 GET | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` | ✅ filtered to own specialist IDs; `select("*")` |
| 👑 POST | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` + inline owner check | Owner-only; creates specialist visit record; validates `staff_profile_id` linkage if provided |
| 🔐 PATCH | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` | ✅ linked specialist may only edit own specialist ID; owner may update `staff_profile_id` |
| 👑 DELETE | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` + inline owner check | Owner-only; blocked if bookings reference this specialist record |
| 🔐 POST | `/api/admin/specialists/upload-image` | `app/api/admin/specialists/upload-image/route.ts` | `specialists` | No specialist scoping; uploads to `specialist-images` bucket; 2 MB max; JPEG/PNG/WebP/GIF |
| 🔐 GET | `/api/admin/specialist-bookings` | `app/api/admin/specialist-bookings/route.ts` | `specialist_bookings` | ✅ filtered to own specialist IDs |
| 🔐 POST | `/api/admin/specialist-bookings` | `app/api/admin/specialist-bookings/route.ts` | `specialist_bookings` | ✅ `specialist_id` in body must be in own specialist IDs |

---

## Admin Routes — Slot Management

Permission key: `availability`. Tables touched: `available_slots`, `bookings`.

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/slots` | `app/api/admin/slots/route.ts` | `availability` | All slots for a date including blocked; `booking_summary` includes `id`, `patient_name`, `patient_phone`, `status`, `appointment_time` — see SEC-I-001 |
| 🔐 PATCH | `/api/admin/slots` | `app/api/admin/slots/route.ts` | `availability` | Block or unblock a single slot; body: `{ id, is_blocked, blocked_reason? }` |
| 🔐 POST | `/api/admin/slots` | `app/api/admin/slots/route.ts` | `availability` | Block-day: block all free (unbooked) slots on a given date; body: `{ date, blocked_reason? }` |
| 🔐 POST | `/api/admin/slots/generate` | `app/api/admin/slots/generate/route.ts` | `availability` | Generate slots for next N months (1–6); upsert with `ignoreDuplicates` |

---

## Admin Routes — Staff Management

Tables touched: `staff_profiles`, `visiting_specialists`, Supabase Auth Admin API.

**Note:** `GET /api/admin/staff/me` is an intentional auth exception — it validates a Bearer JWT directly without `verifyAdmin`, may return `profile: null` or an inactive profile so the UI can render the correct authentication state.

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 👑 GET | `/api/admin/staff` | `app/api/admin/staff/route.ts` | `allowedRoles: ["owner"]` | Staff list + linked specialist visit info per member; returns `auth_user_id` — see SEC-L-004 |
| 👑 POST | `/api/admin/staff` | `app/api/admin/staff/route.ts` | `allowedRoles: ["owner"]` | Creates Supabase Auth user + staff profile; cleanup on partial failure |
| 👑 PATCH | `/api/admin/staff` | `app/api/admin/staff/route.ts` | `allowedRoles: ["owner"]` | Update role, permissions, active status; self-protection rules enforced |
| 👑 POST | `/api/admin/staff/password` | `app/api/admin/staff/password/route.ts` | `allowedRoles: ["owner"]` | Owner resets any staff member's password via Admin Auth API |
| 🔒 GET | `/api/admin/staff/me` | `app/api/admin/staff/me/route.ts` | Custom Bearer → `auth.getUser` | Own profile; no `verifyAdmin`; may return `profile: null` or inactive profile; intentional design |

---

## Admin Routes — Blog Management

Permission key: `blog`. Tables touched: `blog_posts`, Supabase Storage `blog-images`.

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | All posts (all statuses); filters: status, search |
| 🔐 POST | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | Create blog post; slug uniqueness enforced |
| 🔐 PATCH | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | Update blog post fields; slug uniqueness enforced; auto `published_at` |
| 🔐 DELETE | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | Drafts only; published/archived posts blocked |
| 🔐 GET | `/api/admin/blog/[id]` | `app/api/admin/blog/[id]/route.ts` | `blog` | Single blog post by ID — `select("*")` |
| 🔐 POST | `/api/admin/blog/upload-image` | `app/api/admin/blog/upload-image/route.ts` | `blog` | Upload to `blog-images` bucket; 2 MB max; JPEG/PNG/WebP/GIF |

---

## Admin Routes — Shop / Orders / Products

Tables touched: `orders`, `order_items`, `products`. Storage: `product-images`.

**Note:** `GET /api/admin/orders` and `GET /api/admin/orders/[id]` use `select("*")` — responses include `receipt_token`. See SEC-M-002.

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/orders` | `app/api/admin/orders/route.ts` | `orders` | Orders list; `select("*")`; filters: status, fulfillment, payment_status, date range, search; includes `receipt_token` |
| 🔐 PATCH | `/api/admin/orders` | `app/api/admin/orders/route.ts` | `orders` | Update order/payment status; enforces status transition rules; reduces/restores product stock |
| 🔐 GET | `/api/admin/orders/[id]` | `app/api/admin/orders/[id]/route.ts` | `orders` | Single order + items; `select("*")` on both tables; includes `receipt_token` |
| 🔐 GET | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | All products including inactive/hidden |
| 🔐 POST | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | Create product; slug uniqueness enforced |
| 🔐 PATCH | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | Update product fields |
| 🔐 DELETE | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | Hard delete product |
| 🔐 POST | `/api/admin/products/upload-image` | `app/api/admin/products/upload-image/route.ts` | `shop` | Upload to `product-images` bucket; 2 MB max; JPEG/PNG/WebP/GIF |
| 🔐 GET | `/api/admin/shop/analytics` | `app/api/admin/shop/analytics/route.ts` | `shop_analytics` | Aggregated shop analytics; range: today/week/month/year/all; `topCustomers` includes unmasked `customer_phone` — see SEC-L-003 |

---

## Admin Routes — Payment Methods

Permission key: `payment_methods`. Tables touched: `payment_methods`. Storage: `payment-qr-codes`.

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | All payment methods ordered by `display_order` |
| 🔐 POST | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | Create payment method (bank/wallet/cash/other) |
| 🔐 PATCH | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | Update payment method fields |
| 🔐 DELETE | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | Hard delete payment method |
| 🔐 POST | `/api/admin/payment-methods/upload-qr` | `app/api/admin/payment-methods/upload-qr/route.ts` | `payment_methods` | Upload QR code image to `payment-qr-codes` bucket; 2 MB max; PNG/JPEG/WebP/GIF |

---

## Summary Statistics

| Category | Count |
|----------|------:|
| Route files | 38 |
| HTTP handlers (total) | 64 |
| — GET | 27 |
| — POST | 20 |
| — PATCH | 11 |
| — PUT | 1 |
| — DELETE | 5 |
| Public (no auth) handlers | 13 |
| `verifyAdmin` handlers (total) | 50 |
| — `allowedRoles: ["owner"]` | 5 |
| — inline `role === "owner"` after `verifyAdmin` | 2 |
| — permission key only (no owner restriction) | 43 |
| Custom auth handlers | 1 |
| Owner-only handlers (all mechanisms) | 7 |
| Linked-specialist scoped handlers | 14 |
| Handlers that 403-block linked specialists | 3 |
| Supabase Storage upload endpoints | 4 |
| Security observations recorded | 12 |

---

## Owner-Only Handler List

| Mechanism | Handler |
|-----------|---------|
| `allowedRoles: ["owner"]` | DELETE `/api/admin/patients` |
| `allowedRoles: ["owner"]` | GET `/api/admin/staff` |
| `allowedRoles: ["owner"]` | POST `/api/admin/staff` |
| `allowedRoles: ["owner"]` | PATCH `/api/admin/staff` |
| `allowedRoles: ["owner"]` | POST `/api/admin/staff/password` |
| inline `role === "owner"` | POST `/api/admin/specialists` |
| inline `role === "owner"` | DELETE `/api/admin/specialists` |

---

## Linked-Specialist Scoped Handler List

These 14 handlers filter or restrict data based on which specialist record the authenticated staff member is linked to. The filtering is performed after `verifyAdmin` using `isLinkedSpecialist`, `specialistOwnsBooking`, or `auth.profile.specialistIds`.

| Handler | Mechanism |
|---------|-----------|
| GET `/api/bookings` | Filtered to own `specialist_id` values |
| GET `/api/bookings/[id]` | `specialistOwnsBooking` — 404 if not owned |
| PATCH `/api/bookings/[id]` | `specialistOwnsBooking` — 404 if not owned |
| PUT `/api/bookings/[id]` | `specialistOwnsBooking` — 404 if not owned |
| GET `/api/admin/bookings/[id]/checkup` | `specialistOwnsBooking` — 404 if not owned |
| POST `/api/admin/bookings/[id]/checkup` | `specialistOwnsBooking` — 404 if not owned |
| PATCH `/api/admin/bookings/[id]/link` | `specialistOwnsBooking` — 404 if not owned |
| GET `/api/admin/patients` | Filtered to patients of own specialist's bookings |
| POST `/api/admin/patients/visits` | Patient must be in allowed-patient set |
| PATCH `/api/admin/patients/visits` | Patient must be in allowed-patient set |
| GET `/api/admin/specialists` | Filtered to own `specialist_id` values |
| PATCH `/api/admin/specialists` | Own specialist ID only; 404 otherwise |
| GET `/api/admin/specialist-bookings` | Filtered to own specialist IDs |
| POST `/api/admin/specialist-bookings` | `specialist_id` must be in own IDs |

**Handlers that explicitly 403-block linked specialists** (access denied entirely):

| Handler | Behavior |
|---------|---------|
| POST `/api/admin/patients` | 403 for linked specialists |
| PATCH `/api/admin/patients` | 403 for linked specialists |
| POST `/api/admin/patients/merge` | 403 for linked specialists |

---

## Permission Keys Referenced

| Key | Handlers that require it |
|-----|--------------------------|
| `bookings` | GET/PATCH/PUT `/api/bookings/[id]`, GET `/api/bookings`, GET/POST `/api/admin/bookings/[id]/checkup`, PATCH `/api/admin/bookings/[id]/link` |
| `patients` | GET/POST/PATCH `/api/admin/patients`, POST `/api/admin/patients/merge` |
| `patient_visits` | POST/PATCH `/api/admin/patients/visits` |
| `specialists` | GET/POST/PATCH/DELETE `/api/admin/specialists`, POST `/api/admin/specialists/upload-image` |
| `specialist_bookings` | GET/POST `/api/admin/specialist-bookings` |
| `availability` | GET/PATCH/POST `/api/admin/slots`, POST `/api/admin/slots/generate` |
| `blog` | GET/POST/PATCH/DELETE `/api/admin/blog`, GET `/api/admin/blog/[id]`, POST `/api/admin/blog/upload-image` |
| `orders` | GET/PATCH `/api/admin/orders`, GET `/api/admin/orders/[id]` |
| `shop` | GET/POST/PATCH/DELETE `/api/admin/products`, POST `/api/admin/products/upload-image` |
| `shop_analytics` | GET `/api/admin/shop/analytics` |
| `payment_methods` | GET/POST/PATCH/DELETE `/api/admin/payment-methods`, POST `/api/admin/payment-methods/upload-qr` |
| *(none — any active staff)* | GET `/api/admin/patients/identity-search`, GET `/api/admin/staff/me` |
| *(owner-only via allowedRoles)* | DELETE `/api/admin/patients`, GET/POST/PATCH `/api/admin/staff`, POST `/api/admin/staff/password` |
| *(owner-only via inline check)* | POST/DELETE `/api/admin/specialists` |

---

## Security Observations

Observations only. No remediation is applied in Phase 4. All findings are deferred to Phase 5.

Public access is not automatically a finding when it is intentional. Severity reflects actual risk, not mere information disclosure.

### MEDIUM

| ID | Route(s) | Finding |
|----|----------|---------|
| SEC-M-001 | `GET /api/specialists/[id]` | `select("*")` on `visiting_specialists` exposes internal fields to the public: `staff_profile_id` (reveals which staff member is linked to which specialist record), `slot_duration_minutes`, `max_patients`, `display_order`. No direct exploit chain — the UUID is not a credential — but the staff–specialist association is disclosed to anyone who queries a specialist by ID. Phase 5 should replace `select("*")` with an explicit public field allowlist. |
| SEC-M-002 | `GET /api/bookings`, `GET /api/bookings/[id]`, `GET /api/admin/orders`, `GET /api/admin/orders/[id]` | `receipt_token` is included in the admin response for all four handlers. Any staff member with the `bookings` or `orders` permission receives bearer tokens for all booking/order receipts — not restricted per patient. Staff have legitimate booking/order access, but bulk bearer-credential disclosure is not per-patient restricted. Phase 5 should evaluate whether admin views need `receipt_token` or whether it should be omitted from list/detail responses. |
| SEC-M-003 | `POST /api/bookings`, `POST /api/specialists/[id]/book`, `POST /api/orders` | No rate limiting or CAPTCHA on public mutation endpoints. All three are unauthenticated and accept arbitrary request volume — a spam or abuse vector for bogus bookings and orders. |
| SEC-M-004 | `POST /api/bookings`, `PATCH /api/bookings/[id]`, `PUT /api/bookings/[id]` | TOCTOU on slot reservation: the route reads the slot, checks `is_booked`, then updates with `.eq("is_booked", false)` as a guard. The guard is present but the row count of the UPDATE is not verified — a silent no-op is possible under high concurrency, allowing two requests to observe `is_booked = false` before either commits the update. |
| SEC-M-005 | `POST /api/admin/patients/merge` | No explicit database transaction wraps the merge operation, which spans `bookings`, `patient_visits`, and `patients` updates. A partial failure (network error, timeout) between steps leaves the database in an inconsistent state. The route's own error handling acknowledges this risk. |

### LOW

| ID | Route(s) | Finding |
|----|----------|---------|
| SEC-L-001 | `GET /api/admin/specialists`, `POST /api/admin/specialists`, `PATCH /api/admin/specialists`, `DELETE /api/admin/specialists` | All four handlers return `{ detail: error.message, code: error.code }` in the client response on 500 errors. Supabase error messages may expose table names, column names, or constraint names to authenticated staff. No credentials or patient data appear in typical Supabase errors; blast radius is limited to already-authenticated users with the `specialists` permission. |
| SEC-L-002 | Multiple admin routes | Most admin handlers accept ID values from query strings or request bodies without UUID format validation. An invalid UUID produces a Supabase-generated 404 or 500 rather than a clean validated 400. No authentication bypass is possible; the issue is operational noise and minor error-surface widening. |
| SEC-L-003 | `GET /api/admin/shop/analytics` | The `topCustomers` field in the analytics response includes unmasked `customer_phone` and `customer_name`. The `shop_analytics` permission grants access; the operational context exists, but phone number is more than needed for aggregated analytics. A masked or omitted phone would reduce PII exposure without losing analytical value. |
| SEC-L-004 | `GET /api/admin/staff` | The response includes `auth_user_id` (the Supabase Auth UUID) for each staff member. This is an owner-only endpoint with limited blast radius, but `auth_user_id` is an internal identifier that does not need to be surfaced in the staff list UI. |

### INFO

| ID | Route | Note |
|----|-------|------|
| SEC-I-001 | `GET /api/admin/slots` | `booking_summary` in the slot response includes `patient_phone` alongside `patient_name`, `id`, `status`, and `appointment_time`. Accessible to any `availability`-permission staff. Phone is operationally useful (last-minute patient contact for schedule changes) but goes beyond pure slot-management data. Intentional workflow design; flagged for privacy-minimization review in Phase 5. |
| SEC-I-002 | `GET /api/health/supabase` | The public health probe returns a `rowsFound` count from `available_slots`. Minor informational disclosure of slot inventory size. |
| SEC-I-003 | `GET /api/admin/patients/identity-search` | Returns `full_name` and `date_of_birth` unmasked by design — these fields are required for the identity-confirmation workflow (preventing duplicate patient creation). `patient_phone` and `email` are masked. Linked specialists are intentionally allowed. Not a vulnerability; documented here to avoid misclassification in future audits. |
