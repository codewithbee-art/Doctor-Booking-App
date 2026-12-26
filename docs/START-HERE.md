# Production Readiness Testing — Start Here

Use this pack as the controlling structure for technical testing, Supabase review, security remediation, and clinic-team UAT.

Keep the existing draft evidence:

- `docs/api-route-inventory.md`
- `docs/phase-14c-technical-api-audit.md`

Add the files in this pack to `docs/` and follow this order:

1. Classify the environment.
2. Record the repository baseline.
3. Review Supabase migrations, schema drift, grants, RLS, triggers, and service-role use.
4. Reconcile the API inventory and security findings.
5. Fix and retest all Critical and High findings.
6. Run read-only runtime API tests.
7. Run CRUD/data-integrity tests only in confirmed development or staging.
8. Complete frontend/privacy, build, dependency, and production-configuration checks.
9. Let the doctor and clinic team perform functional UAT in staging.
10. Make the release decision.

## Safety rules

- Treat an environment as production until proven otherwise.
- Do not create, update, or delete fixtures in an unconfirmed environment.
- Never record keys, tokens, cookies, passwords, or patient-identifying information.
- Prefix automated fixtures with `API_AUDIT_` and remove all of them.
- Static inspection, read-only runtime tests, write tests, and UAT are separate evidence types.
- No phase passes without evidence.
- Production release requires zero unresolved Critical or High findings.

## Current known baseline

- Phase 14C branch: `phase-14c-specialist-access`
- Phase 14C checkpoint: `c70a85d`
- Nova branch: `phase-15-basic-chatbot`
- Nova latest known commit: `0a97874`

Update the baseline before each test cycle.
