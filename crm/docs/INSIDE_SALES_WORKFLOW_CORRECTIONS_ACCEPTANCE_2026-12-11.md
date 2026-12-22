# TECHNOPAC CRM: Inside Sales final workflow corrections — acceptance report

**Date:** 11 December 2026.

**Scope:** the four owner-approved workflow corrections:
1. duplicate hold;
2. request-type routing;
3. exception escalation;
4. mandatory check-in.

It also covers their Super Admin controls, tests, browser checks, the updated guide, and readiness.

**Follows:** `INSIDE_SALES_FINAL_ACCEPTANCE_AND_REGRESSION_2026-12-11.md`. Its sections A–I are the previously completed features and still apply.

**Working conditions:**
- Local only; nothing was committed, pushed or deployed.
- The servers on ports 4000 and 5000 were not touched.
- `db/technopac.db` was only read (the private preview copies it read-only).
- Every test ran on a disposable isolated database.
- The guide screens come from the anonymised private preview copy (port 5058).

## Decision

- **Accepted for controlled internal use** with manual and phone enquiries.
- **Not production-ready.** The blockers are in section H. Passing isolated tests does not change this.

## A. Previously completed features (unchanged)

All of these carry over from the earlier reports:
- the Enquiry Desk with its queues;
- capture with required fields;
- verified locations and coverage;
- the shared assignment service with locking and fairness;
- the first-contact time limit;
- the failed-capture central queue;
- invalid-enquiry review;
- language handover;
- Inside Sales does not call;
- the work lock (check-in plus Active);
- reports and CSV export;
- notifications;
- the audit history;
- the Super Admin Control Centre for panel 2.7.

## B. The four corrections

| # | Correction | What the CRM does now | Main files |
|---|---|---|---|
| 1 | **Duplicates** | A possible duplicate is matched on phone, e-mail or GST number against an open enquiry within the look-back window (default 30 days). It is saved as its own record and **held before automatic assignment**.<br><br>Four decisions, each with a reason, the employee and an audit row:<br>• Genuine new: released through the shared assignment service.<br>• Link as repeat.<br>• Duplicate: closed as lost with reason "Duplicate enquiry"; the record is kept.<br>• Keep pending.<br><br>Nothing is merged or deleted. The original enquiry, its source, time and details are unchanged.<br><br>**Replay vs repeat:** the same submission (same content fingerprint) delivered again within the replay window (default 24 h) is recognised and not recorded twice, even under a new external id. A different request from the same buyer is a genuine repeat and is held.<br><br>**30-day rule:** the import no longer rejects repeat customers. Repeats are held, never silently discarded or overwritten. | `services/intake-workflow.js`, `routes/webhook.js`, `routes/import.js`, `routes/leads.js`, `services/lead-duplicates.js`, `public/js/desk-ui.js` |
| 2 | **Routing** | Every enquiry gets a request type, the same way for every source (Google Ads, Meta, website, WhatsApp, IndiaMART, JustDial, e-mail, dealer portal, chatbot, import, manual and other):<br>• Sales → shared automatic assignment.<br>• Service → one Service Desk ticket.<br>• AMC → the state's AMC Coordinator Desk.<br>• Unclear → "Request type to confirm", where an authorised user classifies it with a reason.<br><br>Dealer-portal enquiries are always sales. A type chosen by the person entering it always wins. Source and reference ids are kept, with no duplicate records. Inside Sales only monitors service and AMC. | `services/intake-workflow.js`, `routes/leads.js`, `routes/webhook.js`, `routes/enquiry-desk.js`, `public/index.html` (Request type field), `public/js/app.js` |
| 3 | **Exception escalation** | Nine exception types are watched: missing details, possible duplicate, location verification, failed capture, unassigned, assignment exception, language handover, first contact overdue, department routing.<br><br>For each type, the Super Admin sets:<br>• whether it is enabled;<br>• the deadline;<br>• the reminder;<br>• up to 3 levels, each with its recipients.<br><br>Recipients:<br>• state roles reach that state's people;<br>• an unknown state goes to the central role (default Sales Head);<br>• technical faults go to the IT Admin;<br>• the Super Admin only as a configured higher level, or as the fallback when nobody else exists.<br><br>Each person is told once per level (no flooding). Escalation stops when the item leaves its queue, and the history is kept.<br><br>**Manual Escalate:** with a reason of at least 10 characters, audited.<br><br>No new calling, quotation or financial permission for Inside Sales. The sweep runs every 5 minutes. | `services/exception-escalation.js`, `server.js`, `routes/enquiry-desk.js`, `routes/settings.js` |
| 4 | **Mandatory check-in** | The fallback is removed. A Sales Engineer receives an enquiry only if all of these hold:<br>• the account is active;<br>• checked in on today's IST date;<br>• availability Active;<br>• covers the state, city and product;<br>• not restricted.<br><br>Dealer rep-first follows the same rules.<br><br>Nobody eligible → the enquiry stays unassigned with the reason, and Inside Sales and the managers are notified. It is retried automatically when someone checks in.<br><br>Checking out never removes enquiries. Workload balancing, rotation and the assignment lock are unchanged.<br><br>Manual assignment and reassignment use the same eligibility. | `routes/leads.js` (`pickLeastLoadedStaff`), `services/lead-assignment.js`, `routes/attendance.js` (retry on check-in) |

**Extra fix found during the guide work:**
- The desk summary "Failed captures" figure did not count the central (no-state) captures that the queue tile shows: 0 against 1.
- It now uses the same rule as the queue (`services/inside-sales-analytics.js`).
- A check for this was added to `failed-capture-central-queue-verification`.

## C. Super Admin controls

All four controls are in the existing Control Centre → Panel Control → 2.7 Inside Sales. They reuse `app_settings`, RBAC (`PUT` requires `super_admin`) and the reason prompt. Each save writes an audit row with the before and after values.
- **Enquiry Workflow**:
  - hold duplicates on or off;
  - look-back 1–365 days;
  - replay window 1–168 hours;
  - counts of held enquiries.
- **Engineer Assignment Rules**: check-in monitor per state, plus each engineer's "receiving now / why not".
- **Service & AMC Routing**:
  - hold unclear requests;
  - service and AMC words;
  - counts.

  Service → Service Desk and AMC → AMC desk cannot be switched off.
- **Exception Management**:
  - the 9 escalation rules;
  - the central and technical recipients;
  - open escalations and those resolved in the last 7 days.

IT Admin monitoring needs are written up for later in `docs/it-admin/INSIDE_SALES_MONITORING_REQUIREMENTS_2026-12-11.md`. Nothing for it is built yet.

## D. Tests

**New suites:**
- `test/inside-sales-workflow-corrections-verification.js`: **140/140**. Covers:
  - check-in;
  - dealer rep-first;
  - duplicates (webhook replay vs repeat, manual with `force_new`, import replay and hold, every decision);
  - routing across 9 sources plus manual and import;
  - classification;
  - escalation (reminder, levels, dedup, resolution, manual, central and technical routing, department routing);
  - settings and RBAC;
  - concurrency.
- `test/inside-sales-workflow-corrections-browser.test.js`: **23/23**. Desktop and 390 px phone; Inside Sales and Super Admin.

**Existing suites updated for the approved behaviour.** Fixtures check engineers in or add coverage, or the expectation now matches the approved hold. No assertion was weakened and no permission was widened. Results:

| Suite | Result |
|---|---|
| returning-customer-duplicate | 7/7 |
| lead-import-report | 7/7 |
| clock-autodial | 48/48 |
| lead-assignment-concurrency | 22/22 |
| nearest-salesman | 20/20 |
| language-handover | 11/11 |
| phone-call-enquiry | 12/12 |
| routing-verification | pass |
| sa-console | 48/48 |
| sales-engineer-coverage (a new check proves Active without check-in is not enough) | 48/48 |
| inside-sales-desk | 13/13 |
| inbound-ingestion | 75/75 |
| failed-capture-central-queue | 32/32 |
| website-webhook (replay and genuine-repeat checks) | 24/24 |
| state-head-reassignment | 26/26 |
| testing-sheet-2026-12-04 | 22/22 |
| sla-escalation | 31/31 |
| enquiries-leads-workspace (city added to the fixture; it had failed since the 10 Dec coverage rule) | 12/12 |

**Full regression (295 suites, isolated databases):**
- First run, 4 in parallel: 216 passed, 79 failed.
- The 79 were rerun 2 at a time: 39 passed (fixed earlier in the run, or load timeouts).
- 6 more were fixed or passed when run alone.
- **34 still fail.** All 34 are classified below as unrelated to the corrections, by reading each failure. A baseline rerun on the code from before the corrections was **not** possible (no git history), so the classification is by inspection.

**Remaining failures (34):**

