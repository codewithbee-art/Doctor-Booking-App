# Production Readiness Results

Do not record secrets, tokens, cookies, passwords, full patient details, or medical notes.

## Test baseline

| Field | Value |
|---|---|
| Date started | 2026-07-12 |
| Tester | Cascade (automated audit) |
| Branch | `phase-14c-specialist-access` |
| Commit | `c70a85da767d38496c3bb8ae1e6ef189f82d4665` |
| Working tree clean | No — `018_patient_visit_time.sql` modified; `docs/` untracked |
| Node/npm versions | Node v25.6.1 / npm 11.10.0 |
| Base URL | http://localhost:3000 |
| Supabase environment | Development/testing |
| Write tests authorised | Yes |

## B. Environment classification

| Environment | Project reference/name | Contains real data? | Connected to live deployment? | Write tests allowed? | Evidence/owner confirmation |
|---|---|---:|---:|---:|---|
| Development | Confirmed by project owner — project reference verified | No | No | Yes | Owner confirmed: dev/testing project, no real patient or clinic data, not connected to live deployment, controlled `API_AUDIT_` fixture creation authorised |
| Production | Not created/configured yet | No | No | No | Production environment will be created or configured after testing passes |

**Phase 0 status:** Passed

## Phase summary

| Phase | Status | Cases | Pass | Fail | Skip | Evidence/notes |
|---|---|---:|---:|---:|---:|---|
| 0 Environment | Passed | — | — | — | — | Owner confirmation recorded 2026-07-12 |
| 1 Baseline | Passed | — | — | — | — | Branch, commit, packages, migrations recorded 2026-07-12 |
| 2 Supabase | **Passed** | 10 | — | — | — | `supabase-migration-review.md` — DB-005 Fixed (019 applied), DB-008 Verified (triggers + storage confirmed), DB-009 Fixed (020 applied + grant query + smoke test); DB-004 historical replay risk only, non-blocking |
| 3 Auth/RLS | | | | | | |
| 4 API inventory | Passed | 38 files / 64 handlers | — | — | — | `api-route-inventory.md` — source-derived full audit; 12 security observations (5M / 4L / 3I) |
| 5 Security | | | | | | `security-findings-register.md` |
| 6 Read-only runtime | | | | | | |
| 7 CRUD/integrity | | | | | | |
| 8 Frontend/privacy | | | | | | |
| 9 Build/dependencies | | | | | | |
| 10 Production config | | | | | | |
| 11 UAT | | | | | | `functional-uat-checklist.md` |
| 12 Release | | | | | | |

## Phase 1 — Repository baseline detail

| Field | Value |
|---|---|
| Date | 2026-07-12 |
| Branch | `phase-14c-specialist-access` |
| Commit (full) | `c70a85da767d38496c3bb8ae1e6ef189f82d4665` |
| Commit (short) | `c70a85d` |
| Commit message | WIP: Phase 14C specialist access pending final verification |
| Expected branch | `phase-14c-specialist-access` ✅ matches |
| Expected commit | `c70a85d` ✅ matches |
| Git status (pre-docs) | Modified: `supabase/migrations/018_patient_visit_time.sql`; Untracked: `docs/` |
| Product code changes | None — only `docs/` and `018_patient_visit_time.sql` differ from HEAD |
| Node version | v25.6.1 |
| npm version | 11.10.0 |
| Next.js | 14.2.21 |
| @supabase/supabase-js | 2.105.1 |
| TypeScript | 5.9.3 |
| resend | 6.12.4 |
| react | 18.3.1 |

### package.json scripts

| Script | Command |
|---|---|
| `dev` | `next dev` |
| `build` | `next build` |
| `start` | `next start` |
| `lint` | `next lint` |
| test | *(none defined)* |

### Migration files (20 total)

| # | Filename | Note |
|---|---|---|
| 1 | `001_add_blocked_slots.sql` | |
| 2 | `002_patient_records.sql` | |
| 3 | `003_backfill_patient_bookings.sql` | |
| 4 | `004_patient_identity.sql` | |
| 5 | `005_patient_identity_safety.sql` | |
| 6 | `006_add_counselling_fields.sql` | ⚠️ duplicate prefix — review in Phase 2 |
| 7 | `006_cancellation_reason.sql` | ⚠️ duplicate prefix — review in Phase 2 |
| 8 | `007_staff_profiles.sql` | |
| 9 | `008_specialist_detail_fields.sql` | |
| 10 | `009_specialist_booking_slots.sql` | |
| 11 | `010_blog_posts.sql` | |
| 12 | `011_products.sql` | |
| 13 | `012_orders.sql` | |
| 14 | `013_orders_consultation_review.sql` | |
| 15 | `014_payment_methods.sql` | |
| 16 | `015_staff_permissions.sql` | |
| 17 | `016_granular_settings_permissions.sql` | |
| 18 | `017_specialist_staff_link.sql` | |
| 19 | `018_patient_visit_time.sql` | ⚠️ modified in working tree — review in Phase 2 |
| 20 | `phase9d_booking_source.sql` | ⚠️ non-sequential naming — review in Phase 2 |

### Testing documents in docs/ (9 files)

- `START-HERE.md`
- `api-route-inventory.md`
- `functional-uat-checklist.md`
- `phase-14c-technical-api-audit.md`
- `production-readiness-plan.md`
- `production-readiness-results.md`
- `security-findings-register.md`
- `supabase-migration-review.md`
- `.gitkeep`

### Known deferred issues at baseline

