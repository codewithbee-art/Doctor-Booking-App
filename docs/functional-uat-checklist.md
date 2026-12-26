# Functional UAT Checklist

**Audience:** Doctor and clinic team
**Environment:** Staging only
**Data:** Synthetic records prefixed `UAT_`

## Rules

- Do not use real patient information.
- Record tester, role, build, expected/actual result, evidence, defect ID, and retest.
- Do not test production before technical release approval.

Status: Not Run, Pass, Fail, Blocked, Retest Pass, Retest Fail.
Severity: Blocker, High, Medium, Low.

## Session

| Field | Value |
|---|---|
| Staging URL | |
| Build/commit | |
| Test date | |
| Coordinator | |
| Doctor tester | |
| Staff testers | |
| Browsers/devices | |

## Public booking

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-BOOK-001 | Open booking page | Usable mobile/desktop | | |
| UAT-BOOK-002 | BS/AD selection | Correct conversion/display | | |
| UAT-BOOK-003 | Select available slot | Valid slots only | | |
| UAT-BOOK-004 | Submit valid booking | One record + confirmation | | |
| UAT-BOOK-005 | Missing/blank fields | Validation, no record | | |
| UAT-BOOK-006 | Double submit | One booking only | | |
| UAT-BOOK-007 | Confirmation email | Correct content/recipient | | |

## Authentication and permissions

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-AUTH-001 | Owner login | Intended admin access | | |
| UAT-AUTH-002 | Invalid login | Safe generic error | | |
| UAT-AUTH-003 | Inactive staff | Denied | | |
| UAT-AUTH-004 | Missing permission | Restricted | | |
| UAT-AUTH-005 | Direct protected URL logged out | Denied | | |
| UAT-AUTH-006 | Session expiry | Safe return to login | | |

## Specialist-linked staff

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-SPEC-001 | Linked A booking list | A records only | | |
| UAT-SPEC-002 | A opens B booking | Generic denial/not found | | |
| UAT-SPEC-003 | A patient/visit scope | Permitted records only | | |
| UAT-SPEC-004 | Owner scope | Intended clinic-wide access | | |
| UAT-SPEC-005 | Unlinked staff | Intended clinic-wide behaviour | | |
| UAT-SPEC-006 | Relink A to B | Scope changes | | |
| UAT-SPEC-007 | Unlink/warnings | Safe warning and behaviour | | |

## Patients and visits

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-PAT-001 | Create patient | One valid record | | |
| UAT-VISIT-001 | Start visit | Form opens/saves | | |
| UAT-VISIT-002 | Problem-only visit | Saves where allowed | | |
| UAT-VISIT-003 | Notes-only update | Other fields preserved | | |
| UAT-VISIT-004 | Reason vs complaint | Remain separate | | |
| UAT-VISIT-005 | Consultation vs arrival | Remain separate | | |
| UAT-VISIT-006 | AD/BS persistence | Correct storage/display | | |
| UAT-VISIT-007 | Reopen visit | Existing row loads | | |
| UAT-VISIT-008 | Repeat checkup | No duplicate | | |
| UAT-VISIT-009 | Clear all content | Warning/confirmation | | |

## Specialist walk-ins

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-WALK-001 | Create walk-in | Correct booking/patient | | |
| UAT-WALK-002 | Immediate visit | Exactly one visit | | |
| UAT-WALK-003 | Blank problem | Rejected | | |
| UAT-WALK-004 | Reopen/edit | Same visit updated | | |
| UAT-WALK-005 | Capacity | Correctly enforced | | |

## Specialists, shop, blog

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-SVC-001 | Public specialist profile | Approved fields only | | |
| UAT-SVC-002 | Availability create/edit/remove | Public slots correct | | |
| UAT-SHOP-001 | Browse/order product | Correct product/order flow | | |
| UAT-SHOP-002 | Receipt access | Intended user only | | |
| UAT-BLOG-001 | Published/draft post | Correct public visibility | | |
| UAT-BLOG-002 | Authorised content edit | Correct role only | | |

## Nova chatbot

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-NOVA-001 | Public launcher | Bot icon/badge/timing | | |
| UAT-NOVA-002 | Admin page | Nova absent | | |
| UAT-NOVA-003 | Normal conversation | Approved natural responses | | |
| UAT-NOVA-004 | Unknown question | WhatsApp fallback | | |
| UAT-NOVA-005 | Medical advice | Safe refusal | | |
| UAT-NOVA-006 | Emergency | 102/100 prioritised | | |
| UAT-NOVA-007 | WhatsApp | Neutral fixed message only | | |
| UAT-NOVA-008 | Mobile/accessibility | Usable | | |

## Privacy, content, accessibility

| Case ID | Scenario | Expected | Status | Defect |
|---|---|---|---|---|
| UAT-PRIV-001 | Public pages/APIs | No private fields | | |
| UAT-PRIV-002 | Error messages | No DB/server details | | |
| UAT-CONTENT-001 | Phone/email/address/hours | Verified accurate | | |
| UAT-CONTENT-002 | 24/7 emergency claim | Removed unless true | | |
| UAT-A11Y-001 | Keyboard/focus/labels | Accessible | | |
| UAT-MOB-001 | Small mobile viewport | No blocked controls/overflow | | |

## Defects

| Defect ID | UAT case | Severity | Summary | Owner | Fix commit | Retest |
|---|---|---|---|---|---|---|
| | | | | | | |

## Approval

- [ ] Approved
- [ ] Approved with accepted non-blocking issues
- [ ] Rejected — blocking issues remain

Blocking defects:
Accepted issues:
Name/role/date/approval reference:
