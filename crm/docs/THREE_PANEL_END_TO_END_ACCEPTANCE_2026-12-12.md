# Three-panel end-to-end acceptance — Inside Sales, Support Coordinator, AMC Coordinator

Date: 12 Dec 2026 · Status: **built and tested locally. Not committed, pushed or deployed.** All tests ran on isolated throw-away databases with made-up data and on their own ports. No real messages were sent. The live database and ports 4000 / 5000 were not touched.

Per-panel reports:

- `docs/INSIDE_SALES_FINAL_COMPLETION_REPORT_2026-12-12.md`
- `docs/SUPPORT_COORDINATOR_FINAL_COMPLETION_REPORT_2026-12-12.md`
- `docs/AMC_COORDINATOR_FINAL_COMPLETION_REPORT_2026-12-12.md`

Settings: `docs/THREE_PANEL_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`. IT monitoring: `docs/it-admin/*_MONITORING_REQUIREMENTS_2026-12-1*.md`.

## 1. Journeys (§50) — `test/three-panel-journeys.test.js`: 43 / 43 passed

| Journey | Steps checked | Result |
|---|---|---|
| A Sales | Enquiry registered → validated → Sales Engineer assigned automatically → Inside Sales cannot log the call (403) → the engineer's call meets the first-contact SLA → Inside Sales follow-up monitoring shows it → reminder / escalation → reports count it | passed |
| B Service | Complaint registered (repeat fault on the same machine confirmed as a different fault) → coverage "Under AMC" → Service Manager assigns (coordinator refused) → engineer books the visit, coordinator confirms → spare requested and tracked → engineer resolves, report waits for review → Service Manager approves → coordinator records the customer's confirmation and closes → history shows the ticket with its rating | passed (B10 found and fixed a real defect) |
| C AMC renewal | Follow-up in the renewal window → proposal prepared by the Service Manager, not approvable by the preparer or the coordinator, approved by the Super Admin → coordinator sees it → customer accepts, forwarded → renewed contract on exactly the approved terms, about 12 months → maintenance schedule created, renewal record linked → no other contract renewed on its own | passed |
| D AMC maintenance | Visit due → customer confirms, handed to the Service Manager → coordinator cannot assign, Service Manager assigns → engineer completes with report → tracking shows it done; schedule updated | passed |
| E Wrong classification | Unclear enquiry → Request type to confirm → Service: one ticket, source kept, second classify refused → AMC: shows on the AMC desk *From intake* tab → Not AMC returns it to Inside Sales | passed |
| F Permission isolation | Inside Sales: no service / AMC data (403 ×5). Support: no Inside Sales / AMC panel or settings. AMC: no Inside Sales / Support panel, no assignment or settings. Each role opens its own panel. Other-state records 404. Sales Engineer opens none of the three. | passed |

## 2. Browser (§51) — `test/three-panel-browser.test.js`: 72 / 72 passed

- **Every sidebar option** of the three panels was opened: Inside Sales 10, Support 15, AMC 15.
- **Cards and back navigation**: card → filtered list → record → Back.
- **Inside Sales**: New Enquiry form; no Merge button; follow-ups read-only.
- **AMC registration**: no price field.
- **Super Admin**: opens all three panels; the Inside Sales desk still shows Service / AMC queues to the Super Admin; the Control Centre 2.10 / 2.11 pages load; cancelling the reason saves nothing; saves with a reason appear in the audit log.
- **Screen sizes**: 1280×720, 1366×768, 1440×900, 1536×864 and 1920×1080 for each panel. No page-wide horizontal scroll, no console errors, uncaught exceptions or failed API calls.
- **Screenshots** (44): `docs/evidence/three-panel-2026-12-12/`

## 3. Backend (§47–49) — `test/three-panel-backend-verification.js`: 62 / 62 passed

- Inside Sales IS-01…IS-17 (+IS-10b)
- Support SC-01…SC-25
- AMC AC-01…AC-19

The checks cover card values against the records, state scope, permissions, audit, export rights, settings ranges, and the no-auto-renewal sweep.

## 4. Regression (§51)

