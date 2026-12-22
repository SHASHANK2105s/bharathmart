# Support / Service Coordinator (panel 2.10) — final completion report

Date: 12 Dec 2026 · Brief: "Complete Inside Sales, Support / Service Coordinator and AMC Coordinator implementation" · Status: **built and tested locally. Not committed, pushed or deployed.**

Related documents:

- Cross-panel journeys and regression: `docs/THREE_PANEL_END_TO_END_ACCEPTANCE_2026-12-12.md`
- Super Admin settings: `docs/THREE_PANEL_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`
- IT monitoring: `docs/it-admin/SUPPORT_COORDINATOR_MONITORING_REQUIREMENTS_2026-12-12.md`

## 1. What the Support Coordinator sees now

After sign-in the Support Coordinator lands on their own **Dashboard**. The navy sidebar has the brief's 15 sections:

Dashboard · Service Tickets · Register Service Request · Request Validation · Assignment Monitoring · Visit Coordination · Warranty & AMC Coverage · Spare Parts Tracking · Service Reports · Customer Follow-ups & Feedback · Exception Queues & Escalations · Service History · Reports & Analytics · Notifications · Attendance

The panel uses the same layout as Inside Sales: navy sidebar, white cards, filter bar and tables. It uses service wording and real service records only.

The coordinator **monitors and follows up**. The Service Manager assigns engineers, the engineer records the work, and the Service Manager reviews reports. The coordinator cannot assign engineers, edit a diagnosis, change stock, raise purchases, set prices or change contract terms. The server refuses these actions as well as the screen hiding them.

## 2. Existing functionality reused

- **Service Coordinator desk** (`public/js/scd-ui.js`, `services/service-coordinator-panel.js`, `routes/service-coordinator.js`) is used for these sections, shown inside the panel:
  - the complaint intake form (existing / new customer, machine search, serial, category, priority, source, attachments, duplicate check with "different fault" confirmation, existing ticket numbering)
  - the ticket detail (timeline, follow-ups, escalations, closure confirmation)
  - the ticket list
- **Service operations core** (`services/service-ops-core.js`) supplies the ticket rows, filters, SLA rules, overdue rules and recordSweep.
- **Service Manager workflow**: assignment (`/service-manager/assign`) and report review.
- **Service Engineer workflow**: visit booking, start, work record, resolve.
- **Spare parts workflow**: `/spares/requests`.
- **AMC records**: used read-only for coverage.
- **Notifications** and **attendance**.

## 3. New functionality

Most of the new code is in `services/service-coordinator-ext.js` (v2 layer over the existing desk), with routes in `routes/service-coordinator.js` under `/v2/*` and the UI in `public/js/three-panel-ui.js` (panel `scp`).

| Section | What was added |
|---|---|
| Dashboard | **12 cards**, in the brief's order: Total Tickets, New Complaints, Awaiting Assignment, Assigned, In Progress, Overdue Response, Visits Today, Awaiting Spare Parts, Pending Service Reports, Awaiting Customer Feedback, Escalated, Resolved / Closed. Each card opens the ticket list that produced its number. **Charts**: status, category, priority, state, branch, coverage, trend, engineer summary, upcoming visits and pending actions. **Filters**: date, state, city, branch, engineer, machine, priority, coverage and status. |
| Request Validation | Tickets not yet validated, showing what is missing (machine / serial, category, contact). **Verify** (audited) removes a ticket from the queue. |
| Assignment Monitoring | Tickets waiting for an engineer, with time waiting and **read-only** engineer suggestions (same state, same city first, current open load). There is no Assign button; the API refuses the coordinator. |
| Visit Coordination | Tabs: Today, Upcoming, To confirm, Reschedule requested, Overdue, Done. Record the customer's confirmation, or ask for a reschedule with a reason. The Service Manager approves the change, and completion still needs the engineer's work record. |
| Warranty & AMC Coverage | Each ticket shows Under AMC / Under warranty / Chargeable / Needs verification, with the contract number and dates (read-only). A **request-type correction** (for example, "this is really an AMC renewal") notifies the AMC Coordinator and keeps the ticket. A second request for the same ticket is refused. |
| Spare Parts Tracking | Read-only list of the spare requests on the coordinator's tickets: part, quantity, status, age and an overdue flag (limit set by the Super Admin). No stock, purchase or price actions. |
| Service Reports | Tabs: not written / awaiting review / returned / approved. The coordinator can view a report and send a **reminder to the engineer** (bell, once a day per ticket, audited), but cannot edit it. |
| Customer Follow-ups & Feedback | Tabs: due / overdue / received. The rating and concerns are recorded on the closing call. **"Still not working"** closes nothing: the Service Manager is told and the ticket appears on the *Customer not satisfied* exception. |
| Exception Queues & Escalations | 10 kinds with counts: overdue response, visit overdue, report overdue, spare waiting, confirmation overdue, open escalation, repeat complaint (a repeat fault is *not* treated as a duplicate), not validated after a day, customer not satisfied, request type under correction. Limits come from Super Admin settings; the hourly sweep sends each notice once. |
| Service History | Search by customer or serial number: tickets, engineer, visits, spares, report, feedback rating and audit trail. Another state's history is not shown. |
| Reports & Analytics | The existing 9 reports plus 8 new ones: response time, resolution time, engineer workload, warranty / AMC / chargeable, spare waiting, customer feedback, repeat complaints, complaint category. CSV export needs the Export right and is logged. |
| Notifications | Unread / All, mark read. |
| Super Admin (Control Centre 2.10) | Overview, Complaint Workflow (auto-assign, coordinator may close, report review, intake sources, categories, priority labels, confirm / follow-up timings), Response & Overdue Limits, Access, Activity. Every save asks for a reason and is written to the audit log. |

## 4. Backend, APIs and database

New endpoints (Support Coordinator, Super Admin; state-scoped):

- `GET /api/service-coordinator/v2/dashboard`
- `GET …/v2/list`
- `GET …/v2/validation`
- `POST …/v2/validation/:id/verify`
- `GET …/v2/assignment`
- `GET …/v2/visits`
- `GET …/v2/coverage`
- `POST …/v2/tickets/:id/correct-type`
- `GET …/v2/spares`
- `GET …/v2/reports-service`
- `POST …/v2/tickets/:id/remind`
- `GET …/v2/feedback`
- `GET …/v2/exceptions`
- `GET …/v2/history`
- `GET …/v2/report` + `…/v2/report.csv`
- `GET` / `PUT …/v2/settings`

**Database (additive only):**

- one settings row, `support_panel_rules` (in the existing settings store)
- one table, `request_type_corrections`, which records type corrections between the Support and AMC desks with reason, decision and who / when

Existing tickets, IDs, visits, spares and history are unchanged.

**Defect fixed:** Service History ignored the rating recorded on the closing call, so tickets closed that way showed no feedback. History now reads `service_closure_confirmations.feedback_rating` as well (found by journey B10).

## 5. Permissions

- Inside Sales, AMC Coordinator and Sales Engineer are refused the panel (403).
- The coordinator is refused engineer assignment, the Inside Sales and AMC panels, and settings (403).
- A Tamil Nadu coordinator gets 404 on Karnataka tickets.
- Export needs the Export right.

## 6. Tests

| Test | Result |
|---|---|
| `test/three-panel-backend-verification.js`, SC-01 … SC-25 | 25 / 25 |
| `test/three-panel-browser.test.js`, Support part (15 sections, card → list → ticket → Back, 5 widths, no console errors) | all passed |
| `test/three-panel-journeys.test.js`, Journey B (B1–B10) + F2, F4, F5 | all passed |
| Existing suites: `service-coordinator-verification` 41/41, `service-manager-verification` 57/57, `service-manager-browser` 13/13, `service-manager-review-verification` 6/6, `service-engineer-dashboard-verification` 12/12, `smart-service-complaint-routing` 27/27, `service-lifecycle-verification` | passed (final list in the acceptance document §4) |

**Not executed:** real customer calls, SMS, WhatsApp and e-mail (all sends are logged only).

## 7. Compliance table

