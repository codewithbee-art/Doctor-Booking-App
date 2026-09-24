# Security Findings Register

No Critical or High finding may remain unresolved at production release.

Status values: Open, Confirmed, Fix In Progress, Fixed — Awaiting Retest, Closed, Accepted Risk, False Positive.

## Summary

| Severity | Open | Awaiting retest | Closed | Total |
|---|---:|---:|---:|---:|
| Critical | | | | |
| High | | | | |
| Medium | | | | |
| Low | | | | |
| Informational | | | | |

The draft audit reported inconsistent totals. Reconcile all detailed findings before finalising this table.

## Known findings requiring verification

### SEC-H-001 — Possible unauthenticated receipt IDOR

- Route: `GET /api/receipt`
- Status: Open
- Reported issue: unauthenticated UUID access may expose patient-identifying and medical information.
- Risk: unauthorised disclosure.
- Verify: authentication, UUID exposure, response fields, caching.
- Required fix: appropriate authentication/authorisation or secure signed access; explicit minimal response fields.
- Retest: logged out denied; authorised intended access succeeds; unrelated access denied.

### SEC-H-002 — Public specialist detail overexposure

- Route: `GET /api/specialists/[id]`
- Status: Open
- Reported issue: public `select("*")` may expose `staff_profile_id` and future internal fields.
- Required fix: explicit public field allowlist.
- Retest: response contains approved public fields only.

### SEC-H-003 — Raw database error disclosure

- Route: `/api/admin/specialists`
- Status: Open
- Reported issue: client response may include raw `error.message` and `error.code`.
- Required fix: generic client error; sanitised server logging; stable internal error/request ID.
- Retest: no SQL/schema/code detail returned.

### PROC-M-001 — Audit count inconsistency

- Document: `docs/phase-14c-technical-api-audit.md`
- Status: Open
- Issue: one report stated 4 High findings and another stated 3.
- Required fix: assign stable IDs and reconcile summary totals with detailed entries.

## Findings table

| ID | Severity | Status | Route/file | Risk | Required fix | Fix commit | Retest case | Owner |
|---|---|---|---|---|---|---|---|---|
| SEC-H-001 | High pending verification | Open | `/api/receipt` | Patient/medical disclosure | Verify and secure | | | |
| SEC-H-002 | High pending verification | Open | `/api/specialists/[id]` | Internal-field exposure | Explicit select | | | |
| SEC-H-003 | High pending verification | Open | `/api/admin/specialists` | DB detail disclosure | Sanitise errors | | | |
| PROC-M-001 | Medium | Open | Audit document | Missing/misclassified issue | Reconcile | | | |

## Finding template

```markdown
## FINDING-ID — Title
- Severity:
- Status:
- Environment/commit:
- Route/file/lines:
- Discovery type: Static / Runtime / UAT
- Evidence:
- Data at risk:
- Preconditions:
- Impact/likelihood:
- Required fix:
- Owner:
- Fix commit:
- Retest case/result:
- Closed by/date:
```

## Release gate

- [ ] All Critical findings Closed.
- [ ] All High findings Closed.
- [ ] Medium findings fixed or owned/scheduled.
- [ ] Public responses use explicit allowlists.
- [ ] Protected routes enforce auth, permission, and row scope.
- [ ] Service-role/RLS/grants review complete.
- [ ] Security regression tests pass.
