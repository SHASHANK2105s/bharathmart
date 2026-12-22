# Salesman / Sales Engineer Panel End-to-End Review — 2026-10-14

## Latest field-visit UI closure — 2026-10-14

Fixed the confirmed UI/API defects: canonical role-authorized visit types; Edit Visit loads and PATCHes the existing visit; cancellation persists through the existing `cancelled` state with history/audit; completion collects outcome and optional follow-up date/time/notes and records the visit ID in CRM task notes; and the location display no longer claims geofence verification from raw coordinates. No schema or MFA/authentication changes were made.

**Verified reruns:** `rtk node test/sales-engineer-field-visit-integration.test.js` — **29/29**; `rtk node test/sales-engineer-field-visit-ui-browser.test.js` — **18/18** actual Headless Chrome checks across desktop, tablet and mobile; `rtk node test/role-access-verification.js` — **142/142**. All used isolated data. The browser test stubs geolocation; it does not verify real-device location accuracy or geofence policy. Windows logged `EPERM` during role-suite temporary-root cleanup after exit 0; no shared repository or backup data was deleted.

Startup cause: `startTestServer` spawns existing `process.execPath` with `server.js`, valid arguments and isolated environment. A minimal child Node launch independently reproduced `EPERM` (`errno -4048`) inside the restricted runner. Running the same suites with elevated execution permission allowed the unchanged bootstrap to start its test server. No test bypass, weakened isolation or bootstrap suppression was introduced. Syntax checks passed for the changed source and suite files.

**Remaining:** Customer 360 has no canonical customer identity table; service complaints duplicate contact fields and the existing history endpoint is only a service-oriented view. Canonical identity, matching, merge authority and conflict handling require owner approval before safe cross-module linking. Spare billing and discount thresholds require business approval; attendance geofence/evidence policy and production notification configuration remain unresolved. Scheduling stores the existing date-only field; follow-up due time uses Asia/Kolkata. **Status remains NOT COMPLETE — NOT READY FOR UAT.** See the audit and traceability matrix for scope and pending decisions.

## Backend gap-closure rerun — 2026-10-14

This is the latest rerun after focused linked-record integrity changes. Verdict remains **NOT READY FOR UAT** and **BACKEND NOT COMPLETE**. Full results, residual blockers and requirement-by-requirement evidence are in [the backend audit](SALES_ENGINEER_BACKEND_AUDIT_2026-10-14.md) and [traceability matrix](SALES_ENGINEER_BACKEND_TRACEABILITY_2026-10-14.md).

| Exact command | Latest result |
|---|---|
| `rtk node test/sales-engineer-browser-and-data-audit.js` | **64/64 passed** in isolated Headless Chrome; empty/populated dashboard, desktop/tablet/mobile navigation, peer-lead 403, attendance persistence, service enquiry/spare requisition persistence and idempotency, 0 console errors, 0 unexpected failed requests. |
| `rtk node test/role-access-verification.js` | **142/142 passed** with child-server launch allowed. |
| `rtk node test/spares-pricing-safety-verification.js` | **25/25 passed**, including cross-record link consistency, authorization, missing references and exactly-once concurrent dispatch. |
| `rtk node test/smart-service-complaint-routing.test.js` | **27/27 passed**, including linked customer/machine validation. |
| `rtk node test/quotation-tids-link-integrity-verification.js` | **10/10 passed**, including quote/TIDS and machine/order/customer linkage. |
| `rtk node test/quotation-response-and-po-verification.js` | **21/21 passed**. |
| `rtk node test/sales-engineer-order-handoff-verification.js` | **36/36 passed**. |
| `rtk node -e "process.env.TZ='UTC'; require('./test/sales-engineer-calling-followup-verification.js')"` | **30/30 passed** with IST date rules independent of UTC host timezone. |
| `rtk node test/workflow-extensions-verification.js` | `ok: true`, 6 workflow groups passed. |
| `rtk node test/mfa-and-feedback-security.test.js` | All checks passed; no MFA/authentication source changes. |

One response-time `wid` scoping defect in machine+warranty transactional creation was found by the new order/customer linkage test and corrected; its focused suite passed 10/10 after the fix. Guarded test-root cleanup may report Windows `EPERM` after completed assertions. No shared/production database was used. Browser verification is real and was performed; it covered the panel dashboard/navigation and selected flows, not the entire end-to-end workflow. Spare billing, complete field visit lifecycle, approved pricing/discount policies, and requirements scope decisions remain blockers.

