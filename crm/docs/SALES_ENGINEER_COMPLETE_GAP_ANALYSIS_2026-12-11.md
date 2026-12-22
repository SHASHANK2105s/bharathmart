# Sales Engineer panel — complete gap analysis

**Audit date:** 11 December 2026  
**Scope:** Existing Sales Engineer panel only. This is an audit; no application code, test source, or CRM database was changed.  
**Status:** Substantial workflows exist and many isolated checks pass, but the panel is not ready for final acceptance. The New Enquiry save path failed a reproducible browser test. One visit test is stale against the current technical-requirement rule. External delivery and provider integrations remain unverified.

## Executive summary

The original employee workspace is `/salesengineer`. It has a real employee Home, My Day, Enquiries, Quotation, Proforma Invoice, Orders & payments, Customer PO, Visits, Expenses, and target-tracking experiences, backed by shared CRM records and APIs. The original Sales Engineer role is not the Super Admin panel.

The separate `/salesopportunity` address is a different demo panel. `config/panels.js` currently allows both `sales_opportunity` and `super_admin` tiers on that address; therefore a browser signed in as Super Admin is expected to see the Super Admin workspace there. To use the original employee panel, sign in as a `sales_engineer` at `/salesengineer`. This was not changed because the supplied assignment explicitly says audit only and preserve the demo panel.

Strong evidence exists for assigned-lead scope, call logging, requirements, quotation approvals and follow-ups, order handoff, payment reporting boundaries, expenses, visit OTP, and responsive layouts. The isolated run exercised 24 unique Sales Engineer suites: **22 passed; 2 did not pass**. A New Enquiry browser test failed twice: after the missing-state warning, the form did not produce the expected saved lead. The field-visit integration test also failed twice, but its fixture creates a visit without the technical requirement now required by policy, so it fails before the valid visit lifecycle. The separate visit OTP suite passed.

The desktop and 390 px browser crawls both reported **24 entries and 0 detected screen/network/layout problems**. The crawler's generic mode also opens Inside Sales admin-console routes; these are not Sales Engineer navigation items and their presence in the crawl is not proof that the employee can use those routes. Screenshots are in [`docs/evidence/sales-engineer-audit-2026-12-11`](evidence/sales-engineer-audit-2026-12-11/).

### Overall finding

**Not functionally complete for production acceptance.** The core daily workflow is extensive, but New Enquiry persistence has a reproducible defect, external integrations are not proven live, the configured discount authority needs a management decision, and the complete order-to-delivery process crosses other departments and was not verified end to end in this audit.

## Audit method and evidence boundaries

- Read the current panel configuration, navigation, frontend scripts, server routes, policy services, and existing dated Sales Engineer reports.
- Used the isolated preview on port 5055, with its disposable database copy. The owner's main server on port 5000 was not restarted or changed. Port 4000 was not used.
- Ran repository isolated suites. Tests that needed child processes ran with local-process permission; they used test-specific temporary databases. SMTP and WhatsApp live credentials were not supplied to these test runs.
- Crawled the Sales Engineer session at desktop and 390 px phone width and saved screenshots. No real call, message, payment, or customer contact was initiated.
- Source presence is not treated as successful delivery or acceptance. In particular, a configured webhook route does not prove that an outside provider sent a real event.

## Panel inventory

| Feature | Current implementation and evidence | Status |
|---|---|---|
| Panel entry and login | `/salesengineer`, `config/panels.js`, and `public/js/panel-entry.js`; account tiers are restricted by panel route. A passing 29-check panel API suite verified Sales Engineer tier and self-lead scope. | Implemented; verified by API test. |
| Home dashboard | `public/js/se-home-ui.js` arranges work counts, today's calls, enquiry/quotation/order widgets, tasks, visits, and monthly progress using the common data cache. Desktop and phone screenshots captured. | Implemented; crawl clean. Counts still depend on server data and were not reconciled against every record type in this audit. |
| My Day | `public/js/se-myday-ui.js` unifies calls, follow-ups, payment follow-ups, quotation responses scheduled today, responses, no-next-step work, and completed-today history. Machine filter is implemented. | Implemented; call/quote browser checks passed. |
| Enquiries | Shared `/api/leads` APIs, assigned enquiry rows, status/action detail, global search and queue filters. `/api/leads/:id` visibility is checked server-side. New enquiry modal is shared. | Partially working: assigned access passed, but new enquiry capture failed browser persistence twice. |
| New Enquiry | Modal uses `POST /api/leads`; UI and route both require an operating state except phone call. Sales Engineer self-created non-phone enquiries are assigned to that employee after coverage/availability checks. | **Broken in browser verification**; reproducible. See issue SE-01. |
| Customer history and calls | The quick-call card uses `POST /api/leads/:id/call-log`; calls, outcomes, next step, follow-up, technical questions, attachments, and customer response history reuse `lead_actions` and `tasks`. Clicking Call is a `tel:` handoff unless telephony is separately configured. | Implemented; isolated call and quick-quote browser suites passed. Actual call placement not verified. |
| Call outcomes | Two-step connected/not-connected selection with disposition-specific follow-up, lost reason, language handover, quote/visit requests, payment reporting, and accepted-quote-to-order action. Outcome labels are configurable in Super Admin settings; keys/rules remain server-defined. | Implemented and tested through call/requirement suites. Full path for every configured outcome was not separately replayed manually. |
| Technical requirements | `technical_data` and requirement UI collect product, pack, output, automation, power, budget, material/packing details and attachments; `services/machine-match.js` suggests products using price-list fit data. | Implemented; 29/29 requirement-machine suite passed. Correctness still depends on verified price-list specs. |
| Visit gate | Sales Engineer visit scheduling requires saved meaningful requirements in the approved call-flow design; server enforcement is used in the covered path. The visit integration fixture currently omits that prerequisite and fails before lifecycle assertions. | Policy exists; legacy test fixture is stale. OTP flow independently passed 13/13. |
| Follow-up tasks/reminders | Common task service and My Day queues; due/overdue, rescheduling, completion, call-back, quote response, and next-step state. No-answer handling is configurable; 14/14 isolated checks passed. | Implemented and verified in targeted suites. Pre-deadline SLA notification coverage is not part of this audit run. |
| Quotations | `public/js/generator-ui.js` uses the approved price list and multiple line items; backend recalculates prices. Approval/revision, customer response, send history and follow-up are in shared quote APIs. | Implemented; quotation workflow rerun alone passed 26/26; quick-quote browser passed 57/57. Real email/WhatsApp delivery not verified. |
| Discount authority | Authority is server-calculated and approval routes exist. Existing current test comments describe a zero-percent default and a per-user override used in the test; the earlier discussed “up to 3%” is not safely inferable as the current company policy from the UI preset alone. | Configurable mechanism exists; **management policy decision required**. See SE-02. |
| Proforma invoices | Generated from the quote/order flow; WhatsApp/email send attempt and follow-up use existing records. | Implemented; isolated PI send suite passed 10/10. Provider acceptance is not handset/customer delivery. |
| Orders and customer PO | Accepted quotation creates an order idempotently; Sales Engineer captures customer PO / terms; approval and release responsibilities remain gated to authorized roles. | Quote conversion and handoff verified by quotation and order-handoff tests; full actual manufacturing delivery not verified. |
| Payment reporting | Sales Engineer can report a customer payment and proof through collection workflow. Accounts/Super Admin verification is separate; `middleware/finance-right.js` blocks Inside Sales. | Role access and payment tests passed; bank receipt itself cannot be verified by the Sales Engineer. |
| Visits | `routes/field-visits.js` covers ownership, scheduling/edit/cancel, check-in/out, GPS and visit activity/task sync. OTP-backed Sales Engineer field visit requires WhatsApp configuration. | Implemented; OTP test passed 13/13. One integration suite is stale (technical-data fixture omitted). Live OTP delivery not verified. |
| Expenses and advances | Expense claims, receipts, trip advances and net settlement reuse existing expense/Finance records. | Expense-advance suite passed 24/24. Live reimbursement was not performed. |
| My targets | Existing tracker and target views provide activity and target progress/export controls. | Present. Export permissions and all report formulas not exhaustively tested here. |
| Notifications/profile | Header notifications, employee identity, presence and profile/self-service are rendered from shared application services. | Present and crawl clean; delivery channels and all preference combinations not verified. |
| Reports/exports | Sales Engineer My Targets tracker exists; management sales-sheet/report endpoints are role restricted. No general Sales Engineer company-wide sales report was found in the panel menu. | Partially implemented by design; management decides if employee-level reports are needed. |
| Mobile | Phone navigation and responsive CSS; viewport sweep 10/10, desktop/390 px crawls each 24 entries with no detected layout issue. | Verified for tested screens, not every device/browser combination. |