64 suites were run on isolated databases, 3 at a time, after the changes. Full logs are in the session scratchpad (`runs/reg1/`).

**Passed: 54 suites.** These cover Inside Sales (10 suites), Sales Engineer (6), Service Manager (3), Service Engineer, Service Coordinator, smart complaint routing, service lifecycle, AMC (5), Dealer (2), HR (2), attendance, Super Admin (4 incl. the Control Centre 48/48), Purchase browser 34/34, Stores phase 2, spares pricing, Accounts / Finance (4), security RBAC, routing, website wizard, phone-call enquiry, assignment concurrency, my-day / working-day, and the three new suites.

**Failures, explained one by one:**

| Suite | What failed | Cause | Action |
|---|---|---|---|
| `enquiry-desk-browser` | waited for 16 queue tiles | **Requirement change (§5)**: Inside Sales no longer has the Service complaints / AMC requests tiles (14 now) | Expectation updated with a dated note; every other count still checked. Re-run **27 / 27** |
| `inside-sales-workflow-corrections-browser` | waited for ≥ 15 tiles | Same requirement change | Updated to ≥ 14 with a dated note. Re-run **23 / 23** |
| `three-panel-browser` (1 check) | AMC reminder save timed out | The regression started before the *visit notice* setting was added; the server and page were out of step | Re-run on the final code: **72 / 72** |
| `dealer-portal-browser` (1 check) | "CRM loaded" timeout | Machine under load (3 browser suites at once) | Re-run alone: **32 / 32** |
| `service-coordinator-browser`, `amc-coordinator-browser` | wait for the old desk landing screen (13 / 12 tiles + tab bar) | **Superseded by the brief**: the coordinators now land on the new panel dashboards. The same desk screens open inside the panel and are covered by `three-panel-browser` | Recorded as superseded, **not passed**. The old suites need rewriting to start from a panel section if the owner wants them kept |
| `demo-data-e2e` (2 of 26, re-run alone) | Inside Sales desk *unassigned 2 / overdue 0* (test expects 3 / 4); State Head Assign / Reassign step times out | The failing counts are the unassigned / overdue queues, which this work did not change (it only empties the Service / AMC queues for Inside Sales). The demo test dates from 11 Dec, before the Inside Sales routing corrections and the State Head assignment rules | **Not caused by this work; root cause not investigated further** (outside the three panels). Left as failing |
| `role-access-verification` | fixture: lead creation refused | Fixture creates an IndiaMART enquiry by hand; refused since 11 Dec by the provider-source rule (`PROVIDER_SOURCE_MANUAL`) | **Not caused by this work** (fixture predates the rule). Not fixed here: outside the three panels |
| `enquiries-leads-workspace-verification` | fixture: "Enter the customer's phone number" | Fixture lacks a phone; refused by the contact-required rule (`CONTACT_REQUIRED`) | **Not caused by this work**. Not fixed here |
| `permission-matrix-enforcement-verification` (1 of 25) | call log returned 423, test expects 403 | 423 = the Sales Engineer check-in lock (11 Dec), which answers before the matrix | **Not caused by this work**. Not fixed here |

**Not run:** the phase1, phase3 and phase2-service-lifecycle live-data suites (standing rule: they write to the dev database).

## 5. Defects found and fixed during this acceptance

1. Inside Sales sign-in fell back to the login page after the separation (start-up still asked for AMC / service lists). Fixed in `app.js` 2.11.52.
2. Service History ignored the closing-call rating (journey B10). Fixed.
3. AMC intake enquiries were invisible on the AMC desk. Fixed with the *From intake* tab.
4. Embedded sections had no title; sidebar names were cut off; card rows were uneven. Fixed in `three-panel.css` / `three-panel-ui.js`.

## 6. Remaining dependencies (all panels)

- **Provider credentials** for live lead sources (Google Ads, Meta, IndiaMART, JustDial, WhatsApp) and for real SMS / WhatsApp / e-mail sends. Without them, sends are logged only.
- **Owner decisions:** AMC contract types (no type field exists); the 7 complaint categories to enter in the Super Admin list; whether to keep the two old coordinator browser suites.
- Items marked **Partially implemented** or **Missing** in each panel's compliance table.
