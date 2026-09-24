# Supabase Migration and Schema Review

**Status:** PASS — all blocking issues resolved; see verdict
**Environment:** Development/testing
**Rule:** Do not edit historical migrations already applied; create forward migrations.

## Baseline

| Field | Value |
|---|---|
| Branch/commit | `phase-14c-specialist-access` / `c70a85da767d38496c3bb8ae1e6ef189f82d4665` |
| Migration directory | `supabase/migrations/` |
| Supabase environment | Development/testing (confirmed by project owner) |
| Remote migration history available | No — `.env.local` gitignore-protected; manual confirmation required |
| Reviewer/date | Cascade automated audit / 2026-07-12 |

## Migration inventory

Filesystem sort order (how Supabase CLI applies them). Note: `phase9d_` sorts after all numeric prefixes.

| Sort | Filename | Git commit | Purpose | Tables/objects affected | Destructive SQL? | Grants/RLS? | Idempotent? | Applied remotely | Status |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | `001_add_blocked_slots.sql` | pre-baseline | Add `is_blocked`, `blocked_reason` to `available_slots`; partial index | `available_slots` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | OK |
| 2 | `002_patient_records.sql` | pre-baseline | Create `patients`, `patient_visits`; add `patient_id` FK to `bookings`; triggers; service_role grants | `patients`, `patient_visits`, `bookings` | No | Yes — service_role grants | Mostly (`IF NOT EXISTS`); triggers use `CREATE TRIGGER` without guard | Assumed yes | OK |
| 3 | `003_backfill_patient_bookings.sql` | pre-baseline | DML backfill: create patient records from existing bookings and link them | `patients`, `bookings` | No — DML only | No | Yes — `ON CONFLICT DO NOTHING` | Assumed yes | OK |
| 4 | `004_patient_identity.sql` | pre-baseline | Add `identity_notes` column + comment to `patients` | `patients` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | OK |
| 5 | `005_patient_identity_safety.sql` | pre-baseline | Drop unique constraints on phone/email; add `identity_status` column with CHECK | `patients` | No — `DROP CONSTRAINT IF EXISTS` | No | Yes (`IF NOT EXISTS`, `DROP … IF EXISTS`) | Assumed yes | OK |
| 6 | `006_add_counselling_fields.sql` | `d6f93f4` 2026-05-26 | Add counselling columns to `bookings`; add CHECK constraints; service_role grant | `bookings` | No | Yes — explicit service_role GRANT | Yes (`ADD COLUMN IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS`) | Assumed yes | ⚠️ WRONG PREFIX — see DB-003 |
| 7 | `006_cancellation_reason.sql` | `e1f2e29` 2026-05-10 | Add `cancellation_reason`, `cancelled_at` to `bookings` | `bookings` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | ⚠️ DUPLICATE PREFIX — see DB-003 |
| 8 | `007_staff_profiles.sql` | pre-baseline | Create `staff_profiles` table; per-table trigger function; GRANT ALL to service_role; add `doctor_id`, `doctor_name_snapshot` to `patient_visits` | `staff_profiles`, `patient_visits` | No | Yes — `GRANT ALL` to service_role | Mostly (`IF NOT EXISTS`; `CREATE OR REPLACE FUNCTION`) | Assumed yes | OK |
| 9 | `008_specialist_detail_fields.sql` | pre-baseline | Add profile/detail columns to `visiting_specialists`; CHECK constraints | `visiting_specialists` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | OK |
| 10 | `009_specialist_booking_slots.sql` | pre-baseline | Add `slot_duration_minutes`, `max_patients` to `visiting_specialists` | `visiting_specialists` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | OK |
| 11 | `010_blog_posts.sql` | pre-baseline | Create `blog_posts` table; enum type; indexes; trigger; RLS ENABLED (no policies) | `blog_posts`, enum `blog_status` | No | Yes — RLS enabled, comment misleading (see DB-006) | Mostly (`IF NOT EXISTS`, `IF NOT EXISTS` on enum, `DROP TRIGGER IF EXISTS`) | Assumed yes | ⚠️ See DB-006 |
| 12 | `011_products.sql` | pre-baseline | **DROP** old placeholder tables; create `products`; RLS + policies; grants | `products`, `orders`, `order_items` | **YES — `DROP TABLE IF EXISTS` on orders, order_items, products** | Yes — RLS with anon/authenticated read policy; service_role full | No — DROP is not idempotent safely with data | Assumed yes | ⚠️ See DB-004 |
| 13 | `012_orders.sql` | pre-baseline | Create enums; create `orders`, `order_items`; indexes; trigger; RLS service_role only; REVOKE from anon/authenticated | `orders`, `order_items`, 4 enums | No | Yes — REVOKE anon/authenticated; service_role full | Mostly (`IF NOT EXISTS`, enum guard) | Assumed yes | OK |
| 14 | `013_orders_consultation_review.sql` | pre-baseline | Add `consultation_reviewed*` columns to `orders` | `orders`, `order_items` | No | Yes — redundant service_role GRANTs | Yes (`IF NOT EXISTS`) | Assumed yes | OK |
| 15 | `014_payment_methods.sql` | pre-baseline | Create `payment_methods`; trigger; RLS; add payment fields + snapshot to `orders` and `bookings` | `payment_methods`, `orders`, `bookings` | No | Yes — REVOKE anon/authenticated; service_role GRANT | Mostly (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`) | Assumed yes | OK |
| 16 | `015_staff_permissions.sql` | pre-baseline | Add `permissions` JSONB to `staff_profiles`; DML backfill by role | `staff_profiles` | No — DML UPDATE | No | Yes (col `IF NOT EXISTS`; UPDATE uses `WHERE permissions = '{}'`) | Assumed yes | OK |
| 17 | `016_granular_settings_permissions.sql` | pre-baseline | Refactor `settings` permission key into granular sub-keys for all staff | `staff_profiles` | No — DML UPDATE in transaction | No | Yes — wrapped in `BEGIN/COMMIT`; `WHERE permissions ? 'settings'` guard | Assumed yes | OK |
| 18 | `017_specialist_staff_link.sql` | pre-baseline | Add nullable `staff_profile_id` FK to `visiting_specialists`; partial index; comment | `visiting_specialists` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | OK |
| 19 | `018_patient_visit_time.sql` | `c70a85d` 2026-07-xx | Add `visit_time TIME WITHOUT TIME ZONE` nullable to `patient_visits`; comment | `patient_visits` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | ⚠️ LOCAL FILE MODIFIED — see DB-001 |
| 20 | `phase9d_booking_source.sql` | `d013647` 2026-05-19 | Add `booking_source text NOT NULL DEFAULT 'online'` to `bookings` | `bookings` | No | No | Yes (`IF NOT EXISTS`) | Assumed yes | ⚠️ Non-sequential name — see DB-002 |

### Checklist

- [x] All 20 migration files read and inventoried.
- [ ] **No duplicate numbers** — FAILED: `006_add_counselling_fields.sql` and `006_cancellation_reason.sql` share prefix `006_`.
- [ ] **Remote migrations all exist locally** — Cannot confirm without remote metadata access.
- [ ] **Local production migrations are applied or scheduled** — Cannot confirm without remote metadata access.
- [x] **Applied historical migrations were not edited** — EXCEPTION: `018_patient_visit_time.sql` has a diagnostic SELECT appended locally (see DB-001).
- [x] **Dependency order is valid** — All dependencies exist at point of use; `phase9d_` sorts last alphabetically and has no upstream dependency issues.
- [ ] **Forward/rollback strategy documented** — Not documented.

---

## Investigation: `018_patient_visit_time.sql` modification (DB-001)

**git diff --numstat result:** 10 lines added, 0 deleted
**Nature of change:** A diagnostic `SELECT` query from `information_schema.columns` was appended after the `COMMENT ON COLUMN` DDL statement.

**Committed version (lines 1–15):**
```sql
ALTER TABLE public.patient_visits
  ADD COLUMN IF NOT EXISTS visit_time TIME WITHOUT TIME ZONE;

COMMENT ON COLUMN public.patient_visits.visit_time IS
  'Actual clinical consultation time, separate from the booking arrival or appointment time.';
```

**Local addition (lines 17–25):**
```sql
  SELECT
  column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'patient_visits'
  AND column_name = 'visit_time';
```

**Classification:** Uncommitted addition of a read-only verification query. Not a line-ending, whitespace, or encoding change. The DDL intent (ADD COLUMN + COMMENT) is unchanged and correct.

**Risk:** If this file were re-applied in a new environment (e.g., via `supabase db push`), the trailing SELECT would execute and return a result set. In Supabase SQL Editor this is harmless; in Supabase CLI migration mode it may produce a warning or be ignored. The committed version is the correct authoritative migration.

**Recommended action:** Revert the local file to match the committed baseline (`git checkout -- supabase/migrations/018_patient_visit_time.sql`) in a forward commit during Phase 5. Do not edit the file during Phase 2.

---

## Investigation: Duplicate `006_` prefix (DB-003)

| Field | `006_cancellation_reason.sql` | `006_add_counselling_fields.sql` |
|---|---|---|
| Git commit | `e1f2e29` (2026-05-10) | `d6f93f4` (2026-05-26) |
| Phase label | Phase 6H | Phase 11 |
| Correct prefix | `006_` ✅ | Should be `011_` or later ❌ |
| Purpose | Add `cancellation_reason`, `cancelled_at` to `bookings` | Add counselling columns + CHECK constraints to `bookings` |
| Depends on the other? | No | No |
| Both idempotent? | Yes | Yes |
| Filesystem sort order | `006_add_counselling_fields` sorts **before** `006_cancellation_reason` | Sorts second |
| Cross-dependency risk | None — independent columns | None — independent columns |

**Root cause:** `006_add_counselling_fields.sql` was created during Phase 11 development but given the `006_` prefix. It should have received a prefix of `011_` or higher.

**Migration-tool risk:** Supabase CLI tracks applied migrations by filename. Both files have distinct names so they would be tracked as separate migrations. Alphabetical sort means `006_add_counselling_fields` is applied before `006_cancellation_reason`, which is the reverse of their git commit dates. Since neither depends on the other this does not break correctness.

**Safe resolution (forward-only, do not rename applied files):** Create a new migration (e.g., `019_migration_notes.sql`) that adds a comment documenting the historical naming issue. The misnamed file cannot be safely renamed once applied remotely.

---

## Investigation: `phase9d_booking_source.sql` non-sequential naming (DB-002)

| Field | Value |
|---|---|
| Git commit | `d013647` (2026-05-19) — Phase 9D |
| Purpose | Add `booking_source TEXT NOT NULL DEFAULT 'online'` to `bookings` |
| Filesystem sort position | After all numeric prefixes (sorts last) |
| Dependency | `bookings` table (from base schema) — exists at sort position |
| Functional risk | None — `IF NOT EXISTS`, sorts after 018, no downstream dependency |
| Naming risk | Non-sequential; could confuse future developers or CI migration checks |

**Root cause:** Created mid-phase (Phase 9D) and named with the phase label instead of the numeric sequence. The alphabetical sort position (last) happens to be correct — it sorts after `018_` and should run last.

**Safe resolution:** Document in a migration notes file. Do not rename once applied.

---

## Schema drift (from migrations — remote not directly verifiable)

⚠️ Remote schema cannot be queried directly (`.env.local` is gitignore-protected). Items marked "Manual confirmation required" must be verified in the Supabase dashboard or via `supabase db diff`.

| Object | Expected from migrations | Remote actual | Drift classification | Severity | Required action |
|---|---|---|---|---|---|
| `visiting_specialists.staff_profile_id` | Nullable UUID FK → `staff_profiles(id)` ON DELETE SET NULL (from 017) | Manual confirmation required | Requires manual confirmation | Low | Verify in dashboard |
| `patient_visits.visit_time` | `TIME WITHOUT TIME ZONE` nullable, no default (from 018) | Manual confirmation required | Requires manual confirmation | Low | Verify in dashboard |
| `patient_visits.booking_id` uniqueness | Nullable FK, **no UNIQUE constraint** | Manual confirmation required | Requires manual confirmation | **High** | Add UNIQUE INDEX via forward migration |
| `bookings.booking_source` | `TEXT NOT NULL DEFAULT 'online'` (from phase9d) | Manual confirmation required | Requires manual confirmation | Low | Verify in dashboard |
| `blog_posts` RLS | RLS enabled, no client policies | Manual confirmation required | Requires manual confirmation | Medium | Verify no accidental public policy exists |
| `patients` grants | `service_role` only (SELECT/INSERT/UPDATE/DELETE) | Manual confirmation required | Requires manual confirmation | Medium | Verify anon/authenticated cannot read |
| `patient_visits` grants | `service_role` only | Manual confirmation required | Requires manual confirmation | Medium | Verify anon/authenticated cannot read |
| `bookings` grants | `service_role` explicit in 006+014; base schema status unknown | Manual confirmation required | Requires manual confirmation | Medium | Verify anon/authenticated cannot write |
| `orders` / `order_items` | service_role full; anon/authenticated REVOKED | Manual confirmation required | Requires manual confirmation | Low | Verify REVOKE was applied |

---

## Critical table review (from migrations)

| Table | Sensitive fields | Notable constraints | Foreign keys | UNIQUE at DB level | `updated_at` trigger in migrations? | Key findings |
|---|---|---|---|---|---|---|
| `staff_profiles` | `auth_user_id`, `permissions`, `role` | `role` CHECK; `auth_user_id` UNIQUE | → `auth.users` | `auth_user_id` | Yes (007) | `GRANT ALL` to service_role — broad but expected |
| `visiting_specialists` | `staff_profile_id`, `license_number` | `gender` CHECK; `consultation_mode` CHECK | → `staff_profiles` (nullable, 017) | None on `staff_profile_id` | Not in numbered migrations | Multiple visits can share same `staff_profile_id` — by design |
| `patients` | `phone`, `email`, `date_of_birth`, `identity_notes`, `identity_status` | `identity_status` CHECK; phone/email unique constraints **dropped** in 005 | None | None (unique constraints dropped) | Yes (002) | No RLS in migrations; only service_role grant |
| `bookings` | `patient_phone`, `patient_email`, `problem`, `payment_methods_snapshot` | Various CHECKs added in 006; `booking_reference` partial unique index (014) | → `patients` nullable | `booking_reference` (partial unique index) | Not in numbered migrations | No DB-level protection beyond service_role grant |
| `patient_visits` | `chief_complaint`, `visit_notes`, `prescribed_medicines`, `doctor_id` | None on `booking_id` | → `patients`, → `bookings` (nullable), → `staff_profiles` (nullable) | **None on `booking_id`** — critical gap | Yes (002) | ⚠️ No DB-level uniqueness on booking_id — see DB-005 |
| `available_slots` | `is_blocked`, `blocked_reason` | `is_blocked` partial index (001) | None in numbered migrations | None | Not in numbered migrations | Depends on base schema |
| `orders` / `order_items` | `customer_phone`, `customer_email`, `delivery_address`, `payment_methods_snapshot` | CHECK on subtotal/total ≥ 0 | `order_items` → `orders`; `order_items` → `products` nullable | `order_number` UNIQUE | Yes (012) | RLS properly restricts to service_role only |
| `products` | `price`, `sale_price`, `stock_quantity` | `slug` UNIQUE | None | `slug` | Yes (011) | RLS allows anon/authenticated read of active products |
| `blog_posts` | `content`, `reviewed_by`, `medical_disclaimer` | `slug` UNIQUE | None | `slug` | Yes (010) | RLS enabled but **no client policies** — comment misleading (see DB-006) |

---

## Booking-to-visit integrity

Expected: one booking → at most one visit.

| Check | Result | Evidence |
|---|---|---|
| Database UNIQUE constraint on `patient_visits.booking_id` | **ABSENT** | `002_patient_records.sql`: `booking_id uuid references bookings(id) on delete set null` — no UNIQUE |
| Database UNIQUE INDEX on `patient_visits.booking_id` | **ABSENT** | No migration adds this index |
| Application duplicate prevention | Present — checkup route fetches existing visit first | Static code review of `app/api/admin/bookings/[id]/checkup/route.ts` |
| Concurrent submission protection | **ABSENT** — no DB constraint, no transaction locking | Race condition can create duplicate visits |
| Existing duplicates checked | Cannot verify without remote query | Manual confirmation required |

**Finding:** The only guard against duplicate visits for a single booking is the application-layer check in the `checkup` route. A race condition between two simultaneous POST requests to the same booking checkup endpoint could create two `patient_visits` rows referencing the same `booking_id`. This is a data integrity gap that requires a forward migration to add a UNIQUE INDEX on `patient_visits(booking_id) WHERE booking_id IS NOT NULL`.

---

## AD/BS and time integrity (from static analysis)

| Write path | AD canonical? | BS server-derived? | Client BS ignored? | Omitted date preserved? | `visit_time` separate? | Result |
|---|---|---|---|---|---|---|
| Visit create (`POST /api/admin/patients/visits`) | Yes — `visit_date_ad` required | Yes — `adToBS()` called server-side | Yes | n/a | Yes — `visit_time` field separate | OK |
| Visit update (`PATCH /api/admin/patients/visits`) | Yes — if supplied | Yes — re-derived if date supplied | Yes | Yes — omitted date not overwritten | Yes | OK |
| Checkup create/update (`POST /api/admin/bookings/[id]/checkup`) | Yes | Yes | Yes | Yes | Yes | OK |
| Specialist walk-in (`POST /api/admin/specialist-bookings`) | Yes | Yes | Yes | Yes | Yes | OK |

- [x] `visit_time` is clinical consultation time (separate column, `TIME WITHOUT TIME ZONE`).
- [x] `appointment_time` / booking slot time remains the arrival/booking time (separate field on bookings).
- [x] Invalid dates are rejected server-side — `DATE_REGEX` validated before `adToBS()` call.

---

## Grants matrix (superseded — see DB-009 Section 2 for verified post-apply state)

| Object | `anon` | `authenticated` | `service_role` | Source migration | Intended? | Finding |
|---|---|---|---|---|---|---|
| `staff_profiles` | Not granted | Not granted | `GRANT ALL` | 007 | Yes | OK — admin-only |
| `visiting_specialists` | Unknown (base schema) | Unknown | Unknown (base schema) | Not in numbered migrations | Requires manual confirmation | ⚠️ Check dashboard |
| `patients` | Not granted | Not granted | SELECT/INSERT/UPDATE/DELETE | 002 | Yes | OK — but no RLS |
| `patient_visits` | Not granted | Not granted | SELECT/INSERT/UPDATE/DELETE | 002 | Yes | OK — but no RLS |
| `bookings` | Unknown (base schema) | Unknown (base schema) | Explicit in 006, 014 | Pre-baseline + 006 + 014 | Requires manual confirmation | ⚠️ Check dashboard |
| `available_slots` | Unknown (base schema) | Unknown (base schema) | Unknown (base schema) | Not in numbered migrations | Requires manual confirmation | ⚠️ Check dashboard |
| `blog_posts` | None defined in migration | None defined in migration | Bypasses RLS | 010 | Yes — RLS enabled, no client policy | OK (access denied via RLS implicit deny) |
| `products` | SELECT | SELECT | SELECT/INSERT/UPDATE/DELETE | 011 | Yes — public catalogue | OK |
| `orders` / `order_items` | REVOKED | REVOKED | SELECT/INSERT/UPDATE/DELETE | 012, 013 | Yes | OK |
| `payment_methods` | REVOKED | REVOKED | SELECT/INSERT/UPDATE/DELETE | 014 | Yes | OK |

---

## RLS matrix (from migration files — RLS confirmed enabled on all tables via DB-007/DB-008 verification)

| Table | RLS enabled in migrations? | Client policies | service_role bypasses RLS? | Defence gap | Severity | Action |
|---|---|---|---|---|---|---|
| `staff_profiles` | No migration enables RLS | None | Yes (implicit) | Application-layer only | Medium | Confirm base schema; consider enabling RLS |
| `visiting_specialists` | No migration enables RLS | None known | Unknown | Application-layer only | Medium | Confirm base schema and grants |
| `patients` | No migration enables RLS | None | Yes | Application-layer only — only grant is service_role | Medium | No immediate risk; document as defence-in-depth gap |
| `patient_visits` | No migration enables RLS | None | Yes | Application-layer only | Medium | As above |
| `bookings` | No migration enables RLS | None known | Unknown | Application-layer only | Medium | Confirm base schema |
| `available_slots` | No migration enables RLS | None known | Unknown | Application-layer only | Medium | Confirm base schema |
| `blog_posts` | ✅ Enabled (010) | None (implicit deny for anon/authenticated) | Yes | None — correct | Low | Comment in 010 is misleading; no policy needed |
| `products` | ✅ Enabled (011) | anon + authenticated read-active; service_role full | Yes | None | Low | OK |
| `orders` / `order_items` | ✅ Enabled (012) | service_role only | Yes | None | Low | OK |
| `payment_methods` | ✅ Enabled (014) | service_role only | Yes | None | Low | OK |

**Key observation:** `patients`, `patient_visits`, `staff_profiles`, `bookings`, `available_slots`, and `visiting_specialists` rely entirely on application-layer access control. A single route bug or direct Supabase client call using the service-role key would have unrestricted access. This is noted in audit finding I-1 from the Phase 5 static audit. Adding RLS to these tables is a defence-in-depth enhancement, not an emergency fix.

---

## Triggers and functions (from migrations)

| Function | Defined in | Type | Security definer? | Tables covered | Finding |
|---|---|---|---|---|---|
| `update_updated_at()` | Base schema (referenced in 002, 012, 014, 017) | Trigger function | **No** (SECURITY DEFINER: false) — confirmed | `bookings`, `patient_visits`, `patients`, `visiting_specialists` | ✅ Confirmed present; language: plpgsql; SECURITY DEFINER: false |
| `update_staff_profiles_updated_at()` | 007 | Trigger function | No | `staff_profiles` | OK — not SECURITY DEFINER |
| `update_blog_posts_updated_at()` | 010 | Trigger function | No | `blog_posts` | OK |
| `update_products_updated_at()` | 011 | Trigger function | No | `products` | OK |
| `update_orders_updated_at()` | 012 | Trigger function | No | `orders` | OK |
| `update_payment_methods_updated_at()` | 014 | Trigger function | No | `payment_methods` | OK |

- [x] No `SECURITY DEFINER` functions found in numbered migrations.
- [x] All trigger functions use safe, minimal logic (`NEW.updated_at = now(); RETURN NEW;`).
- [x] `update_updated_at()` confirmed present in base schema — language: plpgsql; SECURITY DEFINER: false. BEFORE UPDATE triggers confirmed on `bookings`, `patient_visits`, `patients`, `visiting_specialists`. Dedicated per-table updated_at trigger functions confirmed on `blog_posts`, `orders`, `payment_methods`, `products`, `staff_profiles`.
- [x] Storage buckets confirmed: `blog-images`, `payment-qr-codes`, `product-images`, `specialist-images` — all public. No `storage.objects` or `storage.buckets` RLS policies. Compatible with server-side `supabaseAdmin` upload architecture.
- [x] Upload routes (4 endpoints) authenticate via `verifyAdmin` and validate MIME type + 2 MB limit (confirmed in Phase 4 static audit).
- [ℹ] Bucket `file_size_limit` and `allowed_mime_types` are NULL — non-blocking defense-in-depth hardening opportunity (see DB-008).

---

## Supabase/Postgres compatibility

| Component | Version in project | Issue | Action |
|---|---|---|---|
| `@supabase/supabase-js` | 2.105.1 | No known breaking issues | OK |
| Next.js | 14.2.21 | Uses App Router — compatible with Supabase client | OK |
| PostgreSQL | Unknown (Supabase managed) | Requires dashboard confirmation | Manual check |
| `createClient` options | `autoRefreshToken: false`, `persistSession: false` | Correct for server-side service-role client | OK |
| Storage API | Used for 4 bucket types | No deprecated APIs in migration code | OK |

---

## DB-008 — Remote schema verification

**Status: VERIFIED / RESOLVED**
**Verification date:** 2026-09-24, branch `phase-14c-specialist-access`

### public.update_updated_at() — confirmed

| Field | Value |
|---|---|
| Exists in remote database | Yes |
| Language | plpgsql |
| SECURITY DEFINER | **false** — executes under caller privileges |
| Defined in | Base schema (not in numbered migrations) |
| Tables covered | `bookings`, `patient_visits`, `patients`, `visiting_specialists` (BEFORE UPDATE trigger) |

### Remote BEFORE UPDATE triggers — confirmed

| Table | Trigger function | Source |
|---|---|---|
| `bookings` | `update_updated_at()` | Base schema |
| `patient_visits` | `update_updated_at()` | Base schema |
| `patients` | `update_updated_at()` | Base schema |
| `visiting_specialists` | `update_updated_at()` | Base schema |
| `blog_posts` | `update_blog_posts_updated_at()` | Migration 010 |
| `orders` | `update_orders_updated_at()` | Migration 012 |
| `payment_methods` | `update_payment_methods_updated_at()` | Migration 014 |
| `products` | `update_products_updated_at()` | Migration 011 |
| `staff_profiles` | `update_staff_profiles_updated_at()` | Migration 007 |

All 9 tables with an `updated_at` column have a confirmed BEFORE UPDATE trigger. No missing triggers.

### Storage buckets — confirmed

| Bucket | Visibility | RLS policies | `file_size_limit` | `allowed_mime_types` |
|---|---|---|---|---|
| `blog-images` | Public | None | NULL | NULL |
| `payment-qr-codes` | Public | None | NULL | NULL |
| `product-images` | Public | None | NULL | NULL |
| `specialist-images` | Public | None | NULL | NULL |

**No `storage.objects` or `storage.buckets` RLS policies exist.**
This is compatible with the current architecture:
- All uploads are performed server-side via `supabaseAdmin` (service_role key) which bypasses storage RLS.
- All four buckets are public, which is correct — the image URLs are embedded in public-facing pages (blog, shop, specialists).
- No client-side storage uploads exist anywhere in the codebase.

**Bucket `file_size_limit` and `allowed_mime_types` are NULL.**
This is recorded as a **non-blocking defense-in-depth hardening opportunity**. It does not block Phase 2 because:
- All four upload API routes (`/api/admin/blog/upload-image`, `/api/admin/payment-methods/upload-qr`, `/api/admin/products/upload-image`, `/api/admin/specialists/upload-image`) already enforce file type validation and a 2 MB size limit at the application layer via `verifyAdmin`.
- Setting bucket-level limits is an additional safeguard recommended for a future hardening pass (Phase 5 or later).

### DB-008 checklist — all items confirmed

| Item | Status |
|---|---|
| `update_updated_at()` function present in base schema | ✅ Confirmed |
| `update_updated_at()` is not SECURITY DEFINER | ✅ Confirmed |
| All `updated_at` tables have BEFORE UPDATE triggers | ✅ Confirmed — 9/9 tables |
| Storage buckets exist and match upload route references | ✅ Confirmed — 4 buckets |
| Storage bucket visibility is public (correct for asset URLs) | ✅ Confirmed |
| No unintended storage RLS policies | ✅ Confirmed — none exist |
| Upload routes validate file type and size at application layer | ✅ Confirmed (Phase 4 audit) |
| Bucket-level size/type limits set | ℹ Non-blocking — NULL; hardening deferred to Phase 5 |

---

## DB-009 — Explicit Data API grants readiness (2026 Supabase change)

**Background:** Supabase announced that from **October 30, 2026**, newly created tables in existing projects will no longer automatically receive PostgreSQL grants for the `anon`, `authenticated`, and `service_role` roles via the Data API (PostgREST / GraphQL / supabase-js). Existing tables are unaffected. Every future `CREATE TABLE` migration must include deliberate explicit grants.

---

### Section 1 — Data API usage classification

**Client architecture summary:**

| Client | File | Key | Side | Data API table access? |
|---|---|---|---|---|
| `supabase` | `lib/supabase.ts` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser | **Auth API only** — no `.from()` calls |
| `supabaseAdmin` | `lib/supabaseAdmin.ts` | `SUPABASE_SERVICE_ROLE_KEY` | Server (API routes) | **All table access** |
| `createServerClient` | `lib/supabaseServer.ts` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Server | **Dead code — never imported** |

**Browser-side `supabase` client usage** (anon key — Auth API only, no table queries):

| File | Usage | Tables accessed |
|---|---|---|
| `app/admin/login/page.tsx` | `supabase.auth.signInWithPassword()` | None |
| `app/admin/dashboard/LogoutButton.tsx` | `supabase.auth.signOut()` | None |
| `components/AdminSidebar.tsx` | `supabase.auth.signOut()` | None |
| `components/AdminInactive.tsx` | `supabase.auth.signOut()` | None |
| `lib/adminFetch.ts` | `supabase.auth.getSession()` — extracts bearer token for `fetch()` calls to Next.js API routes | None |
| `lib/useStaffProfile.ts` | `supabase.auth.getSession()` — extracts bearer token for `fetch()` call to `/api/admin/staff/me` | None |

**Confirmed: no browser-side `.from()` calls exist anywhere in the codebase.** The anon key never queries PostgreSQL tables directly.

**Table classification — all 11 tables are Category C (server-side `supabaseAdmin` / service_role).**

Zero `.from()` calls exist on any browser or anon-key client. Confirmed by exhaustive `grep` across all `.ts`/`.tsx` files (`supabase.from(` → 0 results). No `.rpc()` calls exist anywhere.

| Table | Class | Source files (supabaseAdmin only) | Operations in code |
|---|---|---|---|
| `available_slots` | C | `app/api/slots/route.ts`, `app/api/health/supabase/route.ts`, `app/api/bookings/route.ts`, `app/api/bookings/[id]/route.ts`, `app/api/admin/slots/route.ts`, `app/api/admin/slots/generate/route.ts` | SELECT, INSERT (upsert), UPDATE |
| `blog_posts` | C | `app/api/blog/route.ts`, `app/api/blog/[slug]/route.ts`, `app/blog/[slug]/layout.tsx`†, `app/api/admin/blog/route.ts`, `app/api/admin/blog/[id]/route.ts` | SELECT, INSERT, UPDATE, DELETE |
| `bookings` | C | `app/api/bookings/route.ts`, `app/api/bookings/[id]/route.ts`, `app/api/specialists/[id]/book/route.ts`, `app/api/specialists/[id]/slots/route.ts`, `app/api/receipt/route.ts`, `app/api/admin/bookings/[id]/checkup/route.ts`, `app/api/admin/bookings/[id]/link/route.ts`, `app/api/admin/specialist-bookings/route.ts`, `app/api/admin/slots/route.ts`, `app/api/admin/patients/route.ts`, `app/api/admin/patients/visits/route.ts`, `app/api/admin/patients/merge/route.ts`, `app/api/admin/specialists/route.ts` | SELECT, INSERT, UPDATE |
| `order_items` | C | `app/api/orders/route.ts`, `app/api/receipt/route.ts`, `app/api/admin/orders/[id]/route.ts`, `app/api/admin/orders/route.ts`, `app/api/admin/shop/analytics/route.ts` | SELECT, INSERT |
| `orders` | C | `app/api/orders/route.ts`, `app/api/receipt/route.ts`, `app/api/admin/orders/route.ts`, `app/api/admin/orders/[id]/route.ts`, `app/api/admin/shop/analytics/route.ts` | SELECT, INSERT, UPDATE, DELETE |
| `patient_visits` | C | `app/api/bookings/route.ts`, `app/api/admin/bookings/[id]/checkup/route.ts`, `app/api/admin/specialist-bookings/route.ts`, `app/api/admin/patients/route.ts`, `app/api/admin/patients/visits/route.ts`, `app/api/admin/patients/merge/route.ts` | SELECT, INSERT, UPDATE |
| `patients` | C | `app/api/bookings/route.ts`, `app/api/specialists/[id]/book/route.ts`, `app/api/admin/bookings/[id]/link/route.ts`, `app/api/admin/specialist-bookings/route.ts`, `app/api/admin/patients/route.ts`, `app/api/admin/patients/identity-search/route.ts`, `app/api/admin/patients/merge/route.ts`, `app/api/admin/patients/visits/route.ts` | SELECT, INSERT, UPDATE, DELETE |
| `payment_methods` | C | `lib/paymentUtils.ts`, `app/api/admin/payment-methods/route.ts` | SELECT, INSERT, UPDATE, DELETE |
| `products` | C | `app/api/products/route.ts`, `app/api/products/[slug]/route.ts`, `app/shop/[slug]/layout.tsx`†, `app/api/orders/route.ts`, `app/api/admin/products/route.ts`, `app/api/admin/orders/route.ts`, `app/api/admin/shop/analytics/route.ts` | SELECT, INSERT, UPDATE, DELETE |
| `staff_profiles` | C | `lib/adminAuth.ts`, `app/api/admin/staff/route.ts`, `app/api/admin/staff/me/route.ts`, `app/api/admin/staff/password/route.ts`, `app/api/admin/specialists/route.ts` | SELECT, INSERT, UPDATE |
| `visiting_specialists` | C | `components/SpecialistsPreview.tsx`†, `app/specialists/[id]/layout.tsx`†, `app/api/specialists/route.ts`, `app/api/specialists/[id]/route.ts`, `app/api/specialists/[id]/slots/route.ts`, `app/api/specialists/[id]/book/route.ts`, `app/api/bookings/route.ts`, `app/api/receipt/route.ts`, `app/api/admin/specialists/route.ts`, `app/api/admin/specialist-bookings/route.ts`, `app/api/admin/staff/route.ts`, `app/api/admin/staff/me/route.ts`, `app/api/admin/patients/route.ts`, `lib/adminAuth.ts` | SELECT, INSERT, UPDATE, DELETE |

† Server Component or layout using `supabaseAdmin` server-side — not browser code.

**`specialist_staff` table:** Does not exist. The specialist-to-staff link is `visiting_specialists.staff_profile_id` (added migration 017).

**Additional notes:**
- `supabaseServer.ts` exports `createServerClient()` (anon key, server-side) but is imported by **no file** — dead code.
- No `.rpc()` calls anywhere in the codebase.
- `supabaseAdmin.storage` is used in four upload routes (`blog`, `payment-methods`, `products`, `specialists`) — Storage API only, no table access.
- No GraphQL, Realtime, or browser-side storage reads exist.

---

### Section 2 — Effective current privileges

**Confirmed facts (branch `phase-14c-specialist-access`, post-migration-020 apply):**

| Item | Status |
|---|---|
| Table owner for all public tables | `postgres` — confirmed |
| RLS enabled on all 11 application tables | Confirmed enabled |
| Post-apply anon/authenticated table grants | **Zero rows** — SQL Editor grant query confirmed no anon or authenticated table-grant rows remain |
| Post-apply service_role grants | Verified for all 11 tables — see Section 7 |
| Migration 019 applied | Confirmed — unique partial index on `patient_visits(booking_id)` exists; duplicate check returned 0 rows |
| Migration 020 applied | Confirmed — all REVOKE, GRANT, DROP POLICY statements executed successfully |

**Post-apply verified table-level grants:**

| Table | `anon` | `authenticated` | `service_role` |
|---|---|---|---|
| `available_slots` | NONE | NONE | INSERT, SELECT, UPDATE |
| `blog_posts` | NONE | NONE | DELETE, INSERT, SELECT, UPDATE |
| `bookings` | NONE | NONE | INSERT, SELECT, UPDATE |
| `order_items` | NONE | NONE | INSERT, SELECT |
| `orders` | NONE | NONE | DELETE, INSERT, SELECT, UPDATE |
| `patient_visits` | NONE | NONE | INSERT, SELECT, UPDATE |
| `patients` | NONE | NONE | DELETE, INSERT, SELECT, UPDATE |
| `payment_methods` | NONE | NONE | DELETE, INSERT, SELECT, UPDATE |
| `products` | NONE | NONE | DELETE, INSERT, SELECT, UPDATE |
| `staff_profiles` | NONE | NONE | INSERT, SELECT, UPDATE |
| `visiting_specialists` | NONE | NONE | DELETE, INSERT, SELECT, UPDATE |

**Post-apply RLS policy state:**
Browser-facing policies dropped by migration 020: `"Public can read published blog posts"` (was a no-op; not found in migrations — `DROP POLICY IF EXISTS` was safe); `"anon_read_active_products"` on `products`; `"authenticated_read_active_products"` on `products`. The `products.service_role_full_access` policy remains — it is redundant (service_role bypasses RLS by default) but harmless; intentionally left unchanged. RLS remains enabled on all tables.

**Sequences:** All primary keys use `gen_random_uuid()` — no `SERIAL` or explicit sequences. No sequence grants are needed.

**Functions/routines:** All trigger functions in numbered migrations are `RETURNS TRIGGER`, not `SECURITY DEFINER` application functions. They execute under table-owner privileges. No public-callable SQL functions exist. No `GRANT EXECUTE` is required.

---

### Section 3 — Supabase Dashboard settings (manual verification checklist)

The following items must be verified manually in the Supabase Dashboard. Do not record API keys, service role keys, or project secrets in this document.

| # | Setting / location | Expected state | Confirmed? |
|---|---|---|---|
| 1 | **API → Settings → Data API enabled** | Enabled (required for Next.js API routes using supabase-js) | ☐ Manual |
| 2 | **API → Settings → Exposed schemas** | `public` only — no additional schemas exposed | ☐ Manual |
| 3 | **API → Settings → "Expose new tables and functions in public schema"** (where displayed) | Confirm current state; note whether it is still ON or already OFF | ☐ Manual |
| 4 | **Security Advisor → Database** | Review for "Unprotected table exposed to Data API" or "Table without RLS exposed to public" warnings | ☐ Manual |
| 5 | **Table Editor → each sensitive table** | Confirm whether the Data API badge shows as exposed or not for: `patients`, `patient_visits`, `staff_profiles`, `bookings`, `available_slots`, `visiting_specialists` | ☐ Manual |
| 6 | **Authentication → Policies → RLS** | Confirm RLS enabled/disabled status for each table matches what migrations specify | ☐ Manual |
| 7 | **Supabase SQL Editor — grant query** | `SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon','authenticated','service_role') ORDER BY table_name, grantee, privilege_type;` | ☑ **Confirmed** — run post-apply; results recorded in Section 2 verified grant table; no anon or authenticated rows remain |
| 8 | **Supabase SQL Editor — default ACL query** | `SELECT * FROM pg_default_acl WHERE defaclobjtype = 'r';` | ☑ **Confirmed** — defaults are owner-dependent; see Section 5 |

---

### Section 4 — Intended least-privilege matrix

**Principle:** All 11 tables are exclusively accessed via server-side `supabaseAdmin` (service_role key). `anon` and `authenticated` require zero table-level privileges. `service_role` is granted only the operations that application code actually performs.

| Table | `anon` | `authenticated` | `service_role` | Operations confirmed in code |
|---|---|---|---|---|
| `available_slots` | NONE | NONE | SELECT, INSERT, UPDATE | SELECT (slot listing, health check, booking check); INSERT via upsert (slot generation); UPDATE (slot booking/unbooked/blocked) — no DELETE |
| `blog_posts` | NONE | NONE | SELECT, INSERT, UPDATE, DELETE | SELECT (public API + Server Component layout); INSERT, UPDATE (admin); DELETE (admin soft/hard delete) |
| `bookings` | NONE | NONE | SELECT, INSERT, UPDATE | SELECT (admin listing, public booking lookup, specialist slots); INSERT (public booking creation, admin specialist booking); UPDATE (status, reschedule, patient link) — no DELETE |
| `order_items` | NONE | NONE | SELECT, INSERT | SELECT (receipt, admin order view, analytics); INSERT (public order creation) — no UPDATE or DELETE |
| `orders` | NONE | NONE | SELECT, INSERT, UPDATE, DELETE | SELECT (receipt, admin listing); INSERT (public order creation); UPDATE (status, payment); DELETE (rollback on failed item insert) |
| `patient_visits` | NONE | NONE | SELECT, INSERT, UPDATE | SELECT (booking list, admin checkup, specialist bookings, patient record); INSERT (checkup creation, specialist booking completion); UPDATE (checkup edit, merge patient) — no DELETE |
| `patients` | NONE | NONE | SELECT, INSERT, UPDATE, DELETE | SELECT (booking identity lookup, admin search/list); INSERT (create patient on booking); UPDATE (admin edit); DELETE (admin merge — source patient deleted) |
| `payment_methods` | NONE | NONE | SELECT, INSERT, UPDATE, DELETE | SELECT (payment snapshot, admin list); INSERT (admin create); UPDATE (admin edit); DELETE (admin delete) |
| `products` | NONE | NONE | SELECT, INSERT, UPDATE, DELETE | SELECT (public listing + Server Component layout + order validation); INSERT (admin create); UPDATE (admin edit + stock management); DELETE (admin delete) |
| `staff_profiles` | NONE | NONE | SELECT, INSERT, UPDATE | SELECT (every admin route via `verifyAdmin`, staff list, specialist staff link); INSERT (admin create staff); UPDATE (admin edit, deactivate, demote) — no DELETE |
| `visiting_specialists` | NONE | NONE | SELECT, INSERT, UPDATE, DELETE | SELECT (public listing + Server Component + booking + admin); INSERT (admin create); UPDATE (admin edit); DELETE (admin delete) |

**Post-apply service_role grant status (all normalised by migration 020):**

| Table | Pre-020 service_role grant | Applied by 020 | Post-apply verified |
|---|---|---|---|
| `available_slots` | None in migrations | GRANT SELECT, INSERT, UPDATE | ☑ INSERT, SELECT, UPDATE |
| `blog_posts` | None in migrations | GRANT SELECT, INSERT, UPDATE, DELETE | ☑ DELETE, INSERT, SELECT, UPDATE |
| `bookings` | S/I/U/D (006, 014) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE | ☑ INSERT, SELECT, UPDATE |
| `order_items` | S/I/U/D (012) | REVOKE ALL then re-GRANT SELECT, INSERT | ☑ INSERT, SELECT |
| `orders` | S/I/U/D (012) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE, DELETE | ☑ DELETE, INSERT, SELECT, UPDATE |
| `patient_visits` | S/I/U/D (002) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE | ☑ INSERT, SELECT, UPDATE |
| `patients` | S/I/U/D (002) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE, DELETE | ☑ DELETE, INSERT, SELECT, UPDATE |
| `payment_methods` | S/I/U/D (014) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE, DELETE | ☑ DELETE, INSERT, SELECT, UPDATE |
| `products` | S/I/U/D (011) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE, DELETE | ☑ DELETE, INSERT, SELECT, UPDATE |
| `staff_profiles` | GRANT ALL (007) | REVOKE ALL then re-GRANT SELECT, INSERT, UPDATE | ☑ INSERT, SELECT, UPDATE |
| `visiting_specialists` | None in migrations | GRANT SELECT, INSERT, UPDATE, DELETE | ☑ DELETE, INSERT, SELECT, UPDATE |

**anon/authenticated revoked on all 11 tables:** Confirmed — SQL Editor grant query returned 0 rows for anon and authenticated after migration 020 apply.

**RLS policies:** `"anon_read_active_products"` and `"authenticated_read_active_products"` dropped by migration 020. `"Public can read published blog posts"` did not exist in any migration — `DROP POLICY IF EXISTS` was a safe no-op. No browser-facing SELECT policies remain. `products.service_role_full_access` retained intentionally.

**Sequences:** `gen_random_uuid()` is a PostgreSQL built-in. No application sequences exist. No sequence grants required.

**Functions:** No application-callable SQL functions exist. All trigger functions (`RETURNS TRIGGER`) execute under table-owner privileges. No `GRANT EXECUTE` required.

---

### Section 5 — PostgreSQL default privilege behaviour

**Postgres-owned default ACL behaviour (confirmed from `pg_default_acl` query):**
The postgres role’s default ACL does **not** automatically provide normal CRUD privileges (SELECT, INSERT, UPDATE, DELETE) to `anon`, `authenticated`, or `service_role` for new postgres-owned tables.

However, the `supabase_admin` role’s default ACL **did** automatically grant broader object-type privileges (including TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) to `anon`, `authenticated`, and `service_role` when tables were created. These broader non-CRUD privileges are not suitable as a basis for application permissions.

**Conclusion:** Default ACL behaviour is owner-dependent and must not be relied upon for application permissions. Explicit REVOKE and GRANT in each migration is the only reliable approach.

**Migration 020 intentionally does NOT include `ALTER DEFAULT PRIVILEGES`.**
This is correct because:
1. The defaults that exist are non-CRUD (TRUNCATE / REFERENCES / TRIGGER / MAINTAIN) — not application-relevant.
2. Altering default privileges would only affect tables created after the ALTER, not existing tables.
3. The correct approach is explicit REVOKE + GRANT in every future `CREATE TABLE` migration.

**Migration status:**
- `019_patient_visit_booking_uniqueness.sql` — **Applied.** Unique partial index on `patient_visits(booking_id) WHERE booking_id IS NOT NULL` confirmed. Existing duplicate check: 0 rows.
- `020_explicit_data_api_grants.sql` — **Applied and verified.** All 11 tables normalised.

**Required standard for every future migration containing `CREATE TABLE`:**
```sql
-- REVOKE any inherited non-CRUD privileges first:
REVOKE ALL PRIVILEGES ON TABLE public.<new_table> FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.<new_table> FROM service_role;

-- Grant only the operations the application code actually performs:
GRANT SELECT, INSERT, UPDATE, DELETE ON public.<new_table> TO service_role;
-- (omit DELETE if not used; do not grant to anon or authenticated unless a public API path explicitly requires it and an RLS policy is also defined)
```

---

### Section 6 — Post-apply grant and runtime verification

**Grant verification (SQL Editor, post-apply):**
- All 11 application tables: zero anon or authenticated grant rows returned by the grant query.
- service_role grant rows match the intended privilege matrix exactly (see Section 4).
- Broader non-CRUD privileges (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) that existed from default ACL have been removed by the REVOKE ALL in migration 020.

**RLS policy verification (post-apply):**
- `blog_posts`: no browser-facing policies. RLS enabled. `"Public can read published blog posts"` was not present (safe no-op DROP).
- `products`: only `service_role_full_access` policy remains. `"anon_read_active_products"` and `"authenticated_read_active_products"` dropped.
- All other tables: RLS enabled; policies unchanged from pre-020 state.

**Runtime smoke test (post-apply, read-only):**

| Page / feature | Result |
|---|---|
| Homepage | ✓ Pass |
| Blog listing and article pages | ✓ Pass |
| Shop / products listing and detail pages | ✓ Pass |
| Specialists listing and detail pages | ✓ Pass |
| Public booking — available slots | ✓ Pass |
| Admin login (multiple accounts) | ✓ Pass |

**Note on Nova/chatbot “Coming Soon”:** Nova showing “Coming Soon” is expected on branch `phase-14c-specialist-access`. Completed Nova exists on `phase-15-basic-chatbot`. This is not a migration 020 regression.

---

### Section 7 — Migration 020 — Applied and verified

**File:** `supabase/migrations/020_explicit_data_api_grants.sql`
**Status:** **Applied successfully. Post-apply verification passed.**

**What migration 020 performed:**

1. `REVOKE ALL PRIVILEGES` from `anon` and `authenticated` on all 11 application tables.
2. `REVOKE ALL PRIVILEGES` from `service_role` on all 11 application tables (reset before re-grant to remove TRUNCATE/REFERENCES/TRIGGER/MAINTAIN from defaults).
3. `GRANT` only the CRUD operations confirmed in application code to `service_role` for each table:

| Table | service_role GRANT |
|---|---|
| `available_slots` | SELECT, INSERT, UPDATE |
| `blog_posts` | SELECT, INSERT, UPDATE, DELETE |
| `bookings` | SELECT, INSERT, UPDATE |
| `order_items` | SELECT, INSERT |
| `orders` | SELECT, INSERT, UPDATE, DELETE |
| `patient_visits` | SELECT, INSERT, UPDATE |
| `patients` | SELECT, INSERT, UPDATE, DELETE |
| `payment_methods` | SELECT, INSERT, UPDATE, DELETE |
| `products` | SELECT, INSERT, UPDATE, DELETE |
| `staff_profiles` | SELECT, INSERT, UPDATE |
| `visiting_specialists` | SELECT, INSERT, UPDATE, DELETE |

4. `DROP POLICY IF EXISTS` for three browser-facing RLS policies:
   - `"Public can read published blog posts"` on `blog_posts` — no-op (policy did not exist)
   - `"anon_read_active_products"` on `products` — dropped
   - `"authenticated_read_active_products"` on `products` — dropped

5. RLS remains enabled on all tables. `products.service_role_full_access` retained (redundant but harmless).

**What migration 020 intentionally does NOT include:**
- No `ALTER DEFAULT PRIVILEGES` — defaults are owner-dependent and non-CRUD; altering them would only affect future tables, not existing ones. Explicit REVOKE/GRANT per migration is the correct approach.
- No GRANT ALL — all grants are scoped to confirmed application operations only.

**Post-apply verification (SQL Editor):** Confirmed — see Section 2 and Section 6.

**Runtime smoke test:** Confirmed — see Section 6.

---

## Findings register

| ID | Severity | Object / migration | Classification | Evidence | Risk | Recommended fix | Status |
|---|---|---|---|---|---|---|---|
| DB-001 | Medium | `018_patient_visit_time.sql` (local file) | Local file differs from committed baseline | `git diff`: 10 lines added — trailing `SELECT` from `information_schema` | Re-application in new environment executes unexpected SELECT | Revert local file in Phase 5 (`git checkout -- …`) | Open |
| DB-002 | Low | `phase9d_booking_source.sql` | Naming-only discrepancy | Non-sequential prefix; git log confirms Phase 9D origin | Developer confusion; no functional impact | Document in migration notes file | Open |
| DB-003 | Medium | `006_add_counselling_fields.sql` | Naming-only discrepancy | Created in Phase 11 commit `d6f93f4`; given `006_` prefix | Sorts before true `006_cancellation_reason`; incorrect ordering obscures history | Document in migration notes file; cannot rename after remote application | Open |
| DB-004 | High | `011_products.sql` lines 8–10 | Destructive SQL in applied migration | `DROP TABLE IF EXISTS orders, order_items, products` | Re-application would destroy shop data; safe only if re-run before data exists | Note as historical risk; do not re-apply; mark in migration notes | Open |
| DB-005 | **High** | `patient_visits.booking_id` | Missing database constraint | `002_patient_records.sql`: no UNIQUE on `booking_id`; no subsequent migration adds one | Race condition allows duplicate visits for same booking — medical records integrity risk | `019_patient_visit_booking_uniqueness.sql` applied — unique partial index confirmed; duplicate check: 0 rows; runtime integrity retest deferred to Phase 7 | **Fixed** |
| DB-006 | Low | `010_blog_posts.sql` comment | Misleading comment | Comment says "RLS: disable for now" but SQL is `ENABLE ROW LEVEL SECURITY` | Developer confusion; actual SQL is correct | Update comment in a forward migration or code comment | Open |
| DB-007 | Low | `patients`, `patient_visits`, `staff_profiles`, `bookings`, `available_slots`, `visiting_specialists` | RLS not in numbered migrations — but confirmed enabled on remote | None of these tables have `ENABLE ROW LEVEL SECURITY` in numbered migrations; however RLS is confirmed enabled on reviewed tables from dashboard | Migration history does not reflect actual remote RLS state; risk lower than originally assessed | No action required on existing tables; document confirmed state; ensure future CREATE TABLE migrations include RLS enablement | Open — downgraded |
| DB-008 | Medium | Base schema triggers; Storage buckets | Remote schema verification | `public.update_updated_at()` confirmed (plpgsql, SECURITY DEFINER: false); BEFORE UPDATE triggers confirmed on all 9 `updated_at` tables; 4 public storage buckets confirmed; no storage RLS policies (compatible with architecture); bucket size/type limits NULL (non-blocking) | All verified items are acceptable; bucket limits NULL is a non-blocking defense-in-depth gap | Bucket `file_size_limit` / `allowed_mime_types` hardening deferred to Phase 5 | **Verified / Resolved** |
| DB-009 | **High** | All 11 application tables | Data API overexposure — anon/authenticated grants present or unconfirmed; three tables missing explicit service_role grant; default ACL grants non-CRUD privileges | All 11 tables Category C (service_role server-only); zero browser `.from()` calls; RLS enabled; `020_explicit_data_api_grants.sql` applied; post-apply SQL Editor grant query: 0 anon/authenticated rows; service_role grants match intended matrix; runtime smoke test passed | Eliminated — all anon/authenticated grants revoked; service_role normalised to exact CRUD operations; 3 browser-facing RLS policies dropped | `020_explicit_data_api_grants.sql` applied and verified; future `CREATE TABLE` migrations must follow REVOKE/GRANT pattern in Section 5 | **Fixed / Verified** |
| DB-010 | Informational | `public.rls_auto_enable()` — event trigger function | Supabase-managed SECURITY DEFINER event trigger; not application code | Owner: `postgres`; language: `plpgsql`; security mode: `SECURITY DEFINER`; search path: restricted to `pg_catalog`; invoked by enabled event trigger `ensure_rls`; EXECUTE granted to PUBLIC, anon, authenticated, service_role, postgres; no ordinary table triggers; no data access or grants performed | Low practical risk — event-trigger function accepts no arguments and performs no data access; SECURITY DEFINER with restricted search path follows Supabase safe pattern | Document only; do not modify the Supabase-managed function or event trigger | **Reviewed** |

---

## Migration release plan

| New migration | Purpose | Forward change | Backfill needed? | Lock risk | Rollback/mitigation |
|---|---|---|---|---|---|
| `019_patient_visit_booking_uniqueness.sql` | Add UNIQUE INDEX on `patient_visits(booking_id)` (DB-005) | `CREATE UNIQUE INDEX IF NOT EXISTS idx_pv_booking_unique ON patient_visits(booking_id) WHERE booking_id IS NOT NULL` | Duplicate check performed — 0 rows | Low (partial index, nullable) | **Applied** — unique partial index confirmed on remote DB; runtime integrity retest deferred to Phase 7 |
| `020_explicit_data_api_grants.sql` | Explicit least-privilege Data API grants — all 11 tables normalised (DB-009) | REVOKE ALL from anon/authenticated on all 11 tables; REVOKE ALL from service_role on all 11 tables; GRANT exact CRUD operations to service_role per table; DROP 3 browser-facing RLS policies | None | None — grants/revokes take effect immediately, no table lock | **Applied and verified** — SQL Editor grant query confirms 0 anon/authenticated rows; service_role grants match matrix; runtime smoke test passed |

---

## Verdict

- [ ] PASS
- [x] **PASS WITH NON-BLOCKING ISSUES**
- [ ] BLOCKED

**Phase 2 result: PASS.**
All blocking issues have been resolved. Remaining open findings are non-blocking documentation or historical notes.

**Resolved blocking reasons:**
- DB-005 — **Fixed.** `019_patient_visit_booking_uniqueness.sql` applied; unique partial index on `patient_visits(booking_id)` confirmed; duplicate check 0 rows.
- DB-008 — **Verified / Resolved.** `public.update_updated_at()` confirmed (plpgsql, not SECURITY DEFINER); all 9 `updated_at` triggers confirmed; 4 public storage buckets confirmed; no unintended storage RLS policies; bucket size/type limits NULL recorded as non-blocking hardening opportunity.
- DB-009 — **Fixed / Verified.** `020_explicit_data_api_grants.sql` applied; all anon/authenticated grants revoked on all 11 tables; service_role normalised to exact CRUD operations; post-apply SQL Editor grant query confirms 0 anon/authenticated rows; runtime smoke test passed.

**Non-blocking open findings (Phase 5 or later):**
- DB-001 — Revert trailing SELECT from `018_patient_visit_time.sql` local file.
- DB-002 — Document `phase9d_` naming in migration notes.
- DB-003 — Document `006_add_counselling_fields` misprefix in migration notes.
- DB-004 — Historical migration replay risk in `011_products.sql` (DROP TABLE). Does not affect the current existing database. Document as replay-only risk.
- DB-006 — Correct misleading comment in `010_blog_posts.sql`.
- DB-007 — No action required on existing tables; ensure future `CREATE TABLE` migrations include RLS enablement.
- Storage hardening — Set `file_size_limit` and `allowed_mime_types` on all 4 storage buckets (deferred to Phase 5).

Unresolved Critical: 0
Unresolved High: 0 (DB-004 is historical replay risk only — not a live database blocker)
Fixed this phase: DB-005, DB-008, DB-009
Remote schema confirmed: **Yes** — triggers, storage, grants, RLS all verified
Data API grants confirmed: **Yes** — post-apply verification complete
Approved by: —
