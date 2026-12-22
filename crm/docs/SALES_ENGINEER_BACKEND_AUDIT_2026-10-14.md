# Salesman / Sales Engineer Backend Audit — 2026-10-14

## Field-visit UI defect closure — 2026-10-14

### Windows test startup diagnosis and final verification

`test/_bootstrap.js:startTestServer` calls `spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env: spawnEnv(...), stdio: ['ignore','pipe','pipe'] })`. The executable resolved to existing `D:\\node.exe`; `server.js`, the working directory and temp path existed. A minimal child `node -e` launch from Node independently failed with `EPERM`, errno `-4048`, before involving the app or test DB. This identifies the cause as the managed execution sandbox denying child-process creation, not an invalid command, executable, argument list or test fixture. No bootstrap bypass or error suppression was added. The authorized suites were rerun with elevated execution permission; the normal isolated child server and temporary DB/backup behavior then worked.

### Changes

- `routes/hrms.js`: create validation uses canonical `sales_field` / `service` values (retains the old `sales` alias); added `PATCH /api/hrms/visits/:id` for authorized in-place edits of unstarted visits, with lead-scope validation, terminal/in-progress guard, JSON `history` entry, idempotent no-op retries and audit; added `POST /api/hrms/visits/:id/cancel` with owner/super-admin and linked-lead checks, existing `cancelled` status, cancellation reason in `history`, and audit. Completion follow-up notes include the visit ID and use the existing CRM task helper inside the completion transaction.
- `public/hrms.html` / `public/js/hrms-app.js`: visit selector now only offers role-authorized canonical values; Edit Visit loads saved fields and PATCHes the current ID; cancellation requires confirmation/reason and persists/reloads; completion collects outcome and optional IST follow-up date/time/notes; action controls reflect terminal status. The location panel says only “Recorded location” and no longer asserts geofence verification. Start feedback distinguishes unavailable location from recorded browser coordinates.
- `test/sales-engineer-field-visit-integration.test.js` expanded to cover visit type validation, edit, cancellation, access control, concurrency, history/audit, follow-up, and rollback.
- `test/sales-engineer-field-visit-ui-browser.test.js` uses isolated DB + Headless Chrome for actual HRMS UI/API interaction.

### Exact verification

| Command | Result |
|---|---|
| `rtk node --check tp_crm/routes/hrms.js` | Passed. |
| `rtk node --check tp_crm/public/js/hrms-app.js` | Passed. |
| `rtk node --check tp_crm/test/sales-engineer-field-visit-integration.test.js` | Passed. |
| `rtk node --check tp_crm/test/sales-engineer-field-visit-ui-browser.test.js` | Passed. |
| `rtk node test/sales-engineer-field-visit-integration.test.js` (elevated runner; isolated) | **29/29 passed**. Includes foreign owner denial, canonical/invalid types, edit existing row, cancel state/history, duplicate/concurrent actions, failed task rollback, IST follow-up timestamp and CRM activity/audit persistence. |
| `rtk node test/sales-engineer-field-visit-ui-browser.test.js` (elevated runner; isolated) | **18/18 passed** using Headless Chrome: create/validation/peer denial, canonical type control, concurrent create, edit same row, test-stub GPS snapshot, location wording, forced completion rollback error shown, retry completion/activity/follow-up, cancellation/history/reload, tablet/mobile no overflow, no uncaught console errors. The GPS test injected coordinates; real-device accuracy/geofence verification was not performed. |
| `rtk node test/role-access-verification.js` (elevated runner; isolated) | **142/142 passed**. Bootstrap cleanup logged Windows `EPERM` removing its temporary test root after assertions; test result was exit 0, and no repository or backup data was removed. |
| `rtk node --check routes/hrms.js`; `rtk node --check public/js/hrms-app.js`; syntax checks for both field-visit tests | Passed. |

### Customer 360 relationship finding

Schema evidence in `db/schema.sql`: `leads` is the available customer anchor; there is no canonical `customers` table/identity map. `service_complaints` stores its own customer name/contact values; machines, AMCs, visits, orders and quotations link to leads through separate relationships. The existing `routes/portal.js` history endpoint returns a lead plus service visits, AMCs and complaints, not a verified sales/accounts/spares/documents Customer 360. No matching or merge rules are present. That route has overlapping changes and was left untouched. Do not merge duplicate identities or rewrite historical/financial links until the owner approves canonical key, matching rules, authority and conflict handling. SE-CUST-01 remains partial / P1.

The panel remains **NOT COMPLETE — NOT READY FOR UAT**. The field-visit defects and test startup diagnosis are verified, but Customer 360 identity policy, approved spare billing/discount rules, discount limits, attendance geofence/evidence policy and production notification configuration remain unresolved. Schedule UI/API continues to collect a business date only; the existing schema has no scheduled-time column. Follow-up date/time is handled using Asia/Kolkata business time. No edits were made to MFA/authentication or Customer History (`routes/portal.js`) files; no Git stage/commit/reset/clean/deploy was performed.

## Final gap-closure and traceability update — 2026-10-14

**Decision: BACKEND NOT COMPLETE.** This update records isolated reruns after linked-record fixes and remaining requirement gaps in [the traceability matrix](SALES_ENGINEER_BACKEND_TRACEABILITY_2026-10-14.md). Pre-existing Git changes and user data were preserved; nothing was staged, committed, reset, cleaned or deployed. MFA/authentication source files were not edited. Initial test starts that failed with Windows `spawn EPERM` are not counted as passes or product failures; successful reruns are listed below. Guarded temporary-test cleanup can still report `EPERM` after assertions finish.

### Latest exact verification results

| Command | Result |
|---|---|
| `rtk node test/sales-engineer-browser-and-data-audit.js` | **64/64 passed** in Headless Chrome: empty/populated states, desktop/tablet/mobile, navigation, peer-lead 403, attendance and enquiry/requisition persistence, 0 console errors and 0 unexpected failed requests. |
| `rtk node test/sales-engineer-panel-verification.js` | **29/29 passed** for panel APIs and scoped dashboard/lifecycle behavior. |
| `rtk node test/role-access-verification.js` | **142/142 passed**; peer and role restrictions exercised through direct API paths. |
| `rtk node test/spares-pricing-safety-verification.js` | **25/25 passed**; coherent linked references, mismatched/missing/unauthorized links, non-billable policy and atomic stock dispatch. |
| `rtk node test/smart-service-complaint-routing.test.js` | **27/27 passed**; service enquiry create/idempotency and customer/machine scope. |
| `rtk node test/quotation-tids-link-integrity-verification.js` | **10/10 passed**; quote/TIDS and machine/order/customer integrity plus FK check. |
| `rtk node test/quotation-response-and-po-verification.js` | **21/21 passed**. |
| `rtk node test/sales-engineer-order-handoff-verification.js` | **36/36 passed**. |
| `rtk node -e "process.env.TZ='UTC'; require('./test/sales-engineer-calling-followup-verification.js')"` | **30/30 passed** under a UTC host timezone; callbacks/tasks immediately before and at IST midnight, due/overdue/dashboard count, synchronization, completion and access denials. |
| `rtk node --test test/lead-workday.test.js` | **3/3 passed** on final rerun, including the exact Asia/Kolkata midnight transition. |
| `rtk node test/workflow-extensions-verification.js` | `ok: true`; **6 workflow groups passed**. |
| `rtk node test/mfa-and-feedback-security.test.js` | All checks passed, including MFA fail-closed and verified-token enforcement; no auth/MFA source change. |

The browser test captured desktop/tablet/mobile screenshots to its unique temporary run root; the existing script also mirrored screenshots to the external Antigravity evidence directory. Windows cleanup emitted `EPERM` for some test roots after completion; roots were not manually removed.

### Linked-record integrity fixes