## End-to-end workflow findings

| Stage | What the CRM does now | Gap or limit |
|---|---|---|
| Enquiry received | Website, social/provider webhook, phone/manual, dealer and email ingestion paths exist. Existing assignment uses state/city/product/availability and workload logic; structured employee coverage is present. | Google/Meta/WhatsApp/IndiaMART/JustDial/Alibaba/IMAP production credentials and real callback delivery were not tested. Current Inside Sales work also has known integration gaps; do not infer a complete provider pipeline. |
| Enquiry assigned | Sales Engineer sees permitted records; own-scope API tests pass. Team/management assignment uses its own authorized routes and records. | Concurrent assignment coverage exists in a separate suite but is not part of the Sales Engineer audit set. |
| First contact | Sales Engineer records a disposition via server route; calls and task entries are separate from automatic assignment notifications. | Actual dialling is a phone link/simulation unless a live provider is configured. No real call was placed. |
| Requirements | Structured TIDS and machine-match flow exist, plus shared details/history. | The company must validate product/technical source data, pack range, output and price-list fit data. Do not promise machine feasibility solely from a suggestion. |
| Qualification | HOT/WARM/COLD, objections, response, expected close and next steps are separate records/fields within existing customer/enquiry flow. | Exact HOT qualification thresholds and State Head ownership trigger should be written as a company rule; the audit does not invent one. |
| Field visit | Visit can be requested/scheduled, OTP arrival/departure controls time, and result/follow-up is recorded. | Approved requirement must exist first; WhatsApp OTP template/provider must be configured for live use. No end-to-end visit was sent to a real customer. |
| Quotation | Product catalogue pricing, multi-line quotations, approval, revisions, sending attempt, response, and quote follow-up exist. | Confirm price-list completeness, commercial terms/letterhead, approved delivery channel, and GST/charges with Accounts/Management. |
| Negotiation | Discount/price request and approval history are present; quotes can be revised and reapproved. | “3% Sales Engineer authority” conflicts with current zero-default evidence. Get management to confirm current limit and who approves each band. |
| Order confirmation | Accepted quotation converts idempotently to order and carries the technical handoff. PO details and checks are represented. | Full State Head, Accounts, technical and production acceptance journey was not manually completed in this audit. |
| Payment | Sales Engineer reports payment; Accounts verifies it; finance holds/order release use separate workflow. | This is a report of claimed payment, not proof funds reached the bank. Need live Accounts verification process and provider configuration. |
| Production/delivery | Order stages and technical handoff fields exist in shared order workflow. Installation/service handover exists. | This audit did not validate the machine factory plan, production progress, dispatch, installation, warranty or AMC lifecycle with downstream roles. Sales Engineer cannot own these stages alone. |

## Required gap analysis matrix

“Backend enforced” means the route contains role/scope checks and/or a specific direct-API suite exercised that boundary; it does not mean every route in that business area was exhaustively fuzzed.

| ID | Module / feature | Expected business behaviour | Actual behaviour / frontend | Backend & access | Evidence | Gap / recommendation | Priority / roles | Decision / effort / dependency |
|---|---|---|---|---|---|---|---|---|
| SE-01 | New enquiry save | Employee can capture an enquiry with a valid state and see it saved in My Day. | Modal opens; missing-state message works; selecting Karnataka then saving did not persist in two runs of the browser workflow. | `POST /api/leads`; route validates state and then inserts/assigns. Cause after state not yet isolated to exact server response. | `sales-engineer-crm-workflows-browser.test.js` failed twice at persistence; source lines 21934–22020; route lines 996–1178. | Reproduce with browser network response, find exact validation/server error, fix only after approval, then test duplicate and assigned queue synchronization. | **High**; Sales Engineer, Inside Sales | No policy decision; 4–8 hours incl regression. Depends on error capture. |
| SE-02 | Discount limit | Employee pricing authority follows the approved 3%/escalation matrix. | The tested quote flow used a per-user override because test comments state default authority is 0%. | Approval endpoints require authorized tier/policy; exact company policy not established in this audit. | `sales-engineer-crm-workflows-browser.test.js` fixture comment; quote approval suites in repo; `routes/quotations.js`. | Document current policy in Super Admin settings and align employee guidance; do not silently restore 3%. | **High**; SE, State Head, Sales Manager, Super Admin | Owner decision; 2–4 hours once confirmed. |
| SE-03 | Field visit API fixture | Valid visits are schedulable after required technical notes; valid visit lifecycle remains covered. | Old integration test attempts visit without saved technical data and fails at “create plus idempotent retry.” | Current Sales Engineer visit policy blocks visits until requirements; OTP test covers verified entry/exit. | `sales-engineer-field-visit-integration.test.js` failed twice at line 64; `field-visit-otp-verification.js` 13/13. | Do not weaken the policy. When implementation work is approved, update the test fixture with valid requirements and test the complete lifecycle/OTP. | Medium; SE, technical, visit admin | No policy decision; 1–2 hours. Depends on requirement fixture. |
| SE-04 | Route confusion | Each role lands on its own panel. | `/salesopportunity` can show admin for a Super Admin session. `/salesengineer` is the original Sales Engineer panel. | `config/panels.js`: Sales Opportunity tiers include `super_admin`; `panel-entry.js` maps allowed tier to workspace. Role checks remain server-side. | Source review; screenshot of employee workspace shows TEST Sales Engineer. | Keep distinct links and explain account/route pairing. Consider removing Super Admin from demo employee route only with owner approval. | Medium; Super Admin, Sales Opportunity | Owner decision; 1–2 hours if desired. |
| SE-05 | Enquiry visibility | SE sees own assigned leads only; another engineer's private record is refused. | Assigned enquiry lists and details use shared CRM pages. | `services/lead visibility` checks in `routes/leads.js`; role-access verifies own/cross-state boundaries. | `sales-engineer-panel-verification.js` 29/29; `role-access-verification.js` 142/142. | Continue regression on every new route that accepts a lead ID. | Critical control; SE, managers | No decision; include in every future API change. |
| SE-06 | Quick call / call history | Record real customer interaction, outcome, time and next action; do not treat click-to-dial as a completed call. | Two-step result flow and call actions exist. | `POST /api/leads/:id/call-log`, `services/calling-policy.js`; self-scope and role gates tested. | `sales-engineer-calling-followup` passed; quick quote browser 57/57. | Keep clear manual-vs-connected call status until provider integration verified. | High; SE, managers | No decision; 1–3h wording/provider-gap work. |
| SE-07 | Phone/dialer integration | A call is actually placed and returned to CRM with accurate status/duration. | `tel:` action plus simulated/telephony foundation. | Provider callback route exists; calling permissions use a shared role list. | Isolated calls cover simulation/roles; no live provider verification. | Need provider account, callback URL/security, signed event test and call-record mapping. | High; SE, IT Admin | External credentials; 8–20h after provider selected. |
| SE-08 | Call outcomes | Each disposition saves correct stage, reason, callback and owner/notification. | Simplified two-step set and follow-up prompts are present. | Server disposition table and no-answer rule; tests pass. | no-answer suite 14/14; call follow-up suite exits 0; quick browser 57/57. | Audit each rarely used outcome against business language; no rule changed here. | High; SE, State Head | Business list confirmation; 2–4h. |
| SE-09 | Language barrier | Ask language, find eligible colleague same branch/state, transfer follow-ups and history. | Existing handover service and pending queue. | `services/language-reassignment.js`, route `/api/leads/:id/language-handover`; previous isolated language tests exist but not rerun in this focused batch. | Source + Inside Sales baseline audit; not directly re-exercised here. | Run current language-handover API test after the recent access changes. | High; SE, Inside Sales, State Head | No decision; 2–4h verification. |
| SE-10 | Customer requirements | Record enough detail once, carry it to quote and technical review. | Structured forms and match list exist. | `/api/leads/:id/technical-data`; route scope/write restrictions. | requirement-machine 29/29; order handoff suite passed. | Management/technical to approve required fields and verified price-list specs. | High; SE, Technical, Design | Decision on required fields; 4–8h data review. |
| SE-11 | Lead temperature / HOT handover | HOT/WARM/COLD remains separate from call result; HOT reaches accountable State Head with history. | Call qualification and State Head management routes exist; exact HOT policy is not documented as company-wide thresholds. | Existing State Head assignment/reassignment and activity logs. | Not fully traversed as a single path in this audit. | Decide HOT criteria, value/complexity trigger, acceptance window, and fallback owner. | High; SE, State Head | Management decision; 4–8h after decision. |
| SE-12 | Follow-up schedule | Open enquiries always have a next step; only scheduled work shows on today's list. | My Day provides due, later, no-step, response, quote follow-up and completed views. | Common task APIs and SLA/contact services. | call tests, My Day-related prior evidence; current browser crawls clean. | Verify current SLA reminder job and manager escalation separately. | High; SE, Inside Sales, State Head | No decision; 3–6h verification. |
| SE-13 | Field visit qualification gate | Visit request requires meaningful requirements and valid ownership. | Visit is visible in call flow and Visits page. | `routes/field-visits.js` and `/api/leads/:id/factory-visit`; ownership, requirements and OTP enforced on applicable route. | OTP 13/13; old integration test fixture failure. | Bring suite fixture in line with rule and verify follow-up/activity transaction. | High; SE, IT | No policy change; 1–2h test maintenance. |
| SE-14 | Visit OTP/time | Customer and engineer codes verify arrival and departure; time uses verified server time. | Visit UI supports code entry/status; Super Admin time report exists. | `services/field-visit-otp.js`; routes deny when codes fail or delivery unavailable. | 13/13 test with local provider stub; no live messages. | Configure approved WhatsApp template + provider; verify delivery receipts are not currently proof of handset receipt. | High; SE, customer, IT Admin | Provider config; 4–8h plus external setup. |
| SE-15 | Quotation accuracy | Quote uses approved catalog, line items, GST, charges and current revision. | Price-list builder supports machine lines; approved status and PDF/send views exist. | Routes reprice and enforce margin/approval rules. | Quick quote 57/57; quotation workflow 26/26 on isolated rerun. | Price list completeness, freight/install terms and GST treatment require Accounts/Management sign-off. | Critical commercial accuracy; SE, Accounts | Management/data decision; 8–24h data validation. |
| SE-16 | Quote send / delivery | Customer receives correct PDF and a tracked follow-up. | Email/WhatsApp attempts and sent status are supported. | Provider acceptance/send result recorded. | Proforma send 10/10; external network not used. | Validate production SMTP/WhatsApp account, approved template, callback status and actual receipt. | High; SE, IT Admin | External credentials; 8–16h. |
| SE-17 | Negotiation / discount | Only authorized reduction; approval and changed terms are audited/reapproved. | Approval/revision/history screens exist. | Quote approval routes enforce approver tier, rules and history. | Quote workflow includes unauthorized approval 403; exact matrix not exhaustively tested here. | Confirm zero-vs-3% default and escalation path; require reapproval on every material change. | Critical price integrity; SE, State Head, Sales Manager, Super Admin | Owner decision; 2–6h after decision. |
| SE-18 | Customer PO / order | Accepted quote and customer PO create a single confirmed order with required documents. | Customer PO entry, quote acceptance and order path exist. | Quote win is idempotent; order approval/release tier checks. | quotation 26/26; order handoff suite; role access 142/142. | Run the full State Head + Accounts + Sales Engineer journey with role-specific data. | High; SE, State Head, Accounts | No policy decision; 4–8h. |
| SE-19 | Payment report vs verification | SE records a claimed payment; Accounts independently verifies bank evidence. | Payment modal shows amount/reference/proof and Accounts pending check. | Collection and Finance permissions are distinct; Accounts/Super Admin verification route. | payment workflow exited 0; role access 142/142; field expense advances 24/24. | Validate bank reconciliation and rejected/corrected report flows; no real payment was entered. | Critical financial control; SE, Accounts | No decision; 4–8h. |
| SE-20 | Order release / production | Production starts only when confirmed commercial/financial gates pass. | Orders and production queue expose staged status. | Order release/finance clearance endpoints have role checks. | Order handoff test passed; no full production-to-install simulation in this audit. | Cross-role end-to-end acceptance required before claiming delivery completion. | Critical; SE, Accounts, Production | Dependency on downstream panel tests; 8–16h. |
| SE-21 | Expenses/advance | Claims tie to visit/trip advance; Finance settles net due and employee returns excess. | Expense form supports trip, attachment and claims. | Backend role/scope and Finance verification. | expense advances 24/24. | Test live policy/rate configuration and downstream Accounts UI in controlled acceptance. | High; SE, State Head, Accounts | No decision; 2–4h. |
| SE-22 | Targets/reports/exports | Employee sees own meaningful targets and authorized reports only. | My Targets includes MTD, filters and exports. | Exports have module permission checks; role access suite covers several report boundaries. | viewport sweep 10/10; role access 142/142. | Reconcile each metric with finance/order source and test export direct routes. | Medium; SE, managers | Target definitions from management; 4–8h. |
| SE-23 | Navigation policy | Only approved simple employee menu items are visible; redundant modules are hidden. | Crawl screenshots show Customer POs and AMC & spares in the Sales Engineer navigation in addition to the 9-item list recorded in KT. | UI menu is not a backend permission; routes retain independent checks. | desktop/phone screenshots; `public/index.html` Sales Engineer navigation. | Confirm whether the 16 Nov nine-item decision was superseded; do not delete items without approval. | Medium; SE | Owner decision; 1–2h. |
| SE-24 | Provider-source attribution | Source and campaign/UTM details survive capture, assignment and reporting. | Source field and UTM/campaign mapping exist. | Webhooks and report routes exist. | Current isolated provider tests were not run in this Sales Engineer-focused batch; earlier QA used synthetic payloads. | Verify each provider's own sandbox/signature/duplicate event; no integration is “live” without credentials and a real controlled callback. | High; Inside Sales, SE, Marketing, IT | Provider/credential dependency; 12–30h combined. |

## UI/UX and simplification notes

- Keep Home as the quick daily queue and My Day as the complete work list. The two screens reuse the same task data; avoid adding another competing follow-up list.
- Keep the two-step call result. Make the distinction between “tap to call” and “call recorded” explicit while no connected telephony provider exists.
- The quotation and technical requirement forms are detailed because machine suitability depends on the answers. Keep a short basic section first and group the technical fields; never remove machine-specific fields without technical approval.
- Payment is appropriately split between Sales Engineer reporting and Accounts verification. Do not merge these into a single “received” action.
- Validate that New Enquiry displays a clear response for the reproducible persistence failure. The form currently has a save-error box, but the failing browser scenario does not reveal the API error; collect the network response before altering validation.
- Confirm the nav decision around Customer POs and AMC/spares against the owner's earlier 9-item direction.
- Desktop and phone screens have no detected horizontal overflow in this crawl. This is layout evidence, not proof every button saves correctly.

## Automation inventory

| Activity | Classification | Employee still does |
|---|---|---|
| Lead assignment and coverage filtering | Automatic when an eligible engineer exists; exceptions are queued. | Check assigned queue and correct missing detail through permitted workflow. |
| First call | Manual; optional phone dialer/provider is not proven live. | Call the customer, record the real outcome and next step. |
| Follow-up reminder | Partially automatic via task/My Day; notification delivery depends on enabled channel. | Contact the customer and log the result. |
| Requirements | Manual and necessary; machine suggestion is automated from recorded data. | Ask the customer, record answers, and send unknown specs to technical team. |
| Quote arithmetic and price list | Automated calculation; approval is workflow-controlled. | Select products/quantity/terms, review assumptions, request approval where needed. |
| Email/WhatsApp quote delivery | Partially automatic; requires configured credentials/provider. | Confirm the actual customer received the quote and call back. |
| Visit routing and OTP | Partly automatic; real OTP delivery requires a configured provider/template. | Arrange visit, collect/enter codes, record outcome and follow-up. |
| Payment reporting | Employee submits a claim; verification remains Accounts' job. | Enter actual amount/reference and attach evidence. |
| Production/dispatch/install | Department workflow automation exists in pieces; full handoff not proven here. | Sales Engineer supports customer communication and supplies missing information, then hands operational ownership to Production/Dispatch/Service. |

## Role and permission findings

| Role | Current intended responsibility | Audit finding |
|---|---|---|
| Inside Sales | Capture, check, verify and assign incoming enquiries; does not place customer calls under current policy. | `services/calling-policy.js`, `services/inside-sales-policy.js` and direct route guards separate capture from SE contact evidence. Batch 6 regression and new role-access suite support the boundary. |
| Sales Engineer | Assigned leads, calls, requirements, follow-ups, quotation preparation/requests, visits, customer PO, payment report, own expenses. | Self-lead restriction and call, order, payment, requirement, visits and expense tests passed except the issues recorded above. |
| State Head / Branch Head / Sales Manager | Team oversight, authorized reassignment/approval/decision by tier and scope. | Cross-state access controls covered by role access (142/142). Discount policy remains unresolved. |
| Accounts | Verify actual receipts and own financial actions. | Sales Engineer's payment report is separate from Accounts verification. Dedicated direct Finance regression is needed whenever finance routes change. |
| Technical/Design | Confirm feasibility and complete technical review. | Sales Engineer machine match is a suggestion; it does not replace technical approval. |
| Production / Dispatch / Service | Own order execution, dispatch, installation and after-sales. | Downstream route access is separate; not fully traversed in this Sales Engineer-only audit. |
| Super Admin | Provision users, configure policies, view/approve assigned decisions, audit administration. | `/salesopportunity` permits Super Admin in its panel tier list; this explains why an Admin sees the control centre at that URL. |
| IT Administrator | Authentication and technical integration support. | Keep technical diagnostics separate from price/discount/payment approval and broad customer-data access. Detailed IT permission audit is outside this deliverable. |