## P1 remediation verification — 2026-10-14 (latest)

The original audit below recorded 60/64 Chrome checks and a suspected spare schema mismatch. Those findings are historical and superseded by this rerun. Current verdict remains **NOT READY FOR UAT** because workflow acceptance and approved-scope gaps remain; the previously reported browser failures are resolved/reclassified.

| Check | Latest result |
|---|---|
| `rtk node test/sales-engineer-browser-and-data-audit.js` (Headless Chrome, isolated DB) | **64 passed, 0 failed**. Empty/populated dashboards, desktop/tablet/mobile navigation, peer-lead 403, check-in/out persistence, service-enquiry creation/idempotency, spare requisition persistence, 0 console errors, 0 failed HTTP requests. |
| `rtk node test/spares-pricing-safety-verification.js` | **25/25 passed in the final gap-closure rerun**, with linked-record consistency and authorization cases. |
| `rtk node test/smart-service-complaint-routing.test.js` | **27/27 passed in the final gap-closure rerun**, including machine/customer linkage. |

The original spare HTTP 500 is **not reproducible in the latest browser run**. Its route/schema mismatch came from the route contract not matching declared columns (`gst_pct` was not provisioned); new inventory part creation inserts only declared inventory columns. The runtime migration previously supplied arbitrary 2500/1500 default prices despite no approved spare price source. Fresh schema defaults and additive columns are now nullable with `is_billable` defaulting to 0. Existing legacy commercial values are retained in place but excluded from API responses. Billing and client-supplied price/tax fields return 409 (`SPARE_PRICING_POLICY_UNCONFIGURED`) until an approved policy exists. No legacy financial rows were rewritten.

Service enquiry’s prior 400 was a stale fixture using Gujarat, not an application defect. The current browser fixture uses supported Karnataka and its create plus duplicate checks pass. The routing test’s prior failure-to-start was a harness isolation defect and its former Alpha Spices misses were missing fixture data; both are corrected. The follow-up duplicate/idempotency paths now pass including concurrent key reuse and cross-actor replay protection.

Other current regressions: panel API **29/29**, calling/follow-up **30/30** under `TZ=UTC` including Asia/Kolkata midnight buckets, role access **142/142**, order handoff **36/36**, quote response/PO **21/21**, workflow extensions `ok:true` (6 groups), and MFA/security **26 checks passed**. See backend audit for exact commands, root causes, and remaining blockers. Isolated bootstrap cleanup still reports Windows `EPERM` for some temporary roots after process exit; suite assertions pass and repository/shared data was not deleted.

## Recommendation

**NOT READY FOR UAT.** The original 60/64 Chrome run and its findings are superseded by the passing 64/64 rerun above. The supported service enquiry and non-billable spare requisition APIs now pass browser verification. Full create/edit/view lifecycle acceptance, external configuration, and an approved requirement baseline remain open. See the [backend audit](SALES_ENGINEER_BACKEND_AUDIT_2026-10-14.md) for status and blockers.

No MFA/security-task files were modified. No repository changes were staged, committed, deployed, reset, or cleaned. Every test database and migration backup used a unique temporary test root; no shared or production DB was used. Bootstrap cleanup printed Windows `EPERM` for several of its own temporary roots at process exit. No repository or shared data was removed.

## Original Chrome audit: 17 failures and resolutions

The baseline audited 51 assertions: **34 passed, 17 failed**. The table below accounts for all 17 failed assertions, grouped by the same underlying defect where applicable.