- `routes/spares.js` checks the supplied complaint, visit, order, machine and customer references for visibility and matching customer/machine association before creating a requisition. Tests confirm coherent links save, inconsistent links do not leave partial rows, peer links are denied, and conditional stock deduction is atomic/exactly once.
- `routes/quotations.js` now checks explicit TIDS existence and same-lead ownership before quote persistence; malformed, missing, cross-customer and peer cases return controlled client/auth errors.
- `routes/service-complaints.js` validates machine/customer linkage and Sales Engineer scope before insert; invalid combinations leave no complaint row.
- `routes/machines.js` validates originating order existence and same-customer linkage, derives customer from the order if omitted and wraps machine+warranty creation atomically. The new test exposed an actual response-time `ReferenceError` after transaction wrapping because `wid` was not returned from the transaction callback. That defect was fixed; the focused suite now passes 10/10.
- The schema has foreign keys for the individual links, and focused fixtures report no FK violations. The route layer enforces semantic equality across distinct records. `orders` has no direct machine-id column; `machines.order_id` is the available relationship, so no unsupported reverse link was introduced.
- Full field-visit completion, outcome, linked history and automatic follow-up remain partial/unverified; route-planning evidence is not treated as proof of that workflow.

### Remaining blockers and business decisions

1. Spare billing remains safely disabled. An owner must identify whether the existing approved price list is authoritative, plus currency, tax basis, effective dates, discounts, invoice behavior and authority to enable/approve billable requests.
2. Discount bands, minimum margin/floor, high-value threshold and approver delegation need business sign-off.
3. The current requirements matrix marks multi-line quotations missing and identifies PDF/share, DSR/export and customer 360 gaps. The owner must confirm these are release requirements and approve acceptance criteria.
4. Clarify whether a completed field visit must automatically create a follow-up and approve visit outcome/location evidence semantics.
5. Live email/WhatsApp/telephony delivery is unverified; calls were simulated and no provider delivery was claimed.
6. Attendance persistence is verified, but production geofence/selfie policy is not configured; the browser fixture was flagged accordingly.

No test in this update used the shared or production database. The smallest safe next step is owner approval of the spare pricing/billing decision (or explicit exclusion of billing); keep billing blocked until then. Other requirement-specific blockers and evidence are itemized in the traceability matrix. **BACKEND NOT COMPLETE; Salesman/Sales Engineer Panel NOT READY FOR UAT.**

## P1 remediation and verification update — 2026-10-14

The original audit findings below were independently rerun after focused corrections. The status rows and defect list in that earlier snapshot must be read with this update: the spare request 500 was **not reproducible** in the latest isolated Chrome run; the failure traced to stale assumptions/contract drift, while the lack of an approved spare pricing policy is a real configuration gap that remains safely blocked.

| Exact command | Latest result |
|---|---|
| `rtk node test/sales-engineer-browser-and-data-audit.js` | **64 passed, 0 failed / 64 total** in Headless Chrome with isolated DB. Spare requisition and service enquiry persisted; duplicate service enquiry was idempotent; peer lead returned 403; check-in/out persisted; console errors 0; unexpected failed API requests 0. |
| `rtk node test/spares-pricing-safety-verification.js` | **25/25 passed in final gap-closure rerun**; see newer update above for cross-record integrity coverage. |
| `rtk node test/smart-service-complaint-routing.test.js` | **27/27 passed in final gap-closure rerun**; see newer update above for customer/machine checks. |
| `rtk node test/sales-engineer-panel-verification.js` | **29/29 passed**. |
| `rtk proxy powershell -NoProfile -Command '$env:TZ = "UTC"; node test/sales-engineer-calling-followup-verification.js'` | **30/30 passed**, including callback/task before-midnight overdue and midnight current-day consistency for Asia/Kolkata. |
| `rtk node test/role-access-verification.js` | **142/142 passed**. |
| `rtk node test/sales-engineer-order-handoff-verification.js` | **36/36 passed**. |
| `rtk node test/quotation-response-and-po-verification.js` | **21/21 passed**. |
| `rtk node test/enquiries-leads-workspace-verification.js` | **12/12 passed**. |
| `rtk node --test test/lead-workday.test.js` | **3/3 passed**, including one millisecond before and exactly at Asia/Kolkata midnight. |
| `rtk node test/rbac-discount-verification.js` | **7/7 scenario groups passed**. |
| `rtk node test/workflow-extensions-verification.js` | `ok: true`; **6 workflow groups passed**. |
| `rtk node test/mfa-and-feedback-security.test.js` | **26 numbered security checks passed**; no MFA/auth implementation files changed. |

