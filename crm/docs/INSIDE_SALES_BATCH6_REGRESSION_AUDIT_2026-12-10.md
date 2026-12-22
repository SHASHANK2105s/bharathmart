# Inside Sales Batch 6 Regression Audit

**Date:** 10 December 2026  
**Scope:** Focused regression of Batch 6 role guards and adjacent Sales Engineer, Finance, SLA, and role workflows.  
**Data:** Isolated disposable test databases only. No production database or external provider was used.  
**Change status:** Audit only; no application source was changed.

## Result

**No regression was found in the checks that executed.** Batch 6's Inside Sales denials are role-specific. The Sales Engineer contact and payment-owner flows tested remain usable, and Super Admin's existing SLA configuration/override paths remain available in the SLA suite. This is a focused regression result, not full role-matrix acceptance: several authenticated API suites could not start their child server because this environment returns `spawn EPERM`.

## Findings by requirement

| Requirement | Result | Evidence and limit |
|---|---|---|
| Inside Sales cannot create customer-contact evidence | Pass at guard/service boundary | The guard test rejects direct activity POSTs for `contact_attempted` and `customer_responded`, while allowing `viewed`. `POST /api/leads/:id/activity` is wired to this guard before its permission check. The test invokes the actual middleware but does not make an authenticated HTTP request to that endpoint. |
| Inside Sales cannot use restricted call, follow-up, visit, reminder or opt-out writes | Code review pass; HTTP regression incomplete | `routes/leads.js` applies the tier guard to call-log, disposition, language handover, appointment mail, factory visit, reminder pause and opt-out. `routes/tasks.js` and `routes/actions.js` apply a router-wide write guard. Direct authenticated route coverage is blocked for the comprehensive role-action suite (`spawn EPERM`). |
| Inside Sales cannot access Finance or bypass payment restrictions | Pass at Finance right/middleware boundaries | All 13 Finance rights denied; the `accountsOnly` legacy bypass rejects Inside Sales. This was tested with the Finance service and middleware directly. Finance and pending-payment HTTP suites could not start, so route-level denial was not re-exercised here. |
| Sales Engineers retain customer call/response/follow-up workflows | Pass | `call-disposition-verification.js`: **22/22**. Actual API assertions include qualifying responses, unanswered calls, follow-up scheduling, access scope, audit, and dynamic SLA first-contact updates. `sla-escalation-verification.js` and the 50-check location/SLA suite also exercise Sales Engineer calls resolving SLA. |
| Sales Engineers retain owner-reported payment workflow | Pass at permission middleware boundary | `requireFinanceRight(..., { accountsOnly: true })` continues to allow the Sales Engineer payment-owner path. Payment API suites failed before assertions because the harness could not spawn its server. |
| Super Admin capabilities and audit behavior | Partial pass | Super Admin continues through these guards because they only deny the `inside_sales` tier. The SLA suite exercises Super Admin SLA configuration; the call-disposition suite checks audited customer/price-objection actions. The dedicated Admin Control Centre and Finance panel HTTP suites were blocked by `spawn EPERM`; therefore a full Super Admin override/audit route regression is not established. |
| Other roles unaffected | Code review pass; role-matrix tests blocked | The new guards check only `tier === 'inside_sales'`; the Finance service exception is also limited to that tier. State Head, Branch Head, Sales Manager, Accounts, Purchase and Service retain their pre-existing authorization paths in source. Their full direct-API matrix could not be verified because role-access/action and related panel suites could not start. |
| Direct API protection rather than UI-only | Source wiring verified; partial HTTP evidence | The sensitive route registrations listed above place guards in Express middleware, before route handlers. Existing qualifying Sales Engineer endpoints were exercised over HTTP by the SLA and call-disposition suites. The complete Inside Sales negative HTTP matrix remains unverified due to the blocked role-action harness. |

## Test results

| Suite | Result |
|---|---:|
| `test/inside-sales-policy-guards-verification.js` | **8/8 passed** |
| `test/inside-sales-finance-guard-verification.js` | **3/3 passed**; all 13 rights denied |
| `test/call-disposition-verification.js` | **22/22 passed** |
| `npm run test:sla-escalation` | **31/31 passed**; Super Admin configuration, permitted contact resolution, SLA cycles and escalation covered |
| `npm run test:inside-sales-location-corrections` | **50/50 passed**; includes direct API Sales Engineer contact resolving SLA |
| `npm run test:inside-sales-batch4` | **23/23 passed** |
| **Passing assertion total** | **137** |

### Blocked before meaningful route assertions

These suites were attempted and are **not passes**:

- `npm run test:role-actions` — child HTTP server startup failed: `spawn EPERM`.
- `npm run test:role-access` — child server startup failed: `spawn EPERM`.
- `npm run test:payment` — harness failed at server startup: `spawn EPERM`.
- `npm run test:pending-payments` — harness failed at server startup: `spawn EPERM`.
- `node test/admin-control-centre-verification.js` — child server startup failed: `spawn EPERM`.
- `node test/finance-panel-verification.js` — child server startup failed: `spawn EPERM`.

The failures occurred before the application route assertions. Tests use disposable databases; bootstrap cleanup emitted occasional Windows `EPERM` warnings for temporary folders after assertions, but the passing suites had already completed their checks.

## Route review

- `routes/leads.js`: role guard on call log, disposition, language handover, appointment mail, factory visit, reminder pause, opt-out and technical-data writes; customer activity route uses the event-type guard.
- `routes/tasks.js` and `routes/actions.js`: router-wide Inside Sales write rejection.
- `routes/quotations.js`: router-wide Inside Sales quotation-write rejection.
- `routes/collections.js` and `routes/accounts.js`: Finance right middleware blocks Inside Sales before the legacy non-Accounts sales-report bypass; Accounts tier checks and normal Finance rights remain in place.
- `services/finance-panel.js`: denies only `inside_sales`; Sales Engineer's distinct owner-reported collection path is not governed through this service.
- Super Admin and other role decisions continue into existing permission and tier checks; Batch 6 added no blanket role changes for those tiers.

## Acceptance and remaining verification

The executed suites support the conclusion that the Batch 6 guards did not break the tested Sales Engineer workflows or SLA resolution. **Full direct-API regression is still incomplete** for the blocked suites. Re-run role-action, role-access, payment, Admin Control Centre and Finance panel suites in an environment where the harness can spawn its local server before calling this a complete role regression. No deployment, commit, push or live-data change was made.