| Original failing assertion(s) | Root cause | Resolution and new evidence |
|---|---|---|
| Empty priorities table; empty recent enquiries, quotations, and orders (4 assertions) | Application JavaScript exception interrupted `renderSalesEngineerDashboardLayout()` before those renderers ran. | Moved `fmtShortVal()` from the unrelated, function-local quote ribbon into shared scope. Empty table renderers now run; all four empty-state assertions pass. |
| Populated quote value; approval count and subtext (3 assertions) | Same formatter `ReferenceError` at `app.js:1729` aborted layout rendering before approval KPIs were updated. Authorized quote API/cache data did contain the records and amounts. | Shared formatter fixed. New browser run displays one sent quote worth ₹5.5 L and one pending discount approval. |
| Populated deals-won count and target subtext (2 assertions) | Target API fetch was asynchronous. Initial render showed the order count before target data arrived and did not update the KPI when the target response completed. The fixture also represented a “won” order with a quoted lead and sent (not accepted) quote, inconsistent with the supported conversion lifecycle and the target API’s won-lead calculation. | Extracted the KPI renderer and rerun it when the current-month target response arrives. Corrected isolated fixture to an accepted quote, won lead, and linked confirmed order. SQLite/API/UI now show one won deal against target two (50%). |
| Overdue banner visibility and headline (2 assertions) | The test labelled a callback due one hour earlier as “overdue”. CRM queues classify callbacks earlier than the current IST business-day start as overdue; a callback earlier today belongs in calls due now. | Changed only the fixture to place the callback on the previous CRM business day. Browser now verifies calls-due-today excludes it and overdue count/banner includes it. Product rules were retained. |
| Populated priorities row; recent enquiry, quotation, and order rows (4 assertions) | Same renderer exception left table bodies at their initial comments. The database/API had the seeded records, but UI render never ran. | Shared formatter fix lets all tables render. Test now compares authorized browser cache counts to isolated SQLite counts and verifies seeded customer/quote/order rows. |
| Mobile rail expected width ≤64px (1 assertion) | Stale test assumption: existing global mobile CSS intentionally converts the rail into a full-width bottom navigation bar, so a 390px computed width is expected. Inspection also showed the SE nav list retained a desktop vertical layout inside that bar. | Added SE-specific responsive rules: horizontal scrollable icon nav, hidden desktop-only rail chrome, zero mobile left offset, and bottom content space. Browser verifies 390×844 fixed 390×56 bottom nav, visible/clickable quotation control, correct view, and no page horizontal overflow. |
| Browser console must be error-free (1 assertion) | Application `ReferenceError: fmtShortVal is not defined` in `renderSalesEngineerDashboardLayout()`; captured stack pointed to `/js/app.js:1729`, called from panel switch. | Shared formatter resolves the exception. Latest Chrome audit captures full exception details and reports 0 console errors. |

The other noticed pre-fix mismatch—assigned-lead KPI expected 4—was a test assumption error: the KPI counts open assigned leads, while the fourth persisted lead is already won. The expectation now matches the supported open-lead definition (3); the separate deals-won KPI counts the linked won order (1). An empty quote-total assertion was normalized for the actual `₹0` display formatting.

## Files changed in this remediation

- `public/js/app.js`: shared currency formatter fixes the render exception; IST business month/day helpers align monthly target and callback calculations; deals-won KPI refreshes after async target response; the profile role label prefers “Sales Engineer” for that tier.
- `public/css/style.css`: Sales Engineer mobile bottom nav is horizontally scrollable with icon controls; hides desktop rail chrome; reserves mobile content space and removes desktop left offsets.
- `routes/rewards.js`: monthly target and progress query bounds use Asia/Kolkata month boundaries rather than UTC month boundaries.
- `test/sales-engineer-browser-and-data-audit.js`: full browser diagnostics; corrected overdue and won-order fixtures; database/cache/KPI/table evidence; IST boundary, mobile nav, empty/populated and unauthorized-access assertions; screenshots/profile in unique temporary artifacts.
- `test/rewards-gamification-verification.js`: gives its scratch DB a unique marked isolation root and verifies won-deal inclusion immediately before and exactly at IST month midnight.
- `services/hrms-geo.js`, `routes/leads.js`, `routes/tasks.js`: shared IST day bounds/date parsing for CRM work queues and task/follow-up writes.
- `test/sales-engineer-calling-followup-verification.js`, `test/lead-workday.test.js`: UTC-host and midnight-boundary regression coverage.
- `test/role-access-verification.js`, `test/sales-engineer-order-handoff-verification.js`, `test/rbac-discount-verification.js`: isolated database/output configuration plus authorization/handoff coverage.

## Browser evidence

The first follow-up attempt was blocked at `test/_bootstrap.js:startTestServer` by Windows `spawn EPERM`; the first permitted Chrome run passed 60/64. That snapshot is superseded by the P1 remediation rerun recorded at the top of this report, which passed 64/64.