The spare catalog/request schema is now explicit and fresh DB prices/costs are nullable (no invented 2500/1500 defaults); new requests default to non-billable. Existing legacy price/cost data is left intact, masked from these routes, and not used to bill. The parts POST now accepts the supported inventory-only shape instead of attempting to insert undeclared `gst_pct`. When any price/tax/currency or billable status is supplied, the server returns 409 `SPARE_PRICING_POLICY_UNCONFIGURED`. Approval/dispatch operates as inventory requisition; the decision and conditional stock deduction now run in one immediate transaction, the dispatched state is terminal, and concurrent retries are verified to deduct once. Final isolated checks now cover consistency/scope for complaint, visit, order and machine links; full visit lifecycle remains unverified.

Service-enquiry deduplication is now within an immediate DB transaction; keyed retry access is bound to the original `logged_by` actor, and rapid matching duplicate checks are scoped to that actor. Foreign actor key replay receives a generic 409 with no ticket. The former Gujarat 400 was an unsupported browser fixture state; the supported-state browser run passes. The smart-routing suite had a stale ad hoc DB harness and implicit shared-DB customer assumptions; it now uses `_bootstrap` and an explicit Alpha Spices fixture. Bootstrap cleanup still printed Windows `EPERM` for its own isolated temp roots after the suites completed; test assertions passed, and no shared/production DB was used.

Updated decision remains **BACKEND NOT COMPLETE**. Pricing remains disabled pending approved price/tax/currency rules; approved requirements authority is unclear; several required Sales Engineer workflows are still missing or only partially evidenced as listed below. Browser status is now verified for this audit only; it is not a complete full-lifecycle UAT pass.

## Initial audit snapshot (superseded by verification update above)

**BACKEND NOT COMPLETE.** At the initial audit snapshot, the expanded Chrome run reported a spare request 500 and a Gujarat service-enquiry fixture rejection. These findings are superseded by the P1 remediation section above: latest Chrome passed 64/64, spare requests are inventory-only with billing blocked, and service idempotency passed in isolated tests. The backend still has the incomplete scope and policy blockers listed in the current update.

There is also no confirmed, approved requirement baseline in this workspace. The available Sales Engineer documentation and `requirement_traceability_matrix.csv` provide useful requirements, but their approval authority is not established. The traceability matrix itself marks daily sales tracking/DSR (REQ-3.2) missing, multi-line quotes (REQ-2.5) missing, PDF/share (REQ-2.6) defective, and several other requirements partial. Passing test counts do not close these workflow and acceptance gaps.

## Audit scope and safety

The initial read-only audit reviewed the latest panel completion report, Sales Engineer implementation reports and documentation, the requirement traceability matrix, current Git status, relevant API routes/services, schema, authorization helpers, and selected isolated regression suites. At that snapshot application code was not changed. The later focused P1 remediation updated routes/schema/test fixtures as summarized at the top. No reset, clean, stage, commit, deploy, or repository-data deletion was performed. Rerun server-backed suites used isolated temporary SQLite files; their startup/migration backup output showed unique `technopac-test-*` temporary roots.

## Requirement-wise assessment