| # | Issue | Phase to address |
|---|---|---|
| 1 | Duplicate migration prefix `006_` (two files) | Phase 2 |
| 2 | `018_patient_visit_time.sql` modified in working tree | Phase 2 |
| 3 | `phase9d_booking_source.sql` uses non-sequential naming | Phase 2 |
| 4 | No test framework in `package.json` (jest/vitest/playwright absent) | Phase 6/7 |
| 5 | 3 open HIGH security findings (H-1, H-2, H-3) | Phase 5 |
| 6 | DB-009: estimated anon/authenticated overexposure on patients, patient_visits, staff_profiles, bookings, available_slots, visiting_specialists — requires forward migration 020 and dashboard grant confirmation | Phase 2 (blocking) |
| 7 | supabaseServer.ts dead code (createServerClient never imported) | Phase 5 |

**Phase 1 result: PASSED** — expected branch and commit confirmed, no unexpected product-code changes, all repository information recorded.

### Phase 1 discrepancies carried into Phase 2

The following items were identified during Phase 1 baseline capture. They are not defects in the baseline itself but require investigation in Phase 2. Phase 1 remains Passed because the baseline was successfully captured.

| # | Discrepancy | Phase 2 finding ID | Status |
|---|---|---|---|
| 1 | `supabase/migrations/018_patient_visit_time.sql` is modified relative to baseline commit `c70a85d` — 10 lines added (trailing diagnostic SELECT query) | DB-001 | Under investigation |
| 2 | Two migration files share the `006_` prefix: `006_cancellation_reason.sql` (Phase 6H, 2026-05-10) and `006_add_counselling_fields.sql` (Phase 11, 2026-05-26) | DB-003 | Under investigation |
| 3 | `phase9d_booking_source.sql` uses a non-sequential phase-label prefix instead of a numeric sequence prefix | DB-002 | Under investigation |
| 4 | `docs/` directory is newly created and untracked — expected; contains audit documents only | n/a | Expected |

None of items 1–3 are confirmed defects until Phase 2 investigation is complete. They do not retroactively fail Phase 1.

---

## Build evidence

| Command | Result | Date | Notes |
|---|---|---|---|
| `npx tsc --noEmit` | | | |
| `npm run lint` | | | |
| `npm run build` | | | |
| `npm audit` | | | |

## Runtime case template

```markdown
### CASE-ID — Title
- Phase:
- Date:
- Environment:
- Commit:
- Route/page:
- Method:
- Persona:
- Test type: Static / Read-only / Write / UAT
- Preconditions:
- Steps:
- Expected:
- Actual:
- HTTP status:
- Sanitised response summary:
- Result: PASS / FAIL / SKIPPED / BLOCKED
- Evidence:
- Finding/defect ID:
- Cleanup required:
- Cleanup result:
```

## Mandatory Phase 14C read-only cases

| Case ID | Scenario | Expected | Result | Evidence |
|---|---|---|---|---|
| API-BOOKING-READ-001 | Logged-out booking detail | 401 | PASS | Confirmed 2026-07-06 |
| API-BOOKING-READ-002 | Linked A reads own booking | 200 | | |
| API-BOOKING-READ-003 | Linked A reads B booking | Generic 404 | | |
| API-BOOKING-READ-004 | Owner reads either booking | 200 | | |
| API-BOOKING-READ-005 | Staff without permission | 403 | | |
| API-BOOKING-READ-006 | Malformed UUID | Controlled 400/404 | | |
| API-BOOKING-READ-007 | Nonexistent UUID | Generic 404 | | |
| API-SCOPE-LIST-001 | Linked list scope | Own specialist only | | |
| API-SCOPE-LIST-002 | Unlinked list scope | Intended clinic-wide | | |
| API-RESPONSE-001 | Bulk booking fields | Approved allowlist only | | |
| API-PATIENT-READ-001 | Linked patient scope | Permitted patients only | | |
| API-VISIT-READ-001 | Linked visit scope | Permitted visits only | | |

## Mandatory write/data-integrity cases

**Run only in confirmed development/staging.**

| Case ID | Scenario | Expected | Result | Cleanup |
|---|---|---|---|---|
| API-PATIENT-WRITE-001 | Create `API_AUDIT_` patient | Success | | |
| API-BOOKING-WRITE-001 | Create booking | Success | | |
| API-VISIT-WRITE-001 | Start checkup | Exactly one visit | | |
| API-VISIT-WRITE-002 | Repeat submission | No duplicate | | |
| API-VISIT-WRITE-003 | Update field | Same row updated | | |
| API-VISIT-WRITE-004 | Notes-only update | Other fields preserved | | |
| API-VISIT-WRITE-005 | Date-only update | Correct BS persisted | | |
| API-VISIT-WRITE-006 | Omitted date | Dates unchanged | | |
| API-VISIT-WRITE-007 | Consultation vs arrival | Separate | | |
| API-VISIT-WRITE-008 | Reason vs complaint | Separate | | |
| API-SCOPE-WRITE-001 | A mutates B record | Denied | | |
| API-CLEANUP-001 | Remove fixtures | Zero remnants | | |

## Fixture ledger

| Type | Test ID | Created by case | Deleted | Cleanup verified |
|---|---|---|---|---|
| Auth user | | | | |
| Staff | | | | |
| Specialist | | | | |
| Patient | | | | |
| Booking | | | | |
| Visit | | | | |

## Failed/skipped cases

| Case ID | Status | Reason | Severity | Required action | Retest owner |
|---|---|---|---|---|---|
| | | | | | |

## Final technical verdict

- [ ] PASS
- [ ] PASS WITH NON-BLOCKING ISSUES
- [ ] FAIL — BLOCKING ISSUES

Critical open:
High open:
Fixture cleanup confirmed: Yes / No
Reason:
