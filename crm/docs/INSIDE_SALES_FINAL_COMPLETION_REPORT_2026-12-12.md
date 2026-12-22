# Inside Sales (panel 2.7) — final completion report

Date: 12 Dec 2026 · Brief: "Complete Inside Sales, Support / Service Coordinator and AMC Coordinator implementation" (deadline Mon 14 Dec) · Status: **built and tested locally. Not committed, pushed or deployed.**

Cross-panel results are in `docs/THREE_PANEL_END_TO_END_ACCEPTANCE_2026-12-12.md`, and the Super Admin settings in `docs/THREE_PANEL_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`.

## 1. What Inside Sales looks like now

Inside Sales signs in to its own **Dashboard**. The navy sidebar has the brief's 10 sections, in its order:

Dashboard · Enquiries · New Enquiry · Enquiry Validation · Assignment & Routing · Follow-up Monitoring · Exception Queues · Reports & Analytics · Notifications · Attendance

There is no Service, AMC, Customer Communication or Masters & Settings item, and no Merge button. Inside Sales never calls, quotes, discounts, takes orders or collects payments. Those actions are refused by the server as well as hidden.

The look follows the reference image: navy sidebar, white cards, compact filters and clean tables. The numbers come from real records only; nothing is copied from the image.

## 2. Existing functionality reused (not rebuilt)

- **Enquiry Desk** (`public/js/desk-ui.js`, `services/enquiry-desk.js`): the full enquiry list, search, filters, enquiry detail with assignment history and read-only timeline, and every validation and exception queue with its actions (correct with reason, duplicate review, location verification, number verification, language reassignment, invalid review, manual assignment with reason).
- **Shared intake** (`services/intake-workflow.js`): New Enquiry uses the existing form and the same capture, duplicate check, classification and assignment as every other source.
- **Assignment engine**: verified state / city / product coverage, mandatory check-in, availability, then lowest workload. There is no distance rule and no caps. Rules are edited only by the Super Admin.
- **Reports API** (`/api/enquiry-desk/reports` + CSV, Export right, logged), **notifications**, **attendance** and the Inside Sales **work lock** (must be Active).

## 3. New functionality

| Area | What was added | Where |
|---|---|---|
| Sidebar | 10 fixed sections for the `inside_sales` role; lands on the Dashboard after sign-in | `public/js/sh-nav-ui.js` (IS_MENU), `public/js/three-panel-ui.js` |
| Dashboard | 8 clickable cards (Total sales enquiries, New, Automatically assigned, Waiting for assignment, Needs attention, First contact overdue, Failed captures, Possible duplicates), each opening the list that produced it. Charts: funnel, daily trend, source, state, city, first contact, pending exceptions, assignment summary per Sales Engineer, recent activity. Filters: date, source, state, city, product, Sales Engineer, status | `GET /api/enquiry-desk/panel/dashboard` (`services/inside-sales-panel.js`) |
| Enquiries / Validation / Exceptions | The desk opens inside the panel with only the relevant queues: Validation = Missing details, Possible duplicates, Invalid, Location, Number, Request type. Exceptions = Unassigned, Overdue first response, Needs attention, Details, Duplicates, Failed captures, Language, Location, Invalid, Assignment exceptions, Request type, Number, Missed calls | `deskOpenQueue(queue, filters, {only, title})` in `desk-ui.js` |
| Assignment & Routing | Tiles for Unassigned / Assignment exceptions / Language reassignment (each opens the queue to assign with a reason); assignment history with an Automatic / Manual / Not assigned filter; the rules shown read-only | `GET /api/enquiry-desk/panel/assignments` |
| Follow-up Monitoring | Tabs: Today, Overdue first contact, Upcoming, Completed, All. Shows Sales Engineer, last activity, next action, first-contact SLA and escalation level. **Read-only**: no call, WhatsApp, e-mail, outcome or date change. Internal reminder to the engineer (once a day per enquiry) and escalation of an overdue first contact (reason required) | `GET /api/enquiry-desk/panel/followups`, `POST …/followups/:leadId/remind` |
| Reports & Analytics | Source, state, city, status, assignment performance per engineer, first-contact SLA, failed captures, duplicates and verification; CSV download (Export right) | existing reports API |
| Notifications | Unread / All, mark read, mark all read | existing `/api/notifications` |
| Service and AMC moved out (§5) | Inside Sales logins are refused service-complaint and AMC data with 403 `MOVED_OUT_OF_INSIDE_SALES`. The desk's Service and AMC queues are empty for Inside Sales (the Super Admin still sees them). The "Register service enquiry" button shows only to the Super Admin. Start-up no longer asks for AMC or service lists for Inside Sales | `middleware/inside-sales-separation.js` (mounted in `routes/service-complaints.js`, `routes/amc.js`), `services/enquiry-desk.js`, `public/js/app.js` |
| Request Type Verification | Inside Sales classifies unclear enquiries as Sales, Service (a ticket is created for the Support Coordinator) or AMC (listed for the AMC Coordinator under *AMC Enquiries → From intake*). Source and history are kept; classifying twice is refused | existing `POST /api/enquiry-desk/routing/:leadId/classify`, plus the new AMC intake tab |

## 4. Backend, APIs and database

**New endpoints** (all under the existing desk guard: `enquiries_leads` View + work lock):

- `GET /api/enquiry-desk/panel/dashboard`
- `GET /api/enquiry-desk/panel/assignments`
- `GET /api/enquiry-desk/panel/followups`
- `POST /api/enquiry-desk/panel/followups/:leadId/remind`

**Changed:** `services/enquiry-desk.js` (service and AMC queues are empty for Inside Sales) and the two route files above, which now run the separation middleware.

**Database:** no new tables or columns for Inside Sales. Existing records, IDs and history are untouched. The Service and AMC records Inside Sales used to see are still there, now reached through the coordinator panels.

## 5. Permissions

- The server checks every panel endpoint. Service Coordinator, AMC Coordinator and Sales Engineer logins are refused the Inside Sales panel (403).
- Inside Sales is refused the coordinator panels and the service / AMC endpoints (403), and cannot log customer calls (403).
- These checks were exercised through direct API calls, not only by hiding buttons.

## 6. Defects found and fixed during testing

1. **Sign-in fell back to the login page for Inside Sales** after the separation, because the app's start-up still asked for the AMC and service lists. Fixed in `public/js/app.js` (version 2.11.52).
2. Card and sidebar layout: the 8 cards now sit in even rows, and long sidebar names wrap instead of being cut off (`public/css/three-panel.css`).

## 7. Tests

| Test | Result |
|---|---|
| `test/three-panel-backend-verification.js`, Inside Sales part (IS-01 … IS-17, IS-10b) | 18 / 18 |
| `test/three-panel-browser.test.js`, Inside Sales part (every sidebar section, card → list, no Merge, follow-ups read-only, no console errors, 5 widths) | 20 / 20 |
| `test/three-panel-journeys.test.js`, Journey A (sales) + E1–E2 + F1 / F4 / F6 | all passed |
| Regression (Inside Sales, Sales Engineer, intake, permissions suites) | see section 9 |

**Not executed:** live advertising providers (Google Ads, Meta, IndiaMART, JustDial, WhatsApp): no credentials, no real sends. Their adapters are unchanged and are not claimed to be working.

## 8. Compliance table