| Workflow / requirement | Status | Evidence and remaining gap |
|---|---|---|
| Authentication and MFA boundary | **Implemented and verified** | `rtk node test/mfa-and-feedback-security.test.js`: all 26 numbered checks passed. Covers fail-closed unconfigured MFA, required/invalid/valid codes, and rejection of unverified API tokens. No MFA/auth code was changed. |
| Sales Engineer role scope and direct record/file access | **Implemented and substantially verified** | `rtk node test/role-access-verification.js`: 142/142 passed. Includes direct peer lead/quotation/order/technical document denial and upload scoping, plus unrelated-role restrictions. This suite does not prove every route/action against the full configured permission matrix. |
| Lead/customer capture, assignment, and lifecycle | **Partial** | `rtk node test/enquiries-leads-workspace-verification.js`: 12/12 passed for validation, assignment authority, scoped list/search, peer denial, transitions, audit history, idempotency. A standalone customer-master/360 record workflow is not established by this evidence; lead rows currently represent prospective customers. Matrix REQ-3.3/3.4 is partial. |
| Dashboard / My Work APIs | **Implemented, partially verified** | Panel API suite: 29/29; expanded Chrome audit verified populated/empty dashboard counts, scoped data, date buckets, alerting and recent tables. The panel checks do not establish a complete reporting/DSR acceptance contract. |
| Calls and follow-ups | **Implemented and verified for simulation** | `rtk node test/sales-engineer-calling-followup-verification.js`: 30/30, including callback/task synchronization, completion, rescheduling, duplicate protection, peer-write denials, and IST midnight boundary. `rtk node --test test/lead-workday.test.js`: 3/3. These verify application behavior using the simulation setup; they do not establish a live telephony provider or carrier delivery. |
| Call assignment / inbound routing | **Partial; simulation only** | Calling tests verify outbound initiation and wrap-up, while role-access tests verify that Sales Engineers cannot invoke simulation-only inbound controls. No live provider routing, callback assignment, or carrier-side delivery was exercised. |
| Daily sales tracker / DSR and export | **Missing / unverified** | The available matrix marks REQ-3.2 missing. No end-to-end API/persistence/export evidence was found in this audit. |
| Technical requirements / TIDS and documents | **Partial** | Order-handoff suite: 36/36 for TIDS inheritance, completeness checks, approval transition and owner restrictions. Role-access suite denies peer technical documents. Full Sales Engineer create/edit/version workflow and all attachment lifecycle paths were not independently exercised. |
| Quotations, customer response, PO, and order conversion | **Partial, core conversion verified** | `rtk node test/quotation-response-and-po-verification.js`: 21/21, including negotiation, rejection reasons, acceptance, PO upload persistence/download, metadata, dispatch gate and JSON compatibility. `rtk node test/sales-engineer-order-handoff-verification.js`: 36/36 for accepted-quote conversion, linkage, idempotency, revision gate and downstream technical handoff. Requirement matrix still marks quotation revisions/high-value gates partial, multi-line quotes missing, and PDF/public-share defective; those requirements were not revalidated here. |
| Discount approval | **Implemented, partially verified** | `rtk node test/rbac-discount-verification.js`: all seven scenario groups passed for tested price/margin masking and approval/delegation gates. This is not a complete proof that all documented discount bands and high-value thresholds match an approved baseline. |
| Order tracking / handoff | **Implemented and verified for covered lifecycle** | 36/36 handoff checks verify conversion, technical questionnaire carry-over, duplicate conversion, revision gating, production approvals, and cross-owner/self-approval denials. Broader payment, dispatch, delivery, and installation tracking remain outside this Sales Engineer-specific evidence. |
| Attendance check-in/out | **Implemented and API persistence verified** | Expanded Chrome audit successfully posted check-in and check-out as the Sales Engineer and confirmed timestamps, status, and coordinates in the isolated DB. That fixture had no configured geofence and no selfie, so the record was flagged; a production-ready geofence/selfie policy/configuration was not validated. |
| Field visits / route plans | **Partial** | Route planning and approval are covered by the workflow-extension suite and MFA/security route-plan checks. The actual Sales Engineer service-visit creation/completion path and its linkage to customer/service records are not established by the current evidence. |
| Service enquiries / complaints | **Implemented, partially verified** | Complaint creation validates against active operating branches. In Chrome the fixture used Gujarat and correctly received 400 (`Select one of Technopac's operating branch states`); Gujarat is absent from the seeded active branch set (`Telangana`, `Andhra Pradesh`, `Karnataka`, `Kerala`, `Tamil Nadu`). This is a stale test fixture, not evidence of a product defect. The duplicate request was consequently rejected before reaching idempotency, so service-enquiry duplicate prevention remains unverified. A separate smart-routing suite could not start because its harness omitted required isolation settings. |
| Spare-parts request and inventory | **Inventory-only request verified; billing blocked** | Latest Chrome and focused suite pass creation/persistence and financial-field masking. No approved spare price/tax authority exists, so pricing/billable inputs are rejected with 409. Linked scope variants and full approve/reject/dispatch stock-consistency cases remain to verify. The old HTTP 500 is not reproducible and its diagnosis as missing `unit_price` was inaccurate: current runtime migration adds that column; the POST/master contract mismatch was `gst_pct`/unsupported commercial inputs. |
| Notifications and email | **Partial; external delivery unverified** | In-app notification behavior is exercised in rewards and workflow tests. `services/notify.js` explicitly returns `{sent:false, mode:'log'}` when email/WhatsApp credentials or a recipient are absent, and logs errors on transport failure. No SMTP/WhatsApp live delivery was attempted or proven. |
| Telephony integration | **Simulation only verified** | Calling suite pins the simulation actor/provider and tests call initiation/wrap-up. `config/telephony.js` supports unconfigured/simulation/provider modes; no commercial carrier account, callback, or live call was verified. |

## First audit snapshot results (superseded where indicated above)

All server-backed suites below were isolated. Earlier attempts inside the restricted process sandbox failed at child-process launch with `spawn EPERM`; reruns outside that restriction completed. A non-blocking cleanup warning remained for isolated temp directories on Windows (`EPERM`); it did not affect test results or repository data.

| Exact command | Result |
|---|---|
| `rtk node test/sales-engineer-panel-verification.js` | **29 passed, 0 failed** |
| `rtk proxy powershell -NoProfile -Command '$env:TZ = "UTC"; node test/sales-engineer-calling-followup-verification.js'` | **30 passed, 0 failed** under host `TZ=UTC`; includes callback/task IST boundary checks |
| `rtk node --test test/lead-workday.test.js` | **3 passed, 0 failed** |
| `rtk node test/role-access-verification.js` | **142 passed, 0 failed** |
| `rtk node test/sales-engineer-order-handoff-verification.js` | **36 passed, 0 failed** |
| `rtk node test/quotation-response-and-po-verification.js` | **21 passed, 0 failed** |
| `rtk node test/enquiries-leads-workspace-verification.js` | **12 passed, 0 failed** |
| `rtk node test/rbac-discount-verification.js` | **7 scenario groups passed** |
| `rtk node test/workflow-extensions-verification.js` | `ok: true`; **6 workflow groups passed**, including field-route planning/audit and service-estimate lifecycle |
| `rtk node test/rewards-gamification-verification.js` | **82 passed, 0 failed** |
| `rtk node test/mfa-and-feedback-security.test.js` | **26 numbered checks passed** |
| `rtk node test/sales-engineer-browser-and-data-audit.js` | **60 passed, 4 failed / 64 total** in first isolated Chrome run; superseded by the later **64/64** run in the update above. The failed browser checks were caused by an unsupported state fixture, dependent duplicate check, an assumed spare POST contract, and aggregate failed-request count. |
| `rtk node test/smart-service-complaint-routing.test.js` | Could not start before test-harness correction: custom harness lacked required isolation marker vars. Now **22/22 passed** using `_bootstrap` and explicit fixture data (see update). |

The initial Chrome run's API request failures were exactly two service-enquiry attempts with unsupported Gujarat and one spare-parts request. The later Chrome run recorded no failed API calls and is the current evidence. Desktop/tablet/mobile coverage and populated/empty datasets were performed, but browser coverage still does not prove every create/edit/view workflow.

## Confirmed defects and blockers