First expanded `node test/sales-engineer-browser-and-data-audit.js` snapshot: **60 passed, 4 failed (64 total)** in Chrome Headless using a unique isolated database/server. The later current rerun and its evidence are summarized at the top. The initial run covered:

- Authenticated sales-engineer identity, role label, initials, and dedicated workspace.
- Empty-state dashboard KPIs/tables and `N/A` target behavior.
- Deterministic client checks across IST midnight and month boundaries.
- Populated dashboard: direct isolated-DB counts, API/cache owner scope, SLA, due-today versus overdue callback, active quote amount, pending discount approval, target denominator, alert banner, priority table, and recent leads/quotes/orders.
- Customer Requirements and Discount Approvals navigation aliases; return to Overview.
- Desktop screenshot at 1440×900, tablet at 1024×768, mobile at 390×844. Mobile bottom bar and quotation navigation interaction pass; page `scrollWidth === clientWidth`.
- Direct API access to a peer salesperson’s lead returned **403**. The initial run recorded three failed requests; latest rerun records 0 failed HTTP requests.
- Full browser console capture: `[]` (zero errors).
- Attendance check-in and check-out returned success and persisted status/timestamps/GPS coordinates to the isolated database.
- Service-enquiry create was rejected with 400 because the initial fixture used unsupported Gujarat. The corrected Karnataka fixture now passes create and duplicate-idempotency checks.
- The initial spare request returned 500. Current browser and focused pricing-safety tests pass. Inspection confirmed the mismatch was not simply a missing `unit_price` column: runtime migration already added that field; the unsupported master-create field was `gst_pct`. See the backend audit remediation update for current schema and billing-policy details.

Screenshots were written under that audit run’s `TEST_ARTIFACT_DIR`, inside its unique `technopac-test-se-browser-and-data-audit-*` temporary root. They were not added to the repository.

## API, security, date, and workflow regressions

Each suite below used isolated test data. The calling suite was run with `TZ=UTC` to confirm behavior is not dependent on the host timezone.

| Suite | Latest result |
|---|---|
| `node test/sales-engineer-panel-verification.js` | **29 passed, 0 failed**. Existing coverage is mostly empty-scope; browser audit now supplies populated dashboard/table evidence. |
| `node test/sales-engineer-calling-followup-verification.js` (`TZ=UTC`) | **30 passed, 0 failed**. Includes callback/task synchronization, duplicate protection, reschedule/completion, IST before/at-midnight buckets, summary consistency, and peer-write 403s. |
| `node --test test/lead-workday.test.js` | **3 passed, 0 failed**. |
| `node test/role-access-verification.js` | **142 passed, 0 failed**. Peer leads, quotations, technical data/documents are denied; unauthorized document download returns concealed 404. Direct CRM customer record is represented by its lead in this data model. |
| `node test/sales-engineer-order-handoff-verification.js` | **36 passed, 0 failed**. Accepted quote conversion, TIDS inheritance/completion, idempotency, revision gating, order handoff, and scope/self-approval denial. |
| `node test/enquiries-leads-workspace-verification.js` | **12 passed, 0 failed**. Validation, assignment authorization, search/pagination, peer denial, transitions, audit history, idempotency. |
| `node test/workflow-extensions-verification.js` | `ok: true`; **6 checks passed**, including service estimates/approval, route plans/audit, expense, marketing, feedback, and migration repeatability. |
| `node test/rbac-discount-verification.js` | **7 scenario groups passed**, including price/margin masking, discount gates, approval/revision, delegation, and spare-sales reports. |
| `node test/rewards-gamification-verification.js` | **82 passed, 0 failed** after isolation bootstrap correction; verifies target setting/progress, RBAC, incentives, recognition, and excludes the instant before IST November while including exactly IST midnight. |
| `node --check public/js/app.js`, `node --check routes/rewards.js`, `node --check test/sales-engineer-browser-and-data-audit.js` | Passed. |

The original calling-suite failures were test setup errors: telephony was not enabled/pinned to its simulation provider, and write fixtures retained `must_change_password`, so valid application guards returned 422/403. Fixtures now represent an enabled simulation actor and onboarded users; the permission guards are unchanged. The isolated duplicate-task assertion now starts from real active tasks, so it is no longer vacuous.

