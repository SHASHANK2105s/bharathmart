# AMC Coordinator (panel 2.11) — final completion report

Date: 12 Dec 2026 · Brief: "Complete Inside Sales, Support / Service Coordinator and AMC Coordinator implementation" · Status: **built and tested locally. Not committed, pushed or deployed.**

Related documents:

- Journeys and regression: `docs/THREE_PANEL_END_TO_END_ACCEPTANCE_2026-12-12.md`
- Super Admin settings: `docs/THREE_PANEL_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`
- IT monitoring: `docs/it-admin/AMC_COORDINATOR_MONITORING_REQUIREMENTS_2026-12-12.md`

## 1. What the AMC Coordinator sees now

After sign-in the AMC Coordinator lands on their own **Dashboard**. The navy sidebar has the brief's 15 sections:

Dashboard · AMC Enquiries · Register AMC Request · Request Validation · Active Contracts · Expiring & Expired · Renewals & Follow-ups · AMC Quotations & Approvals · Preventive Maintenance Schedule · Maintenance Visit Tracking · Exception Queues & Escalations · Customer & Machine History · Reports & Analytics · Notifications · Attendance

The coordinator owns the AMC conversation with the customer: requests, renewals, follow-ups, and visit confirmations.

The coordinator does **not**:

- set prices or approve proposals
- activate contracts or change coverage
- assign engineers (the Service Manager assigns)
- record payments (Accounts)

The server refuses these actions as well as the screen hiding them. **A contract is never renewed automatically.** The dashboard says so, and the hourly sweep is tested not to create one.

## 2. Existing functionality reused

- **AMC Coordinator desk** (`public/js/acd-ui.js`, `services/amc-coordinator-panel.js`, `routes/amc-coordinator.js`) for contract detail, the renewal pipeline and proposals, the PM calendar, PM confirmations and hand-over to the Service Manager. These open inside the panel.
- **AMC core** (`routes/amc.js`): contracts, the visit schedule generated from contract terms (no duplicates), AMC requests (`/amc/requests`, one open request per machine), and renewal (`/amc/:id/renew`) on the approved terms, which keeps the old contract.
- **Renewal proposals**: prepared by the Service Manager and approved by the Super Admin (the preparer and the coordinator cannot approve).
- **Service Manager** assignment, **engineer** visit start / work / complete, the **intake workflow** (AMC classification), **notifications** and **attendance**.

## 3. New functionality

The new code is in `services/amc-coordinator-ext.js`, `routes/amc-coordinator.js` (`/v2/*`) and `public/js/three-panel-ui.js` (panel `acp`).