1. **P1 — Approved spare-parts price/tax policy is missing.** The application now blocks commercial spare requests and preserves inventory-only requisitions. An authorized source for price, currency, tax, and billability must be approved/configured before charging customers or exposing prices.
2. **P1 — Spare request approval and linked-scope combinations need fuller verification.** Add isolated tests for manager approve/reject/dispatch, exactly-once stock decrement, cross-state request denial, and mismatched complaint/visit/order/machine linkage. Do not use test counts from the inventory-only suite as evidence of these cases.
3. **P1 — Service enquiry creation and idempotency are now verified for covered paths.** Current 22/22 routing test and 64/64 browser test cover supported-state create, concurrent identical key, exactly one row, and different-actor key replay denial. Broader service handoff/history cases remain partial.
4. **P1 — Requirements traceability is incomplete/authority unclear.** Available requirement matrix includes missing/defective/partial panel requirements (including DSR, multi-line quotation, PDF/share, customer 360, and pricing thresholds), but no signed approval baseline was established. Obtain/confirm the accepted scope and map each requirement to a passing backend check or approved exception.
5. **P1 — Customer response/revision and field-visit breadth incomplete.** API quote-response and order tests pass, but revision-history immutability, route-to-service-visit lifecycle, Sales Engineer service visit completion, and full customer-record workflow are not covered end-to-end.
6. **Environment — Windows isolated-temp cleanup warning remains.** The shared bootstrap reports `EPERM` while removing some completed test roots. Assertions pass and root paths are unique/guarded; cleanup behavior warrants a separate harness fix, without manual deletion of unrelated files.

## Dependencies and external configuration

- Confirm the authoritative approved Sales Engineer requirements, including branch operating states, pricing and discount bands, target formulas, and required workflow scope.
- Configure and verify SMTP (`SMTP_HOST` plus applicable sender/auth settings) and WhatsApp Cloud API credentials if actual customer delivery is acceptance-critical. Current tests only prove application behavior/log fallback.
- Configure an approved commercial telephony provider and callback/webhook secrets if live calling is required. Current successful call tests use simulation.
- Configure branch geofences and the accepted attendance selfie/GPS evidence policy; the isolated attendance fixture was flagged without those settings.
- Define an authoritative spare-parts price/tax and billing-status policy before allowing billed requests.

## Prioritized remaining backend work

1. **Smallest safe remediation:** obtain approval for spare price/tax/currency/billing authority (or formally keep billing unavailable), then add isolated approve/reject/dispatch and cross-owner linked-record tests for inventory requisitions.
2. Complete service-enquiry service handoff and audit/history evidence; retain actor-scoped atomic idempotency behavior.
3. Establish the approved requirements source and close requirement-wise evidence for customer record management, TIDS/document lifecycle, quotation revision/PDF/share/multiline pricing, discount limits/high-value escalation, service visits, and DSR/export.
4. Verify branch geofence/selfie policy, and document external delivery/telephony setup separately from local simulation/log-mode results.
5. After backend gates pass, rerun role access, data integrity, browser workflow, and MFA regression suites against fresh isolated data. Do not begin frontend polishing before then.

## Source evidence

- Previous panel audit: `docs/SALESMAN_PANEL_END_TO_END_COMPLETION_2026-10-14.md`.
- Requirements and implementation sources reviewed: `requirement_traceability_matrix.csv`, `TECHNOPAC_CRM_SALES_ENGINEER_COMPLETE_DOCUMENTATION.md`, and Sales Engineer Phase 1–5 implementation reports.
- Key implementation/schema files reviewed: `routes/leads.js`, `routes/tasks.js`, `routes/attendance.js`, `routes/quotations.js`, `routes/orders.js`, `routes/spares.js`, `routes/service-complaints.js`, `routes/field-routes.js`, `routes/telephony.js`, `routes/notifications.js`, `routes/reports.js`, `services/notify.js`, `services/hrms-geo.js`, `middleware/auth.js`, `server.js`, and `db/schema.sql`.
## Urgent panel completion update — 2026-10-14

### Focused field-visit remediation