| Original requirement | Implementation | Test result | Evidence | Remaining dependency |
|---|---|---|---|---|
| §15 Sidebar, 15 sections | SC_MENU | **Implemented and tested** | browser "sidebar has the 15 brief sections" | — |
| §16 12 cards → filtered lists | v2 dashboard | **Implemented and tested** | SC-02, SC-03, SC-07; browser card → list | — |
| §16 Charts | status, category, priority, state, branch, coverage, trend, engineers, upcoming visits, pending actions | **Implemented and tested** | SC-06 | Recent-activity chart: **Partially implemented** (activity is in the ticket timeline, not on the dashboard) |
| §16 Filters (date, state, city, branch, engineer, machine, priority, coverage, status) | All nine, applied on the server | **Implemented but not fully tested** (state scope and coverage checked; others not separately) | SC-05, SC-08 | — |
| §17 Registration (customer, machine, serial, category, urgency, source, attachments, coverage; no duplicate; unverified machine allowed; existing numbering) | Existing intake form inside the panel | **Implemented and tested** (registration, duplicate confirmation) / attachments **Implemented but not fully tested** | journeys B1; browser Register | — |
| §17 Categories list as in the brief | Categories are a Super Admin list (Complaint Workflow page) | **Implemented and tested** (setting saves) | sa-console; browser SA | The owner may need to enter the brief's 7 category names in the list |
| §18 Validation queues with reasons and audit | Unverified queue showing what is missing; Verify audited; repeat ≠ duplicate | **Partially implemented**: missing customer / machine / serial / category are shown; *invalid contact* and *failed captures* are not separate queues (failed captures stay on the intake desk) | SC-09, SC-10 | — |
| §19 SM assigns; recommendations; coordinator monitors, cannot assign | Read-only suggestions (state, city, load); 403 on assign | **Implemented and tested** | SC-11, SC-12, B3, B4 | Suggestions do not use skills, expertise or language (no such engineer data exists): **Partially implemented** |
| §20 Visits: tabs, confirm, reschedule with reason, SM approval, no completion without evidence | Visit board + confirmation + reschedule request | **Implemented and tested** | SC-13, B5 | — |
| §21 Coverage read-only; request verification; AMC renewal → AMC Coordinator | Coverage per ticket; correct-type → AMC desk notified | **Implemented and tested** | SC-14, SC-15, B2 | — |
| §22 Spares follow-up only | Read-only list with overdue flag | **Implemented and tested** | SC-16, B6 | Expected date is shown only when Stores enters one |
| §23 Service reports: view, remind, cannot edit | Tabs + reminder once a day | **Implemented and tested** | SC-17, SC-18, B7, B8 | — |
| §24 Follow-up & feedback; disputed not closed; "still not working" keeps open | Feedback tabs; not-satisfied path | **Implemented and tested** | SC-19, SC-20, B9, B10 | — |
| §25 Exception queues with configurable SLA, no duplicate notices | 10 kinds; limits in SA; sweep once | **Partially implemented**: *overdue resolution* and *failed captures* are not separate service exception kinds | SC-21; `service-coordinator-verification` sweep check | — |
| §26 Customer-wise / machine-wise history | Search by customer or serial | **Implemented and tested** | SC-22; browser history | — |
| §26 Reports (volume, categories, response, resolution, pending, overdue, engineer, visits, spares, pending reports, CSAT, coverage, recurring) | 17 report kinds | **Implemented and tested** (endpoint) | SC-23; browser reports | — |
| §26 Scoped exports | Export right, logged | **Implemented and tested** | SC-24 | — |
| §42 SA configuration with reason and audit | Control Centre 2.10 | **Implemented and tested** | SC-25; browser SA save with reason | Resolution SLA, visit policy, feedback policy are **Missing** as separate settings (see the SA configuration document) |
| §40 Notifications / §41 Attendance | Shared screens | **Implemented and tested** (open) | browser | — |
| §44 Backend enforcement, direct URL / API | Guards on every v2 route | **Implemented and tested** | F2, F5, SC-01 | — |
| Real customer messages | Logged only | **Blocked by external dependency** | — | SMS / WhatsApp / e-mail credentials |

## 8. Evidence

- Screenshots: `docs/evidence/three-panel-2026-12-12/` (files starting `sc-`, `width-sc-`, `sa-scp-`)
- Test logs: listed in the acceptance document