| Section | What was added |
|---|---|
| Dashboard | **12 cards** in the brief's order: New AMC Requests, Active Contracts, Upcoming Expiries, Expired, Renewals Due, Renewal Follow-ups Pending, Quotations Pending, Approvals Pending, Maintenance Visits Due, Overdue Maintenance, Completed Maintenance, Renewed Contracts. Each card opens its list. **Charts**: status, coverage, state, expiry by month, maintenance by month, renewal funnel. **Filters**: date, state, city, branch, customer, machine, coverage, status. |
| AMC Enquiries | Tabs: pending requests, validated, all, and a new **From intake** tab. That tab lists enquiries that Inside Sales or the intake rules classified as AMC; before this work those reached the coordinator only as a bell notice. Its actions: **Find machine** (opens registration with the search filled in), **Done** (note, optional link to the AMC request; audited) and **Not AMC** (reason; returned to Inside Sales' *Request type to confirm* queue; audited). |
| Register AMC Request | Machine search (installed machines in the coordinator's state, showing any active AMC or open request), then the request form through the existing API. There is no price field, and a second open request for the same machine is refused. |
| Request Validation | Validate a request (audited, idempotent). A request on a machine that already has an active contract is flagged. **Correct the request type to Service**: the Support Coordinator is notified. |
| Active Contracts / Expiring & Expired / Renewals | Existing desk lists inside the panel. The reminder periods are a Super Admin setting (default 90 / 60 / 30 / 15 / 7 days). |
| AMC Quotations & Approvals | Tabs: proposal requested, being prepared, waiting approval, approved (send to customer), customer response, forwarded. Each is flagged overdue after the Super Admin limit. Read-only for prices. |
| Preventive Maintenance Schedule | Existing calendar. |
| Maintenance Visit Tracking | Tabs: Due, To confirm, Scheduled, Overdue, Report pending, Done, showing engineer, date, report and confirmation. Completion comes only from the engineer's record. |
| Exception Queues & Escalations | 9 kinds: request not handled (incl. intake), expired with no follow-up, renewal window with no contact, proposal / approval waiting, customer rejected, visit overdue, visit soon and not confirmed, report pending, active contract with no visits planned. |
| Customer & Machine History | Contracts, visits, renewals, requests and service tickets, by customer or serial. Another state is hidden. |
| Reports & Analytics | The existing reports (active, expiring, expired, renewal follow-ups, conversion, PM schedule / completed / overdue, customer-wise…) plus 5 new ones: AMC requests, quotations and approvals, exceptions, coverage mix, maintenance by engineer. CSV export needs the Export right and is logged. |
| Super Admin (Control Centre 2.11) | Overview, Reminders & Overdue Limits (expiry reminder days, maintenance visit notice days, overdue limits), Access, Activity. Every save asks for a reason and is audited. |

## 4. Backend, APIs and database

New endpoints (AMC Coordinator, Super Admin; state-scoped):

- `GET /api/amc-coordinator/v2/dashboard`
- `GET …/v2/list`
- `GET …/v2/requests` (tabs incl. `intake`)
- `POST …/v2/requests/:id/validate`
- `POST …/v2/requests/:id/correct-type`
- `POST …/v2/intake/:id/handled`
- `POST …/v2/intake/:id/not-amc`
- `GET …/v2/quotations`
- `GET …/v2/visits`
- `GET …/v2/exceptions`
- `GET …/v2/history`
- `GET …/v2/machines`
- `GET …/v2/report` + `…/v2/report.csv`
- `GET` / `PUT …/v2/settings`

**Database (additive only):**

- one settings row, `amc_panel_rules`
- the shared `request_type_corrections` table (see the Support report)
- the intake actions reuse the existing `leads.routing_status`, `routing_note` and `routed_ref` columns

Existing contracts, IDs, visits and renewals are untouched.

**Defect / gap fixed:** AMC-classified intake enquiries were invisible on the AMC desk (bell notice only). They now appear in the *From intake* tab, the New AMC Requests card and the *request not handled* exception.

## 5. Permissions

- Support Coordinator, Inside Sales and Sales Engineer are refused the panel (403).
- The coordinator is refused engineer assignment, proposal approval and settings (403).
- Other-state records return 404.
- Export needs the Export right.

## 6. Tests

| Test | Result |
|---|---|
| `test/three-panel-backend-verification.js`, AC-01 … AC-19 | 19 / 19 |
| `test/three-panel-browser.test.js`, AMC part (15 sections, card → list → contract → Back, register without a price, 5 widths, no console errors) | all passed |
| `test/three-panel-journeys.test.js`, Journey C (renewal, C1–C7), Journey D (PM, D1–D5), E3–E5 (intake), F3, F5 | all passed |
| Existing: `amc-coordinator-verification` 42/42, `amc-coordinator-review-verification` 7/7, `amc-lifecycle-verification` 78/78, `amc-spares-verification` 11/11, `amc-spares-requests-verification` 12/12 | passed |

**Not executed:** real customer reminders by SMS, WhatsApp or e-mail (logged only).

## 7. Compliance table

| Original requirement | Implementation | Test result | Evidence | Remaining dependency |
|---|---|---|---|---|
| §28 Sidebar, 15 sections | AC_MENU | **Implemented and tested** | browser AC sidebar | — |
| §29 12 cards → lists | v2 dashboard | **Implemented and tested** | AC-02, AC-03; browser | — |
| §29 Charts | status, coverage, state, expiry calendar (by month), PM by month, renewal funnel | **Implemented and tested** | AC-05 | Recent activity is shown in contract history, not as a dashboard chart: **Partially implemented** |
| §29 Filters (date, state, city, branch, customer, machine, contract type, owner, status) | date, state, city, branch, customer, machine, coverage, status | **Partially implemented**: no *contract type* or *owner* filter (contracts have no type field; one coordinator per state) | AC-06, AC-18 | Owner decision on contract types |
| §29 Configurable expiry windows | SA reminder days | **Implemented and tested** | AC-17; browser SA save | — |
| §30 Registration (customer, machine, serial, location, warranty, existing AMC, new vs renewal, requirements, source) | Machine search + existing request form | **Implemented and tested** | AC-08, AC-09 | Document upload on the request: **Missing** (contract documents are not part of the AMC request API) |
| §30 Validation (missing data, duplicate request, existing active contract) | Validate + duplicate refused + active-contract flag | **Implemented and tested** | AC-06, AC-07, AC-09 | — |
| §30 Intake AMC enquiries reach the coordinator | From intake tab, Done / Not AMC | **Implemented and tested** | journeys E3–E5 | — |
| §31 Ownership by role / scope; PM engineer via service workflow | State scope; Service Manager assigns | **Implemented and tested** | AC-18, D3 | — |
| §32 Active contracts (no activation, price or coverage changes) | Existing detail, read-only terms | **Implemented and tested** | browser contract detail; F3 | Version history: the renewal creates a new contract linked to the old one (no in-place versioning) |
| §33 Expiry / renewal: detection, reminders, follow-ups, no auto-renew, old contract kept | Existing pipeline + sweep + SA days | **Implemented and tested** | AC-04, AC-19, C1, C7 | — |
| §34 Quotations / approvals via the existing workflow; no fake payments | Proposal tabs; SA approves | **Implemented and tested** | AC-11, C2–C5 | Payment collection stays with Accounts (not part of this panel) |
| §35 PM schedule from contract terms, no duplicates | Existing generator | **Implemented and tested** | C6 (4 visits) | — |
| §36 Visit tracking; completion updates the schedule | Tracking tabs; engineer completion | **Implemented and tested** | AC-12, D1–D5 | — |
| §37 Exceptions with next action | 9 kinds | **Implemented and tested** | AC-13 | "Unverified coverage" and "failed captures" are not separate AMC kinds: **Partially implemented** |
| §38 Reports | Existing + 5 new; contract value only for Export / finance rights | **Implemented and tested** | AC-15, AC-16 | — |
| §42 SA configuration with reason and audit | Control Centre 2.11 | **Implemented and tested** | AC-17; browser SA | Contract types, activation requirements and approvals routing are **Missing** as settings (fixed by the existing workflow) |
| §40 / §41 Notifications, Attendance | Shared screens | **Implemented and tested** (open) | browser | — |
| Real customer reminders | Logged only | **Blocked by external dependency** | — | SMS / WhatsApp / e-mail credentials |

## 8. Evidence

- Screenshots: `docs/evidence/three-panel-2026-12-12/` (files starting `ac-`, `width-ac-`, `sa-acp-`)
- Logs: see the acceptance document