Backend routes remain authoritative; a hidden button does not establish access control. The role access suite exercised 142 assertions, including cross-state/self scope and direct API cases, but not every endpoint in the CRM.

## Super Admin and IT configuration inventory

| Control area | Current status |
|---|---|
| Employee provisioning, active/inactive status, panel tier | Present in shared Users & Roles; exact process controls depend on current role-management configuration. |
| State/city/product/language coverage | Structured coverage implementation and coverage API exist; `sales-engineer-coverage-verification.js` passed 20/20 in this audit. |
| Availability/check-in | Attendance, presence and availability are used in assignment; role access and attendance/availability suites exist. This task did not rerun all attendance suites. |
| Assignment rules | Existing configuration and service; no-nearest fallback policy is in the current Inside Sales audit. Not exhaustively re-tested here. |
| Call outcomes/lost reasons | Super Admin can configure displayed labels/activation for fixed server keys; full permission and audit trail requires the settings suites. |
| First-contact deadlines and reminders | Deadline/overdue controls exist; reminder intervals and complete notification history remain a known Inside Sales gap in the 10 Dec audit. |
| Quotation/price list/discount | Price list, terms, approval controls exist. Confirm the current 0% default vs older 3% expectation before rollout. |
| Order/payment permissions | Role/right architecture exists; Sales Engineer payment report does not equal receipt verification. |
| Notification delivery | In-app and provider integrations exist in layers; outside-provider credentials/delivery receipts are not verified. |
| Audit/report/export | Shared audit and export permission infrastructure exists; direct APIs must remain permission-gated. |
| IT diagnostics | IT Admin panel exists, but this audit did not verify every job/log/backup/recovery control. IT does not gain commercial/financial authority. |

## Test results (11 December 2026)

All results below used isolated disposable test roots/databases. No live database or real customer delivery was used.

| Suite/check | Result |
|---|---:|
| Sales Engineer focused set (`sales-engineer` filter) | 12/14 suites passed; see 2 failures below. |
| `sales-engineer-panel-verification.js` | 29/29 passed. |
| `role-access-verification.js` | 142/142 passed (temp-folder cleanup printed EPERM after all assertions; process exited 0). |
| `sales-engineer-mnc-verification.js` | 31/31 passed. |
| `sales-engineer-coverage-verification.js` | 20/20 passed. |
| `sales-engineer-assigned-amc-dealer-verification.js` | 13 passed. |
| `sales-engineer-calling-followup-verification.js` | Exit 0; all Phase 3 checks passed (suite does not print a numeric total). |
| `sales-engineer-order-handoff-verification.js` | Exit 0; all Phase 4 checks passed (suite does not print a numeric total). |
| `sales-engineer-email-meeting-actions-verification.js` | 34 passed. |
| `sales-engineer-technical-video-verification.js` | 11 passed. |
| `sales-engineer-browser-and-data-audit.js` | 64/64 passed. |
| `sales-engineer-assigned-amc-dealer-browser.test.js` | 8 passed. |
| `sales-engineer-email-meeting-actions-browser.test.js` | 15 passed. |
| `sales-engineer-viewport-sweep-browser.test.js` | 10/10 passed. |
| `se-data-isolation-verification.js` | 7/7 passed. |
| `se-quick-quote-browser.test.js` | 57/57 passed. |
| `requirement-machine-verification.js` | 29/29 passed. |
| `no-answer-rule-verification.js` | 14/14 passed. |
| `field-visit-otp-verification.js` | 13/13 passed using local WhatsApp stub; no real messages. |
| `expense-advances-verification.js` | 24/24 passed. |
| `proforma-send-verification.js` | 10/10 passed. |
| `quotation-workflow-verification.js` | Initial parallel-run item had a transient SQLite lock; rerun alone passed 26/26. |
| `payment-workflow-verification.js` | Exit 0 in isolated runner; no numeric total printed by runner. |
| `sales-engineer-field-visit-integration.test.js` | Failed twice at concurrent visit scheduling because test fixture does not save the newly required technical requirements first. No policy bypass was attempted. |
| `sales-engineer-crm-workflows-browser.test.js` | Failed twice at “Timed out waiting for new enquiry API request persisted” after the state error was cleared and Karnataka selected. This remains a reproducible workflow defect pending API-response diagnosis. |
| Desktop screen crawl | 24 entries, 0 detected issues at 1440 px; includes generic admin-console route probes beyond employee menu. |
| Phone screen crawl | 24 entries, 0 detected issues at 390 px; same crawl caveat. |

The initial process sandbox blocked child-process launch. The isolated suites and crawls were rerun with permission for their local child processes. One suite initially reported SQLite locked; rerun alone passed. No test source was changed.

## Remaining gaps before acceptance

1. Diagnose and fix the New Enquiry persistence failure after state selection, then rerun the browser journey and verify lead-to-My-Day counts.
2. Update the stale visit integration fixture to provide meaningful saved technical data, then test both the required precondition and the valid visit lifecycle. Do not weaken the server gate.
3. Confirm current discount authority (0% default evidence vs prior 3% expectation) and document the approval hierarchy.
4. Configure and sandbox-test real telephony, SMTP, WhatsApp/OTP, website/provider callbacks and mailbox integrations. Do not claim these are live before verification.
5. Run a role-by-role end-to-end quote → accepted quote → PO → order → Accounts verification → production → dispatch → installation → service/AMC acceptance.
6. Confirm the currently visible Customer POs and AMC/spares menu items against the prior approved simplified menu.
7. Run current SLA reminder/escalation, Google/Meta/website/webhook, quote approval matrix, order release and export endpoint regression tests as a separate release suite.
8. Review machine price-list specification completeness with Technical, Accounts and Management before relying on machine matching or quote prices.

## Evidence and source map

- Panel routes: [`config/panels.js`](../config/panels.js), [`public/js/panel-entry.js`](../public/js/panel-entry.js)
- Sales Engineer workspace: [`public/index.html`](../public/index.html), [`public/js/app.js`](../public/js/app.js), [`public/js/se-home-ui.js`](../public/js/se-home-ui.js), [`public/js/se-myday-ui.js`](../public/js/se-myday-ui.js), [`public/js/se-quick-ui.js`](../public/js/se-quick-ui.js), [`public/js/generator-ui.js`](../public/js/generator-ui.js)
- Lead/call/requirement access: [`routes/leads.js`](../routes/leads.js), [`routes/requirements.js`](../routes/requirements.js), [`services/calling-policy.js`](../services/calling-policy.js)
- Visits/expenses/payment/orders: [`routes/field-visits.js`](../routes/field-visits.js), [`services/field-visit-otp.js`](../services/field-visit-otp.js), [`routes/expenses.js`](../routes/expenses.js), [`routes/collections.js`](../routes/collections.js), [`routes/orders.js`](../routes/orders.js)
- Focused acceptance reports already present: [`SALES_ENGINEER_QA_2026-12-08.md`](SALES_ENGINEER_QA_2026-12-08.md), [`SALES_ENGINEER_CALL_FLOW_PART1_2026-12-09.md`](SALES_ENGINEER_CALL_FLOW_PART1_2026-12-09.md), [`SALES_ENGINEER_VISIT_OTP_2026-12-09.md`](SALES_ENGINEER_VISIT_OTP_2026-12-09.md)

No application, test or database changes were made during this audit. The three requested reports and screenshot evidence are local and uncommitted.