| Cause | Suites |
|---|---|
| Visit booking requires the technical requirement first (rule of 9 Dec) | customer-messages, factory-visit, field-visit-assign, se-working-day-browser, visit-engineer-notice, visit-photo, sales-engineer-field-visit-integration |
| Order confirmation, bank account or advance verification (collections rules of 9 Dec) | codex-e2e-order-journey, dispatch-modal, instalment-payment, instalment-payment-browser, pending-payments, production-advance-gate, upload-dir, order-confirmation, generator-browser (quotation save) |
| Reason required for manual assignment (10 Dec) | two-panel-e2e, e2e-complete-lifecycle, branch-head-spec, state-head-spec-e2e, **state-head-screens-browser** (see H.5) |
| Leaver handover now uses the shared chooser (10 Dec) | maintenance, plan-items, hr-panel |
| Enquiry with no city cannot match structured coverage (10 Dec) | sales-engineer-crm-workflows-browser, followup |
| Test database without the `expense_advances` table | expenses-workflow |
| Desk period is "today"; demo enquiries are dated yesterday | demo-data-e2e |
| Report-only checks for "regression suites invoked through npm" | lead-response, service-complaint-sla |
| Other existing failures | central-approval-policy, all-roles-landing (sales_opportunity 403 on two routes), lead-scoring S6, se-followup-payments (cost_high) |

**Final serial rerun** of the new suites, calling-roles-browser and the desk suites: see section D.1.

### D.1 Final rerun
All ten suites were run one at a time after every change, and all passed:

| Suite | Result |
|---|---|
| inside-sales-workflow-corrections-verification | 140/140 |
| inside-sales-workflow-corrections-browser | 23/23 |
| calling-roles-browser | 16/16 |
| inside-sales-batch4 | 23/23 |
| sa-console | 48/48 |
| failed-capture-central-queue | 32/32 |
| inside-sales-desk | 13/13 |
| enquiry-desk-browser | 27/27 |
| lead-duplicate-review | 22/22 |
| inbound-ingestion | 75/75 |

## E. Browser checks

**Desktop 1366 px and phone 390 px**, from the corrections browser test:
- the desk tiles;
- the held duplicate and its decision;
- Escalate;
- Request type to confirm and its classification;
- New Enquiry with the request type;
- the Super Admin duplicate, routing, escalation and check-in screens;
- no console errors or refused requests.

**Guide screenshots** were taken from the anonymised preview copy, which was re-anonymised after it was refreshed.

## F. Guide

- **Files** (`docs/inside-sales-guide-2026-12-10/`):
  - `TECHNOPAC_Inside_Sales_User_Guide_2026-12-11.pptx`, 20 slides, validated;
  - `TECHNOPAC_Inside_Sales_User_Guide.pdf`.
- **The older PPTX** was open in PowerPoint and could not be overwritten. Replace it once it is closed.
- **Slide 2** is the corrected workflow diagram, with automatic (green) and manual (blue) steps marked.
- **New slides:**
  - check-in (6);
  - duplicates (9);
  - request-type routing (10);
  - escalation (11);
  - Super Admin duplicate, routing and escalation rules (15).
- **Updated:** the queues (15 tiles), New Enquiry, the Super Admin table and the management inputs.
- **Recordings:** 1–3 are embedded. 4–8 remain placeholders (`MISSING_SCREENSHOTS_AND_RECORDINGS.md`).
- **Recording 2** predates the Request type field; Sales is the default, so its steps are unchanged.

## G. Management inputs

- Confirm coverage for the 4 engineers (earlier report, section E).
- Escalation recipients for states without a State Head or Sales Manager, and the deadlines and levels wanted.
- Google Ads and Meta access; IndiaMART and JustDial plans; the sales mailbox; the phone provider; WhatsApp Business; the dealer list.

## H. Integration and production readiness

1. **No outside source has real delivery evidence.**
   - The routing and replay logic was tested only with sample payloads.
   - No provider delivery is claimed.
2. **Escalation e-mail/WhatsApp is not built.** Escalations are in-app notifications.
3. **Attendance discipline is now critical.** Without daily check-ins, every sales enquiry waits unassigned and escalates.
4. **Production data not checked.**
   - Run the duplicate-hold and check-in monitor on a production copy before go-live.
   - Existing open enquiries are not retro-held.
5. **State Head Assign/Reassign screen** (`public/js/sh-lists-ui.js`) sends no reason. The server has required one since 10 Dec, so assignments from that screen are refused.
   - This is a pre-existing State Head panel defect.
   - It was not changed here (instruction: do not change unrelated panels). It needs a reason box.
6. **Not committed.** Review the diff, commit on a branch, and rerun the full regression in daytime IST.
7. **Dev vs prod:**
   - Ready for a controlled dev or internal pilot.
   - Not for production until items 1–6 are closed.
