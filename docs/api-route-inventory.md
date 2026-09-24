# API Route Inventory

**Total route files: 38** | Last audited: Phase 8

---

## Legend

| Symbol | Meaning |
|--------|---------|
| 🔓 | Unauthenticated (public) |
| 🔑 | `verifyAdmin` — any active staff member |
| 🔐 | `verifyAdmin` + specific permission key |
| 👑 | `verifyAdmin` + `owner` role only |
| 🔒 | Custom auth (manual token check, no `verifyAdmin`) |

---

## Public Routes (No Authentication)

| Method | Path | File | Notes |
|--------|------|------|-------|
| 🔓 GET | `/api/health/supabase` | `app/api/health/supabase/route.ts` | DB connectivity probe; returns rowsFound count |
| 🔓 GET | `/api/slots` | `app/api/slots/route.ts` | Available booking slots for a date (`?date=YYYY-MM-DD`); excludes blocked |
| 🔓 GET | `/api/specialists` | `app/api/specialists/route.ts` | Active visiting specialists list |
| 🔓 GET | `/api/specialists/[id]` | `app/api/specialists/[id]/route.ts` | Single active specialist — `select("*")` |
| 🔓 GET | `/api/specialists/[id]/slots` | `app/api/specialists/[id]/slots/route.ts` | Time slot availability + specialist details |
| 🔓 POST | `/api/specialists/[id]/book` | `app/api/specialists/[id]/book/route.ts` | Patient-facing specialist booking; creates/matches patient; sends emails |
| 🔓 POST | `/api/bookings` | `app/api/bookings/route.ts` | Patient-facing general booking; slot reservation; creates/matches patient; sends emails |
| 🔓 POST | `/api/orders` | `app/api/orders/route.ts` | Patient-facing shop order; validates products/stock; sends emails |
| 🔓 GET | `/api/products` | `app/api/products/route.ts` | Active non-hidden products; filters: category, search, featured |
| 🔓 GET | `/api/products/[slug]` | `app/api/products/[slug]/route.ts` | Single active non-hidden product by slug — `select("*")` |
| 🔓 GET | `/api/blog` | `app/api/blog/route.ts` | Published blog posts; filters: search, category, limit, homepage |
| 🔓 GET | `/api/blog/[slug]` | `app/api/blog/[slug]/route.ts` | Single published blog post + recent/related posts — `select("*")` |
| 🔓 GET | `/api/receipt` | `app/api/receipt/route.ts` | Receipt data for order or booking by UUID; returns PII |

---

## Admin Routes — Booking Management

| Method | Path | File | Permission | Specialist Scoping |
|--------|------|------|------------|-------------------|
| 🔐 GET | `/api/bookings` | `app/api/bookings/route.ts` | `bookings` | ✅ filtered to own specialist bookings |
| 🔐 GET | `/api/bookings/[id]` | `app/api/bookings/[id]/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check |
| 🔐 PATCH | `/api/bookings/[id]` | `app/api/bookings/[id]/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check |
| 🔐 PUT | `/api/bookings/[id]` | `app/api/bookings/[id]/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check |
| 🔐 GET | `/api/admin/bookings/[id]/checkup` | `app/api/admin/bookings/[id]/checkup/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check |
| 🔐 POST | `/api/admin/bookings/[id]/checkup` | `app/api/admin/bookings/[id]/checkup/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check |
| 🔐 PATCH | `/api/admin/bookings/[id]/link` | `app/api/admin/bookings/[id]/link/route.ts` | `bookings` | ✅ `specialistOwnsBooking` check |

---

## Admin Routes — Patient Management

| Method | Path | File | Permission | Specialist Scoping |
|--------|------|------|------------|-------------------|
| 🔐 GET | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `patients` | ✅ filtered to own specialist's patients |
| 🔐 POST | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `patients` | ✅ **blocked** for linked specialists (403) |
| 🔐 PATCH | `/api/admin/patients` | `app/api/admin/patients/route.ts` | `patients` | ✅ **blocked** for linked specialists (403) |
| 🔑 GET | `/api/admin/patients/identity-search` | `app/api/admin/patients/identity-search/route.ts` | *(none)* | ✅ all active staff allowed; returns masked fields only |
| 🔐 POST | `/api/admin/patients/merge` | `app/api/admin/patients/merge/route.ts` | `patients` | ✅ **blocked** for linked specialists (403) |
| 🔐 POST | `/api/admin/patients/visits` | `app/api/admin/patients/visits/route.ts` | `patient_visits` | ✅ patient must be in allowed-patient set |
| 🔐 PATCH | `/api/admin/patients/visits` | `app/api/admin/patients/visits/route.ts` | `patient_visits` | ✅ patient must be in allowed-patient set |

---

## Admin Routes — Specialist Management

| Method | Path | File | Permission | Specialist Scoping |
|--------|------|------|------------|-------------------|
| 🔐 GET | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` | ✅ filtered to own specialist IDs |
| 👑 POST | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` | ✅ **owner only** |
| 🔐 PATCH | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` | ✅ must be own specialist ID |
| 👑 DELETE | `/api/admin/specialists` | `app/api/admin/specialists/route.ts` | `specialists` | ✅ **owner only** |
| 🔐 POST | `/api/admin/specialists/upload-image` | `app/api/admin/specialists/upload-image/route.ts` | `specialists` | — |
| 🔐 GET | `/api/admin/specialist-bookings` | `app/api/admin/specialist-bookings/route.ts` | `specialist_bookings` | ✅ filtered to own specialist IDs |
| 🔐 POST | `/api/admin/specialist-bookings` | `app/api/admin/specialist-bookings/route.ts` | `specialist_bookings` | ✅ specialist_id must be in own IDs |

---

## Admin Routes — Slot Management

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/slots` | `app/api/admin/slots/route.ts` | `availability` | All slots for a date + booking summaries |
| 🔐 PATCH | `/api/admin/slots` | `app/api/admin/slots/route.ts` | `availability` | Block/unblock single slot |
| 🔐 POST | `/api/admin/slots` | `app/api/admin/slots/route.ts` | `availability` | Block-day: block all free slots on a date |
| 🔐 POST | `/api/admin/slots/generate` | `app/api/admin/slots/generate/route.ts` | `availability` | Generate slots for next N months (1–6); upsert with ignoreDuplicates |

---

## Admin Routes — Staff Management

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 👑 GET | `/api/admin/staff` | `app/api/admin/staff/route.ts` | *(owner-only via allowedRoles)* | Staff list + linked specialist visits |
| 👑 POST | `/api/admin/staff` | `app/api/admin/staff/route.ts` | *(owner-only via allowedRoles)* | Create Supabase Auth user + staff profile |
| 👑 PATCH | `/api/admin/staff` | `app/api/admin/staff/route.ts` | *(owner-only via allowedRoles)* | Update role, permissions, active status |
| 👑 POST | `/api/admin/staff/password` | `app/api/admin/staff/password/route.ts` | *(owner-only via allowedRoles)* | Reset staff password via Admin Auth API |
| 🔒 GET | `/api/admin/staff/me` | `app/api/admin/staff/me/route.ts` | *(none)* | Own profile; custom token check; no `verifyAdmin` |

---

## Admin Routes — Blog Management

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | All posts (all statuses); filters: status, search |
| 🔐 POST | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | Create blog post; slug uniqueness enforced |
| 🔐 PATCH | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | Update blog post fields; slug uniqueness enforced |
| 🔐 DELETE | `/api/admin/blog` | `app/api/admin/blog/route.ts` | `blog` | Drafts only; published/archived must be archived first |
| 🔐 GET | `/api/admin/blog/[id]` | `app/api/admin/blog/[id]/route.ts` | `blog` | Single blog post by ID — `select("*")` |
| 🔐 POST | `/api/admin/blog/upload-image` | `app/api/admin/blog/upload-image/route.ts` | `blog` | Upload to `blog-images` bucket; 2 MB max; JPEG/PNG/WebP/GIF |

---

## Admin Routes — Shop / Orders / Products

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/orders` | `app/api/admin/orders/route.ts` | `orders` | Orders list; filters: status, fulfillment, payment_status, date range, search |
| 🔐 PATCH | `/api/admin/orders` | `app/api/admin/orders/route.ts` | `orders` | Update order/payment status; enforces transition rules; reduces/restores stock |
| 🔐 GET | `/api/admin/orders/[id]` | `app/api/admin/orders/[id]/route.ts` | `orders` | Order + items + returning-customer count |
| 🔐 GET | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | All products including inactive/hidden |
| 🔐 POST | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | Create product; slug uniqueness enforced |
| 🔐 PATCH | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | Update product |
| 🔐 DELETE | `/api/admin/products` | `app/api/admin/products/route.ts` | `shop` | Hard delete product |
| 🔐 POST | `/api/admin/products/upload-image` | `app/api/admin/products/upload-image/route.ts` | `shop` | Upload to `product-images` bucket; 2 MB max |
| 🔐 GET | `/api/admin/shop/analytics` | `app/api/admin/shop/analytics/route.ts` | `shop_analytics` | Aggregated shop analytics; range: today/week/month/year/all |

---

## Admin Routes — Payment Methods

| Method | Path | File | Permission | Notes |
|--------|------|------|------------|-------|
| 🔐 GET | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | All payment methods ordered by display_order |
| 🔐 POST | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | Create payment method (bank/wallet/cash/other) |
| 🔐 PATCH | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | Update payment method |
| 🔐 DELETE | `/api/admin/payment-methods` | `app/api/admin/payment-methods/route.ts` | `payment_methods` | Delete payment method |
| 🔐 POST | `/api/admin/payment-methods/upload-qr` | `app/api/admin/payment-methods/upload-qr/route.ts` | `payment_methods` | Upload QR image to `payment-qr-codes` bucket; 2 MB max |

---

## Summary Statistics

| Category | Count |
|----------|-------|
| Route files | 38 |
| Distinct HTTP handler methods | ~62 |
| Unauthenticated public routes | 13 |
| Admin routes (verifyAdmin) | ~46 |
| Owner-only routes | 5 |
| Custom auth routes | 1 |
| Supabase Storage upload endpoints | 4 |
| Routes with linked-specialist scoping | 20 |

---

## Permission Keys Referenced

| Key | Routes That Use It |
|-----|--------------------|
| `bookings` | GET/PATCH/PUT `/api/bookings/*`, checkup, link |
| `patients` | GET/POST/PATCH `/api/admin/patients`, merge |
| `patient_visits` | POST/PATCH `/api/admin/patients/visits` |
| `specialists` | GET/POST/PATCH/DELETE `/api/admin/specialists`, upload-image |
| `specialist_bookings` | GET/POST `/api/admin/specialist-bookings` |
| `availability` | GET/POST/PATCH `/api/admin/slots`, generate |
| `blog` | All `/api/admin/blog/*` |
| `orders` | GET/PATCH `/api/admin/orders`, GET `/api/admin/orders/[id]` |
| `shop` | All `/api/admin/products/*` |
| `shop_analytics` | GET `/api/admin/shop/analytics` |
| `payment_methods` | All `/api/admin/payment-methods/*` |
| *(none — auth only)* | GET `/api/admin/patients/identity-search` |
| *(owner-only role)* | All `/api/admin/staff/*`, POST/DELETE `/api/admin/specialists` |