`routes/hrms.js` now enforces the caller's CRM lead visibility before scheduling a visit, validates real calendar dates and visit type, and schedules visit creation atomically with its audit. Completion now validates the linked lead and optional next follow-up, reconciles a distinct CRM customer activity per visit, persists follow-up through the canonical CRM task helper, and commits completion/activity/task/audit in one transaction. Repeated schedule and completion requests remain idempotent; two distinct visits on one day remain distinct activities. The supported visit-completion contract makes the next follow-up optional and explicitly selected.

| Exact command | Result |
|---|---|
| `rtk node --check routes/hrms.js` | Passed syntax check. |
| `rtk node --check test/sales-engineer-field-visit-integration.test.js` | Passed syntax check. |
| `rtk node test/sales-engineer-field-visit-integration.test.js` | Initial sandbox run failed before assertions with Windows `spawn EPERM`; not counted. |
| `rtk node test/sales-engineer-field-visit-integration.test.js` (process-spawn approval, unique temp DB) | **16/16 passed**. Covered peer-lead denial/no write, invalid date, concurrent duplicate scheduling, owner/GPS start, foreign owner denial, follow-up persistence failure rollback, Asia/Kolkata callback timestamp, CRM activity/task/audit persistence, separate same-day visit, and idempotent retry. |
| `rtk node test/sprint2-workflows-verification.js` (isolated unique DB/upload paths) | First two attempts exited before assertions. Diagnosis: stale test fixture set `DB_PATH` but omitted the four required isolation values and used the wrong root marker. Fixture corrected to use unique root/DB/backup/upload paths and `.technopac-test-root`. Final result: **39 passed, 0 failed**, including multi-line quotations, quote PDF/public portal, approval paths, DSR scopes/exports and additional HRMS flows. |
| `rtk node test/sales-engineer-browser-and-data-audit.js` | **64 passed, 0 failed** in Headless Chrome on isolated data; empty/populated desktop view, tablet and mobile widths, navigation, authenticated scope, service/spare requests, attendance API persistence, 0 console errors and 0 unexpected failed requests. Post-test temp-root cleanup reported `EPERM`; checks had already completed. This did not exercise HRMS field-visit scheduling/completion in the browser. |
| `rtk node test/role-access-verification.js` | **142 passed, 0 failed** on isolated data after the HRMS authorization change; included direct peer-lead/quotation/document access and scope restrictions. Temp-root cleanup reported `EPERM` after assertions. |

### Reconciliation of stale gap statements

The traceability matrix previously said multi-line quotation support and DSR endpoints were missing; these findings were stale. After the fixture repair, current isolated acceptance passed for quote item persistence/calculations, approval recalculation, PDF bytes, share-link/public multi-item rendering, quote-to-order line data, DSR records/scoping/date windows, CSV/XLSX and export denial. These are now **verified for tested scope**. Public-token expiry/revocation semantics and full cross-module Customer 360 under canonical identity remain unverified. Service-engineer customer history exists but does not prove cross-sales/service/accounts 360.

### Remaining blockers and verdict

- **P1 workflow/browser gap:** Chrome verified the main Sales Engineer shell and API actions on desktop/tablet/mobile, but it does not exercise the separate HRMS field-visit scheduling/completion UI or the new optional follow-up fields. Add a browser scenario for schedule → GPS start → complete → follow-up and inspect responsive controls.
- **P1 scope/identity blocker:** Customer 360 across sales, service and accounts lacks verified canonical customer identity/merge semantics and full cross-module acceptance.
- **P1 business decisions:** spare price source (including whether the approved list is authoritative), currency/tax/effective-date/billing authority; discount bands/floors/escalation; attendance evidence/geofence policy; notification providers/delivery semantics.
- **Browser:** Headless Chrome was run (64/64); the HRMS field-visit lifecycle itself still needs UI-level browser verification. The separate mobile and desktop panel checks did not cover each visit action.

**Decision remains BACKEND NOT COMPLETE — Salesman/Sales Engineer Panel NOT READY FOR UAT.** The field visit gap is closed for the tested API lifecycle; other acceptance evidence and business decisions remain open. No MFA/authentication files were edited. No shared or production database was used for tests. No Git staging, commit, reset, clean, deployment or repository cleanup was performed.

