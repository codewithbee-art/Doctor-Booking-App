# Production Readiness Plan

**Project:** Doctor Booking App
**Status:** NOT READY — verification in progress
**Authority:** This is the master sequential checklist.

## Status summary

| Phase | Name | Status | Evidence | Gate |
|---|---|---|---|---|
| 0 | Environment and safety classification | Passed | Results file | Safe environment identified |
| 1 | Repository and branch baseline | Passed | Results file | Exact commit recorded |
| 2 | Supabase migration and schema review | Blocked | Migration review | No blocking drift/grant/RLS issue — requires: DB-005 forward migration; DB-008 dashboard review; DB-009 grant confirmation + forward migration 020 |
| 3 | Authentication, permissions and RLS | Not Started | Results + audit | Protected routes correctly secured |
| 4 | Complete API route inventory | In Progress | Existing inventory | Every route-method accounted for |
| 5 | Static security audit and fixes | In Progress | Audit + findings register | Zero Critical/High open |
| 6 | Read-only runtime API verification | Not Started | Results file | Auth/scope/status tests pass |
| 7 | CRUD and data-integrity testing | Not Started | Results file | DEV/STAGING only; fixtures cleaned |
| 8 | Frontend and privacy review | Not Started | Results file | No privacy or misleading-content blocker |
| 9 | Build and dependency validation | Not Started | Results file | TypeScript/lint/build pass |
| 10 | Production configuration | Not Started | Results file | Deployment controls verified |
| 11 | Professional functional UAT | Not Started | UAT checklist | Clinic team approves |
| 12 | Final release decision | Not Started | Signed verdict | All gates satisfied |

Allowed status values: Not Started, In Progress, Blocked, Passed, Failed.

---

## Phase 0 — Environment and safety classification

**Objective:** Identify local, development, staging, and production Supabase projects.

Check:

- local Supabase project reference;
- project used by deployed website;
- whether real patient/staff/booking/medical data exists;
- which environment permits write testing;
- backup/recovery availability.

Permitted: metadata inspection and read-only schema queries.
Prohibited: creating users, records, migrations, or deleting data.
Gate: explicitly name a non-production environment for write tests. Otherwise Phase 7 stays blocked.

## Phase 1 — Repository baseline

Record:

```powershell
git branch --show-current
git status
git log --oneline --decorate -5
node --version
npm --version
npm list --depth=0
```

Gate: tested branch, commit, working-tree state, package versions, and known deferred issues are documented.

## Phase 2 — Supabase migration and schema review

Review:

- migration order, duplicate numbers, missing/applied files, and idempotency;
- remote/local schema drift;
- columns, defaults, nullability, foreign keys, constraints, indexes;
- triggers and functions;
- grants, RLS, storage policies, service-role use;
- current Supabase/Postgres compatibility.

Project-specific checks:

- `specialist_staff`;
- `patient_visits.visit_time`;
- one booking to one visit;
- AD/BS date columns and server-side derivation;
- `updated_at` triggers;
- accidental `anon` or `authenticated` access.

Do not edit already-applied historical migrations. Use new forward migrations for corrections.
Gate: no blocking drift, unsafe grants, missing production migration, or Critical/High schema issue.

## Phase 3 — Authentication, permissions and RLS

Review and test:

- session/bearer-token verification;
- inactive staff rejection;
- owner bypass boundaries;
- permission keys;
- linked Specialist A vs Specialist B scope;
- unlinked staff behaviour;
- detail/list consistency;
- server verification of client-supplied specialist IDs;
- service-role use and RLS defence.

Personas: logged out, owner, authorised staff, unauthorised staff, linked A, linked B, unlinked staff, inactive staff.
Gate: every protected route has correct authentication, permission, and row scope.

## Phase 4 — API route inventory

For every `app/api/**/route.ts` method record:

- route/method;
- public/protected;
- role/permission;
- specialist scope;
- request validation;
- success/error statuses;
- read/write classification;
- sensitive fields;
- response allowlist and cache behaviour.

Search explicitly for `select("*")`, raw `error.message`, raw `error.code`, UUID IDOR, missing auth, service-role queries, and overexposed patient/staff fields.
Gate: every route-method is accounted for; no unexplained public endpoint remains.

## Phase 5 — Static security fixes

Known draft findings requiring verification:

- unauthenticated `GET /api/receipt` may expose patient/medical data;
- public `GET /api/specialists/[id]` may expose internal fields through `select("*")`;
- `/api/admin/specialists` may expose raw database errors;
- draft audit severity totals are inconsistent.

For each finding: stable ID, evidence, severity, risk, fix, focused commit, targeted retest, regression test.
Gate: zero unresolved Critical or High findings.

## Phase 6 — Read-only runtime API verification

Run without changing data:

- logged-out protected route → 401;
- missing permission → 403;
- cross-specialist record → generic 404 where required;
- owner and own-scope access → 200;
- malformed/nonexistent UUID handling;
- invalid query parameters;
- response minimisation;
- public endpoint field minimisation;
- consistent sanitised errors;
- private response cache behaviour.

Gate: Critical/High read-path cases pass; skips have exact reasons.

## Phase 7 — CRUD and data-integrity testing

**DEV/STAGING ONLY.**

Use `API_AUDIT_` fixtures and a `finally` cleanup path.

Test:

- patient and booking creation;
- specialist booking and checkup;
- one booking → one visit;
- repeated submission does not duplicate;
- existing row update preserves `created_at` and changes `updated_at`;
- whitespace-only required problem rejected;
- booking reason remains separate from clinical complaint;
- notes-only updates preserve unrelated fields;
- date-only update derives BS date;
- omitted dates remain untouched;
- consultation time remains separate from arrival time;
- cross-specialist write denial;
- link/relink/unlink scope;
- zero fixture remnants.

Gate: all integrity checks pass and all fixtures are removed.

## Phase 8 — Frontend and privacy review

Check:

- admin route protection;
- public/private data separation;
- private IDs and browser storage;
- sanitised errors;
- validation and duplicate-submit protection;
- loading/stale states;
- mobile and accessibility;
- Nova privacy, WhatsApp neutral message, emergency wording;
- public contact information;
- remove `24/7 Emergency Available` unless verified true.

Gate: no privacy blocker or misleading high-risk claim.

## Phase 9 — Build and dependencies

```powershell
npx tsc --noEmit
npm run lint
npm run build
npm audit
```

Review deprecated APIs, environment validation, debug logs, temporary audit code, and high-risk advisories.
Gate: TypeScript/lint/build pass and no unresolved high-risk dependency issue.

## Phase 10 — Production configuration

Verify production environment variables, production Supabase project, server-only service-role key, redirect URLs, email domain, storage policies, HTTPS, security headers, CORS, rate limiting, PII-safe logs, monitoring, backups, recovery, rollback, deployment permissions, cache behaviour, and secret rotation.
Gate: configuration and rollback/recovery evidence complete.

## Phase 11 — Functional UAT

Doctor and clinic team test staging with synthetic `UAT_` records and stable case IDs. Record tester, role, steps, expected/actual, evidence, defect ID, and retest.
Gate: all blocking functional defects closed and stakeholders approve.

## Phase 12 — Release decision

Allowed verdicts:

- READY FOR PRODUCTION
- READY WITH ACCEPTED NON-BLOCKING ISSUES
- NOT READY — BLOCKING ISSUES REMAIN

A clean build alone is not production approval.
