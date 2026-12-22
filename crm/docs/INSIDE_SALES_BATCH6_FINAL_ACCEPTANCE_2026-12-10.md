# TECHNOPAC CRM — Inside Sales Batch 6 Final Acceptance

**Audit date:** 10 December 2026  
**Repository state:** local working tree only; no commit, deployment, push, live database, real customer message, or provider credential was used.

## Acceptance decision

**Inside Sales is not production-ready and Batch 6 is not fully accepted.** The individual services and several isolated API workflows are implemented, and the checks that could run in this environment passed. Full direct-API role regression and rendered browser acceptance remain incomplete because test suites that launch a child HTTP server fail with `spawn EPERM`; the browser automation CLI is also unavailable. No live provider was configured or verified.

**Controlled local demo readiness: limited.** Use synthetic records and an isolated test database only. Do not use the present audit as authorization for live customer intake, provider activation, or a production rollout.

## 1. Final feature audit

| Area | Classification | Evidence and remaining gap |
|---|---|---|
| Enquiry Desk, queues, capture recovery and assignment | Implemented; component tests passed | Batch 1–5 reports document the eight queues, retry, assignment eligibility, assignment history and strict coverage. The current desk UI/API suite could not start this run. |
| Structured Sales Engineer coverage | Implemented; partial tests passed | Coverage migration and eligibility assertions ran before the coverage suite hit `spawn EPERM`; Batch 5 concurrency suite independently tested city/state/product/availability enforcement. Full coverage configuration HTTP suite remains unverified this run. |
| Location verification and corrections | Implemented; tested | Isolated location/correction/SLA suite: **50/50**. |
| First-contact SLA and reminder/escalation service | Implemented; service tested | The 50/50 suite exercised assignment-time SLA cycles, reminder, escalation, resolution and history. It does not establish real email/SMS delivery. |
| Dashboard filters, reports, CSV export and daily summary | Implemented; API/service tested | Batch 4 suite: **23/23**, including combined filters, scoped counts, export permission/no mutation, schedule and duplicate prevention. Delivery test recorded an in-app result and an email `not_configured` result. |
| Shared assignment and concurrency | Implemented; worker concurrency tested | Batch 5 suite: **22/22**, including 40 simultaneous enquiries across two independent worker threads, contested lead, manual/automatic race, duplicate external reference, rollback and strict eligibility. This is not a multi-host or live HTTP load test. |
| Inside Sales read/correction/reassignment permissions | Implemented; partially tested | Existing route-level checks appear in the code and the Batch 2/4 tests cover selected API actions. Full role matrix direct-API regression did not run because its test server could not spawn. |
| Role restrictions in Batch 6 | Hardened; guard/service tests passed | This audit found generic lead activity, appointment/factory visit and reminder/opt-out writes that depended on configurable permissions. Explicit Inside Sales guards were added. Finance direct rights and the sales-payment bypass were also denied for Inside Sales. See §2. |
| Full cross-panel end-to-end journey | **Implemented components; not fully tested end to end** | Ingestion, assignment, SLA, contact, recovery and reporting each have isolated evidence, but the requested complete sequence was not verified through one authenticated browser journey. Service/AMC routes and role regressions are among suites blocked by process creation. |
| Full-panel UI usability and responsive acceptance | **Not verified** | Static source review only. No browser crawl, console/network capture, click-through, desktop/mobile screenshot or first-time employee usability session was possible in this turn. |

## 2. Security and permission findings

### Verified by code review

- Call logging, disposition and language handover already use the Inside Sales activity guard. `routes/tasks.js` and `routes/actions.js` apply a router-wide mutation guard.
- Technical data writes and file additions are explicitly blocked; technical requirement edits use the technical-data permission path.
- All quotation mutations are blocked by the quotations router policy. Discount approval additionally requires an approver role and `discount_approvals:A`.
- Sales order approval/completion routes require the production/management approval tier list; Inside Sales is not a member.
- Purchase / Stores service access is restricted to Purchase / Stores and Super Admin; the service rechecks approver authority and prevents self-approval.
- AMC status approval is restricted to management tiers and requires `amc_management:A`.
- Service closure requires a mutable Service Engineer / support / management scope and its customer/report review gate; Inside Sales is not a service-management tier.
- User/account and company configuration routes use Super Admin, CRM Admin or other explicitly named administrative tiers. State Head is not automatically granted Inside Sales configuration authority.
- HOT qualification is handled by the governed sales-workflow service, whose write path is limited to the assigned Sales Engineer or Super Admin; State Head actions are separately scoped.

### Batch 6 fixes made

1. `POST /api/leads/:id/activity` now permits Inside Sales view telemetry only. It blocks `contact_attempted` and `customer_responded`, preventing a generic append-only activity request from being used to create customer-contact evidence or resolve a Sales Engineer's first-contact SLA.
2. Inside Sales writes to appointment mail, factory visits, reminder pause/resume and opt-out are denied even if a configurable calls permission is accidentally granted.
3. Finance access is denied for the `inside_sales` tier at the Finance service boundary, even if a stale or accidental finance entitlement exists.
4. `requireFinanceRight` denies Inside Sales before the existing non-Accounts payment-report bypass. Other Sales Engineer owner-reported payment flows remain unchanged.

### Permission test limits

The two new guard tests passed (**11/11 combined**, including 13 distinct Finance rights denied). They test middleware/service boundaries with synthetic users; they are **not a substitute for authenticated HTTP direct-API tests** for every route. The Inside Sales desk, role-access, discount, order, service and AMC HTTP suites could not start their local child server in this environment. Do not state that every approval URL has passed a direct HTTP denial test yet.

## 3. Integration configuration and evidence

The local source contains endpoint/connector implementations. There is no verified provider delivery or provider sandbox result from this audit. The local database was not inspected for live delivery history; consequently no “last success” or “last failure” timestamp is asserted.

| Source | Local route / connector and mapping | Credential / provider setup and duplicate/recovery behavior | Status |
|---|---|---|---|
| Website enquiry form | `POST /api/leads/webhook/`; shared-secret ingestion maps customer, contact, location, product, source, campaign and requirement fields | Configure the CRM webhook secret in the website form. Existing `external_lead_id` uniqueness prevents replay duplicates; failed payloads enter recovery when eligible. | Implemented endpoint; provider delivery not verified |
| Google Ads | Uses the generic lead webhook/normalized payload; no direct Google Ads OAuth connector was verified | Configure a Google Ads Lead Form webhook/approved bridge, field mapping and shared secret. Carry a stable external lead ID. | Pending provider/bridge configuration; not live-verified |
| Meta / Facebook / Instagram | Generic webhook accepts normalized Meta `field_data`/`fields`; the exception test exercised field mapping with a fake payload. Raw `leadgen_id` lookup requires a bridge/provider fetch. | Configure Meta app/page/form permissions and a lead retrieval bridge, or use the documented normalized webhook bridge; map IDs and fields and set secrets. WhatsApp credentials are separate. | Mapping implemented; real Meta/Instagram delivery not verified |
| IndiaMART | Poller and normalized ingestion in `routes/webhook.js`; maps `UNIQUE_QUERY_ID`, buyer, location and requirement fields | Super Admin configures IndiaMART API key; scheduled poll is every 15 minutes. External ID is checked before insertion; failures can be retained/retried where the poller records them. | Connector code present; API key/provider delivery not verified |
| JustDial | `POST /api/leads/webhook/justdial`; maps `leadid`, name, phone, company, city/state and category | Configure `justdial_webhook_secret` with JustDial and send it in the supported secret header. External lead ID supports deduplication; no live retry/provider result verified. | Endpoint present; not configured/verified |
| WhatsApp | `POST /api/webhook/whatsapp`; signature validation and message-ID based duplicate protection | Configure Meta WhatsApp Cloud API callback URL, verify token, app secret/signature and phone-number credentials. Retry/recovery depends on message event and capture-failure handling. | Endpoint present; provider callback not verified |
| Email / IMAP | `services/email-poller.js` uses IMAPFlow/MIME parsing and the common ingestion pipeline; deduplicates Message-ID and recent sender | Configure host, port/TLS, user, mailbox, poll interval, enablement and `IMAP_ENCRYPTION_KEY`; re-enter the password after setting encryption key. Source code documents testing against mock messages only; no real IMAP server was used. | Implemented connector; real mailbox not verified |
| Dealer referral | `POST /api/dealer-portal/enquiries` and dealer portal service; dealer identity/scope firewall and enquiry duplicate check | Create/activate dealer accounts and set dealer feature permissions. Portal resubmission is subject to its duplicate check; no provider webhook retry needed. Dedicated end-to-end dealer workflow suite was not run here. | Portal implemented; final E2E not verified this turn |
| Phone / manual | Authenticated `POST /api/leads`; category/source are recorded and shared assignment is used | Requires an authorised employee and required enquiry data. Assignment and repeat checks apply. | Local workflow; full browser acceptance not verified |
| Exhibition / walk-in / offline referral | Same authenticated manual capture path with the appropriate source value | Configure/select source labels and train employees to capture a stable contact/location. No external provider credentials. | Local workflow; full browser acceptance not verified |

No credentials were requested, printed, invented or tested. No real customer messages were sent.

## 4. UI review recommendations

Review basis: existing master audit, route/UI source and isolated API tests. Since a browser could not be launched, these are product recommendations, not rendered-screen verification. Nothing was removed.

| Screen or action | Classification | Reason |
|---|---|---|
| Dashboard | KEEP | Fast operational summary; use the tested combined filters and clickable cards as the entry point to work queues. |
| All Enquiries | KEEP; SIMPLIFY | Needed for lookup and record review. Keep only high-value columns visible by default; put secondary fields in record detail. |
| Service Complaints | KEEP | Different SLA, owner and resolution workflow from sales enquiries; retain its dedicated list and actions. |
| AMC Requests | KEEP | Contract/renewal workflow has different approval and lifecycle rules; do not merge its write workflow into sales capture. |
| Missing Details | KEEP | Clear, actionable queue that prevents incomplete records from being assigned as verified work. |
| Possible Duplicates | KEEP | Human review avoids destructive auto-merge; show the matched field and both records clearly. |
| Failed Captures | KEEP | Recovery and audit surface; display source, reason, attempts and retry state in plain language. |
| Unassigned Enquiries | KEEP | Critical safety queue when no eligible engineer exists; show the exact eligibility failure reason. |
| Location Verification | KEEP; SIMPLIFY | Keep original and proposed values side by side, with one reason field and a clear verify/request-review action. |
| Assignment Exceptions | KEEP; MERGE with Unassigned filters where possible | Preserve the audit/history, but avoid making employees choose between overlapping queues when the same lead is unassigned. |
| Overdue First Contact | KEEP | Manager action list driven by the SLA history; retain breach history after contact resolves the active state. |
| Reports and export | KEEP; SIMPLIFY | Keep detailed analysis behind one Reports area. Preserve identical filters between on-screen results and export. |
| Search | SIMPLIFY | Explain searchable fields and keep the query visible when a result is opened/closed. |
| Assignment dialog | SIMPLIFY | Employee, eligibility explanation, reason, confirm; distinguish unavailable/out-of-coverage staff from eligible candidates. |
| Correction screens | SIMPLIFY | Separate customer/location correction from technical and qualification data; explain that correction does not reassign. |
| Notifications | MERGE duplicate presentation | Keep one notification centre and show category, enquiry, recipient, delivery state and action link without repeating the same event. |
| Activity history | KEEP | Preserve append-only history and read access; visually distinguish customer contact from internal/system events. |
| Automatic provider-health diagnostics | FUTURE FEATURE | Add only when provider delivery logs and credentials are available; do not label connectors Live based on endpoint presence. |

## 5. Test results from this acceptance turn

All disposable database suites created temporary databases/backups. No production data was used.

| Suite / check | Result |
|---|---:|
| `test/inside-sales-policy-guards-verification.js` | **8/8 passed** |
| `test/inside-sales-finance-guard-verification.js` | **3/3 passed** (13/13 individual Finance rights denied) |
| `npm run test:inside-sales-location-corrections` | **50/50 passed** |
| `npm run test:inside-sales-batch4` | **23/23 passed** |
| `npm run test:lead-assignment-concurrency` | **22/22 passed** |
| `npm run test:inside-sales-exceptions` | **13 assertions passed**, then one harness failure: `spawn EPERM` before remaining HTTP assertions |
| `npm run test:inside-sales-desk` | **0 assertions; harness failed** at child HTTP server startup (`spawn EPERM`) |
| `npm run test:sales-engineer-coverage` | **7 assertions passed**, then child-server startup failed (`spawn EPERM`) |
| `npm run test:role-actions` | Harness failed before role assertions (`spawn EPERM`) |
| `npm run test:role-access` | Harness failed before role assertions (`spawn EPERM`) |
| `npm run test:salesman-discount-rule` | Harness failed before API assertions (`spawn EPERM`) |
| `npm run test:orders` | Harness failed before API assertions (`spawn EPERM`) |
| `npm run test:service-lifecycle` | Harness failed before API assertions (`spawn EPERM`) |
| `npm run test:amc-lifecycle` | **0/1 passed**; test server startup failed (`spawn EPERM`) |
| `node --check` on changed routes/services/tests | Passed; no syntax diagnostics |

Counts are reported as observed. A suite that stopped during harness startup is a blocked/failing verification, not a pass. The agent-browser skill’s CLI was not installed/available in PATH, so visual browser acceptance, console errors, network failures, responsiveness and screenshots were not tested.

## 6. Full workflow acceptance status

The required scenario has component coverage across tests, but not one full end-to-end pass:

1. Fake enquiry ingestion, deduplication and shared assignment: tested by Batch 5 concurrency/replay tests and Batch 2 recovery services.
2. Customer/location verification and duplicate review: API/service behavior tested in the 50/50 location suite; the full screen flow was not tested.
3. Assignment eligibility, workload ordering and history: tested in the 22/22 concurrency suite; notifications were checked for uniqueness. No actual external notification was sent.
4. SLA start, reminders, overdue, contact resolution and reassignment history: tested in the 50/50 location/SLA suite. Live channel delivery not verified.
5. Inside Sales reading contact history while prohibited from writing it: route policies are implemented and unit guard tests pass; complete authenticated HTTP role regression is blocked.
6. Service and AMC categorization/routing: report counts are tested (Batch 4); direct lifecycle routes are not verified this turn.
7. Failed capture recovery and duplicate prevention: services were exercised in the 13 passing assertions before the exception suite hit its HTTP harness boundary; the later retry/permission API steps remain blocked.
8. Reports and export: filters, permission, audit and no-mutation behavior passed in Batch 4 tests.

Because the entire sequence has not passed through the authenticated UI and every role-specific direct API is not covered, **do not mark the panel complete**.

## 7. Manual controlled-demo instructions

Use a disposable database and fake contacts only. Keep provider integrations disabled.

1. Open `/insidesales` as an Inside Sales test user. Check Dashboard counts, filters and each queue. Open one fake enquiry and confirm call history is readable.
2. Submit a fake manual enquiry with a unique test phone/email, verified city/state and product. Confirm one lead, the chosen eligible Sales Engineer, one assignment-history entry and one in-app notification.
3. Repeat with the same external reference through a test webhook fixture; verify it does not create another lead or assignment event.
4. In a disposable setup, make eligible engineers unavailable or change coverage; confirm the lead remains Unassigned and shows a reason. Restore eligibility after the check.
5. Confirm location details with a reason; inspect correction history and verify the Sales Engineer owner/status remain unchanged. Submit a duplicate and confirm human review rather than merge.
6. As the Sales Engineer, record a customer call and wait for the configured SLA sweep in a test configuration. Verify Inside Sales can read history but direct attempts to create call, contact activity, technical, quotation, finance, approval or service-closure changes are rejected.
7. Try a role with no export right and confirm 403. As an authorized Inside Sales user, export a filtered CSV and confirm the filter matches the report without changing assignments.
8. As Super Admin, inspect daily-summary delivery history and configuration. Keep outbound email/WhatsApp off unless test credentials and a provider sandbox are explicitly configured.

## 8. Remaining gaps and readiness

- Run full HTTP role-access, Inside Sales desk, discount, order, service and AMC suites in a process-enabled test runner.
- Complete an authenticated browser crawl on desktop and mobile; capture console/network logs and screenshots for the sections in §9.
- Perform one complete cross-workflow E2E journey on disposable data, including positive allowed actions and negative direct-API actions for each role.
- Run the legacy schema upgrade against a copy of a representative pre-Batch-5 database and confirm ownership/history are unchanged.
- Configure provider credentials in a sandbox and capture actual delivery evidence before classifying any connector Live.
- Confirm authorized recipients and real operating policies for SLA escalations and the daily digest before enabling outbound delivery.

**Production readiness: NO.**  
**Controlled local demo readiness: YES, restricted to synthetic data and disabled external providers.**  
**Commit/deployment status: local only; not committed or deployed.**

## 9. Screenshots needed for the role guide

Capture these after browser acceptance can run. Use fake names and redact phone/email, tokens and provider details:

1. `/insidesales` Dashboard: summary cards and applied filters.
2. All Enquiries: search result and opened enquiry detail.
3. Missing Details and Location Verification: original values, correction form and reason/history.
4. Possible Duplicates: matched field and keep/review outcome.
5. Failed Captures: source, safe failure reason, attempt history and retry result.
6. Unassigned / Assignment Exceptions: eligibility reason and reason-required assignment dialog.
7. Overdue First Contact: SLA state, reminders/escalation history and resolved breach.
8. Service Complaints and AMC Requests: category list, pending state and routed owner.
9. Reports: combined filters, CSV export and delivery/audit state.
10. Activity and notification history: customer interaction separated from internal/system events.

## Exact files changed in Batch 6

- `services/inside-sales-policy.js`
- `routes/leads.js`
- `services/finance-panel.js`
- `middleware/finance-right.js`
- `test/inside-sales-policy-guards-verification.js` (new)
- `test/inside-sales-finance-guard-verification.js` (new)
- `docs/INSIDE_SALES_BATCH6_FINAL_ACCEPTANCE_2026-12-10.md` (this report)

All unrelated existing worktree changes were preserved.