## Lifecycle coverage and remaining gaps

Evidence now covers lead assignment/scope, activity and audit transition, callback creation/reschedule/completion, technical data/TIDS handoff, quotation discount rules and approval status, accepted quotation to order, and peer access denial. The browser test seeds an accepted quote and won lead linked to an order to verify dashboard calculations and refresh rendering.

Still not proven sufficiently for UAT:

1. Full browser create/edit/view actions and persisted refresh across a real Sales Engineer transaction, including customer response, quotation revision, approval progression, and order tracking. Existing quote/order lifecycle tests are API suites; the dashboard browser audit seeds records directly into isolated SQLite.
2. Sales Engineer visit creation/check-in/out and service/spare-parts enquiry creation through the panel, including service workflow handoff. Existing workflow-extension coverage does not establish those Sales Engineer panel flows.
3. Browser permission-denied UI, invalid form submissions, API-error/loading states, and duplicate submissions for every relevant create action.
4. Confirm target and discount rules against the approved requirements source. The request’s referenced approved requirements document/diagram was not found.
5. Audit date-sensitive reporting outside the repaired lead/task and monthly-target paths.

Therefore the panel remains **NOT READY FOR UAT** despite the clean focused browser audit. Close the lifecycle and requirements-traceability gaps above, then rerun Chrome and the isolated suites before changing this recommendation.
# Urgent completion update — 2026-10-14

## Verified implementation change

The HRMS field-visit API now checks CRM lead visibility at scheduling and completion, rejects invalid date/type input, persists schedule/audit atomically, and on completion records a visit-specific customer timeline activity plus an optional explicitly requested CRM follow-up task. Visit completion, activity, task/callback synchronization and audit are transactional. Duplicate request and same-day distinct visit behavior was checked.

## Exact results

- `rtk node --check routes/hrms.js` — passed.
- `rtk node --check test/sales-engineer-field-visit-integration.test.js` — passed.
- `rtk node test/sales-engineer-field-visit-integration.test.js` — initial sandbox attempt: child spawn `EPERM`, 0 assertions; approved rerun against an isolated unique temporary DB: **16/16 passed**.
- `rtk node test/sprint2-workflows-verification.js` — fixture was corrected to supply the required test root/DB/backup/session isolation settings and marker; **39 passed, 0 failed**, including multi-line quote calculations/revision approval, PDF/share portal, order conversion, DSR scoping/data/export and HRMS regression checks.
- `rtk node test/sales-engineer-browser-and-data-audit.js` — **64 passed, 0 failed** in Headless Chrome on isolated data; desktop/tablet/mobile dashboard, navigation, service/spare actions, authorization, attendance persistence, 0 console errors and 0 unexpected failed requests. The audit did not exercise HRMS field-visit schedule/complete screens.
- `rtk node test/role-access-verification.js` — **142 passed, 0 failed** after visit route changes; direct-record and role-scope regression checks passed.

The prior matrix had stale missing claims for multi-line quotes and DSR. The focused suite now verifies those paths, along with quote PDF/share rendering and permissions. Customer history API exists for service engineers; full Customer 360 across sales/service/accounts under canonical identity remains unverified/partial. Sprint 2 fixture issue was a test setup defect, not an application authorization or workflow failure.

## Browser status and final decision

Desktop/tablet/mobile browser audit was rerun. It covers the Sales Engineer dashboard shell but does not drive field-visit scheduling, GPS start, completion or follow-up from the HRMS UI. Spare-parts billable operations remain blocked pending approved pricing, tax, currency and billing authority. Discount thresholds/approver delegation, attendance evidence/geofence policy and external delivery providers need approved values/configuration or acceptance criteria.

**Final status: NOT COMPLETE — NOT READY FOR UAT.** Field-visit API lifecycle, multi-line quotation, PDF/share, DSR and the tested dashboard/browser paths now have passing evidence. Remaining blockers include field-visit UI workflow verification, full Customer 360 identity/history acceptance, unresolved commercial/attendance decisions and required external provider configuration. See the current traceability matrix for status and next actions. No MFA/auth changes, shared/production DB changes, Git staging/commit/reset/clean, deployment or repository cleanup occurred.