| Original requirement | Implementation | Test result | Evidence | Remaining dependency |
|---|---|---|---|---|
| §5 Remove Service / AMC menu, button, cards, queues, reports, follow-ups from Inside Sales | Menu has no Service / AMC; button only for SA; queues empty; reports point to coordinator panels | **Implemented and tested** | browser IS checks; backend IS-11…IS-14 | — |
| §5 Enforce on the backend, keep records | 403 `MOVED_OUT_OF_INSIDE_SALES`; records unchanged; SA still sees them | **Implemented and tested** | journeys F1; backend IS-12, IS-13 | — |
| §4 Unclear request → Request Type Verification; forward to the right desk, no duplicate | Existing classify; service → ticket; AMC → coordinator's From intake tab; second classify refused | **Implemented and tested** | journeys E1–E5 | — |
| §4 Preserve source, campaign, external reference | Classification never changes the source fields; the ticket copies the source | **Implemented and tested** (source) / **Implemented but not fully tested** (campaign, external reference: not re-run today) | journeys E1 | — |
| §4 External sources (Google Ads, Meta, IndiaMART, JustDial, WhatsApp…) | Existing adapters unchanged | **Blocked by external dependency** | — | Provider credentials and live test accounts |
| §7 Sidebar, 10 sections in order | IS_MENU | **Implemented and tested** | browser "sidebar has exactly the 10 brief sections" | — |
| §8 8 clickable cards → filtered lists | Panel dashboard; each card has a target | **Implemented and tested** | backend IS-02, IS-04; browser card → list | — |
| §8 Charts (funnel, trend, source, state / city, assignment, exceptions, first contact, activity) | All present | **Implemented and tested** | backend IS-06; screenshot `is-01-dashboard` | — |
| §8 Filters date, source, state, city, product, SE, status | Filter bar; the server applies them | **Implemented and tested** (source filter checked) / others **Implemented but not fully tested** | backend IS-07 | — |
| §9 Enquiry list, search, detail, history, read-only timeline | Existing desk | **Implemented and tested** (opens and lists) | browser Enquiries | — |
| §9 Attachments, controlled export | Existing lead detail attachments; CSV with the Export right | **Implemented but not fully tested** today | — | — |
| §9 Manual registration via shared intake (incl. PIN), no invented data | Existing New Enquiry form | **Implemented and tested** | journeys A1; browser New Enquiry | — |
| §10 Validation queues (6) with reason and audit; never auto-merge | Existing queues; no Merge button | **Implemented and tested** (queues open, no Merge) / corrections **Implemented but not fully tested** today | browser; existing suites in section 9 | — |
| §11 Assignment engine (coverage, check-in, availability, workload); no distance / caps | Existing engine | **Implemented and tested** | journeys A2; regression `nearest-salesman-assignment-verification` | — |
| §11 Dealer-preferred, language, fair rotation | Existing language handover and dealer mapping | **Implemented but not fully tested** today | — | — |
| §11 Manual reassignment: eligible only, reason, history | Existing desk Assign (reason required) | **Implemented and tested** in the existing suites | regression | — |
| §11 Rules editable only by SA | Control Centre 2.7 | **Implemented and tested** | `sa-console-verification` | — |
| §12 Follow-up Monitoring read-only with SLA / escalation | New pane; reminder once a day; escalate with reason | **Implemented and tested** | backend IS-08…IS-10; browser read-only check; journeys A6 | — |
| §12 SLA resolves only on a valid SE contact | Existing first-contact rule (call log by the owner) | **Implemented and tested** | journeys A3 (IS refused), A4 | — |
| §13 Exception queues (sales only) | Desk subset; service / AMC removed | **Implemented and tested** | browser Exception Queues | — |
| §14 Reports + exports | Existing reports API and CSV | **Implemented and tested** (report data) | journeys A8; browser Reports | — |
| §40 Notifications | Unread / All, mark read | **Implemented and tested** (opens) | browser | — |
| §41 Attendance | Existing own attendance | **Implemented and tested** (opens) | browser | — |
| §51 Five desktop widths, no overflow, no console errors | three-panel.css | **Implemented and tested** | browser widths; screenshots | — |

## 9. Regression

See `docs/THREE_PANEL_END_TO_END_ACCEPTANCE_2026-12-12.md` §4 for the full list of suites and results.

## 10. Evidence

Screenshots: `docs/evidence/three-panel-2026-12-12/` (files starting `is-`, `width-is-`, `sa-isp-`).
