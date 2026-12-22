# Production / Project Team panel (spec 2.12): final completion report

- **Date:** 12 Dec 2026
- **Brief:** "TECHNOPAC CRM — Complete Production / Project Team Panel Implementation" (11 reference screens)
- **Status:** built and tested locally on isolated test servers with made-up data. **Not committed, pushed or deployed.** Some items wait for business data, another panel or a management decision (section 7).

Related documents:

- Manual testing guide: `docs/PRODUCTION_PANEL_MANUAL_TESTING_GUIDE_2026-12-12.md`
- Automated test evidence: `docs/PRODUCTION_PANEL_TEST_EVIDENCE_2026-12-12.md`
- Super Admin configuration: `docs/PRODUCTION_PANEL_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`
- IT monitoring: `docs/it-admin/PRODUCTION_MONITORING_REQUIREMENTS_2026-12-12.md`
- Screenshots and logs: `docs/evidence/production-panel-2026-12-12/`

## 1. What Production staff see now

After sign-in, a Production user lands on the **Production dashboard**. The address `/production` is the team's own sign-in address and stays in the browser bar. The navy sidebar has the brief's 11 items, in this order:

Dashboard · Production Orders · Job Cards · Material Requests · Work Orders / Planning · Production Stages · Quality Inspection · Dispatch Readiness · Reports · Notifications · Attendance

The dashboard has 10 cards. Each card is a count of real records, and clicking it opens the matching filtered list:

1. Total production orders
2. Waiting for release
3. Ready to start
4. In production
5. Waiting for materials
6. Delayed
7. Waiting for QC
8. Waiting for testing
9. Completed
10. Ready for dispatch

The cards for waiting for materials, delayed, waiting for QC and waiting for testing are **indicators**: an order can be in more than one of them. The dashboard says so in one line. The **Status summary** chart counts each order exactly once, in its main status.

Below the cards are:

- the status summary
- orders by current stage
- pending actions for the signed-in user
- deadlines in the next 14 days
- recent production orders

Filters: date range, machine category, project manager, status, priority and location.

The look is the shared navy, blue and white panel style. There are no emojis, no made-up figures and no prices, order values or payment terms anywhere in the panel. Every button calls a real server action.

**Opening a production order** shows one page with 9 tabs:

| Tab | What it holds |
|---|---|
| Overview | Release checks, completion submit / approve, machines with serial numbers and machine-level completion, location, project manager, target date |
| Stages | Stage flow with parallel stages, gates and weights |
| Job cards | Cards for this order; new job card |
| BOM & materials | BOM lines, versions, submit / approve, lock after work starts, "Request from Stores" |
| Design & technical | Drawings and their versions; approve or send back (named approvers only) |
| Quality & testing | Inspections from templates, failed items, rework, reinspection; machine tests and their approval |
| Issues | Production issues, blocking flag, owner, due date, escalation |
| Dispatch & handover | Packing, dispatch state, Accounts clearance (read-only), dispatch approval, handover to Service, handover pack |
| History | Every recorded action with who and when |

A **Full job workspace** link still opens the earlier detailed production job screen, so nothing that worked before was removed.

## 2. Existing functionality reused (no duplicates)

The panel adds screens and a thin `/v2` layer (`services/production-v2.js`, routes under `/api/production-panel/v2/*`) on top of what already existed:

- Production jobs, stages, tasks, BOM lines, inspections, tests, completion and documents (`services/production-panel.js`, `services/production-plan.js`).
- Order release, approvals, engineering freeze, advance gate and finance gate (`routes/orders.js`, `services/order-release.js`).
- Material Requests shared with Purchase / Stores (`services/material-requests.js`): one request record seen by both teams.
- Design requests and drawing versions (`services/design-requests.js`).
- Central attendance and central HR leave (approved leave is read for workload; nothing is copied).
- In-CRM notifications (bell).
- Super Admin Control Centre (`services/sa-console.js`, `public/js/sa-console-ui.js`).

No second stock ledger, BOM table, approval engine or machine register was added.

## 3. Changes made

**New files**

- `services/production-v2.js`: dashboard, lists, order detail, job card lifecycle, work orders, stages and issues, inspections and tests with templates, machine-level completion and serial numbers, dispatch state, handover to Service, 16 reports, notifications, settings, hourly reminder sweep.
- `public/js/prd-panel-ui.js` and `public/css/prd-panel.css`: the panel screens.
- `scripts/production-preview.js`: preview server on port 5072 with made-up data.
- `test/_production-seed.js`: made-up data put in place through the real API (shared by the preview and the browser test).
- `test/production-panel-v2-verification.js` (86 checks) and `test/production-panel-v2-browser.test.js` (44 checks).

**Changed files**

- `routes/production-panel.js`: `/v2/*` routes added; existing routes unchanged.
- `routes/orders.js`: `GET/POST /:id/dispatch-clearance`; the dispatch endpoint also applies the new dispatch rules.
- `services/order-release.js`: Accounts dispatch clearance (clear / hold / withdraw, reason required for hold and withdraw, audited).
- `services/design-requests.js`: Super Admin can name the designers and the technical approvers; nobody approves their own drawing.
- `services/production-panel.js`: BOM change guard after work starts, blocking issues stop dependent work, parallel stages.
- `services/production-plan.js`: completion blockers, inspection and test guards.
- `services/material-requests.js`: BOM guard (only the shortage is requested; Production never edits stock).
- `services/sa-console.js`, `public/js/sa-console-ui.js`: Production pages in the Control Centre (panel 2.12 now "implemented").
- `public/js/sh-nav-ui.js`: the Production sidebar (11 items).
- `public/index.html`: panel view, stylesheet and script (`prd-panel-ui.js?v=1.0.2`, `sh-nav-ui.js?v=2.8.2`, `sa-console-ui.js?v=1.7.4`).
- `server.js`: the hourly production sweep also runs the panel reminders.
- `test/sa-console-verification.js`: built-panel count 7 → 8.

**Defects found and fixed during testing**

1. Drawing versions were read with wrong column names, so the Design tab silently showed nothing. Fixed.
2. Changing an existing serial number did not ask for a reason. It now needs one (at least 5 characters) and is audited.
3. A machine completed before its serial number was entered could never be handed over. A serial can now be added to a completed machine. It is locked only after handover.
4. The job card list showed only the operation (for example "Welding") and hid the work title. It now shows both.
5. The panel rewrote the `/production` address to `/`, which fought the existing panel sign-in addresses. It now keeps `/production`.

## 4. Compliance matrix

Abbreviations:

- **V** = `test/production-panel-v2-verification.js` (server, 86 checks)
- **B** = `test/production-panel-v2-browser.test.js` (browser, 44 checks)
- **E** = screenshots in `docs/evidence/production-panel-2026-12-12/`

| Original requirement | Existing implementation | Missing functionality | Correction made | Test result | Evidence | Remaining dependency |
|---|---|---|---|---|---|---|
| §3 Sidebar, 11 items | Production menu had 3 items | 8 sections | New 11-item menu | Pass | B sidebar checks; E screens/prd-01 | None |
| §4 UI: navy / blue / white, no emojis, no hardcoded stats, no dead buttons | Mixed legacy screens | Consistent panel | Shared panel style; every figure from the server | Pass | B (emoji and price checks on every section); E | None |
| §5 Dashboard: 10 metrics, panels, filters | 9 cards on the legacy board | 10th card, filters, panels, overlap rule | New dashboard; indicator cards labelled as overlapping; status mix counts each order once | Pass | B (UI = API figures); V dashboard checks | None |
| §5 No prices | Legacy board had no prices | Check on new screens | No order value, payment or price in any `/v2` response or screen | Pass | V commercial-data checks; B price checks | None |
| §6 Release flow | Order approvals, freeze, advance and finance gates | Release view on the panel | Release checks shown on the order; release needs `production_release` A | Pass | V scenario A | None |
| §7 Machine-level jobs | One job per order | Per-machine units | Machines per order, machine-level completion | Pass | V scenario B (2-machine order) | None |
| §8 Design and drawings: named designer and approver, no self-approval | Design requests with versions | Named lists; self-approval guard | SA names designers and approvers; uploader cannot approve | Pass | V design checks | SA must name the people (business data) |
| §9 BOM: versions, approval, lock after start | BOM lines | Versions, approval, lock | BOM submit / approve (approval switchable), change blocked after work starts | Pass | V scenario C | BOM content comes from engineering (business data) |
| §10 Job cards: full lifecycle, reasons, no auto-complete by date | Simple tasks | Lifecycle and reasons | Assign → accept → start → pause / block / shortage → submit → verify / send back; reopen and cancel need reasons; never completes by date | Pass | V job card checks; B employee starts a card from the screen | None |
| §11 Material Requests shared with Purchase / Stores; shortage only; no stock edits by Production | Material requests | BOM-driven request | "Request from Stores" sends only the outstanding quantity; Stores decides from stock and sends the shortage to Purchase | Pass | V scenario C (12 from stock, 8 to Purchase); B MR detail | None |
| §12 Work orders: reschedule with reason, leave from central HR | Stage plan | Workload, conflicts, leave | Work orders per stage; date moves need a reason; approved leave blocks assignment | Pass | V work order and leave checks; B work orders | Leave must be approved in HR |
| §13 Stages: parallel, gates, weights | Fixed sequence | Parallel stages and weights | Parallel stages exempt from sequence; weights drive progress; gates kept | Pass | V stage checks | SA confirms weights (defaults given) |
| §14 Issues: blocking issues stop dependent work | Legacy issues list | Blocking rule | Blocking issue stops starting dependent job cards and stage moves until resolved | Pass | V scenario E; B stages screen | None |
| §15–§17 Quality: templates, separation of duties, rework, reinspection | Inspections | Templates, self-inspection guard, reinspection link | Templates per category; the person who built a machine cannot inspect it (switchable); failed items create rework; reinspection supersedes | Pass | V scenario D; B quality screens | Inspection items and tolerances (business data) |
| §18 Machine tests with approval | Tests | Approval by another person | Test recorded, approved by someone else; failed test needs retest | Pass | V test checks | Test parameters and expected values (business data) |
| §19 Completion and serial numbers | Completion approval | Serial rules | Serial per machine; serial required switchable; change needs a reason | Pass | V checks 64–66, 85 | None |
| §20–§22 Dispatch states, Accounts clearance, Production never verifies payment | Dispatch block on QC and documents | Clearance, approval, states | 7 states shown; Accounts clears or holds (reason); optional dispatch approval; Production cannot clear | Pass | V scenario F (checks 67–75) | Accounts panel has no button yet (API ready), see §7 |
| §23 Service handover: no duplicate machines; installation not from Production; warranty not started | Machines register | Handover | One machine record per serial; second handover refused; installation and warranty stay with Service | Pass | V checks 74–78 | None |
| §24 16 reports with export | Legacy reports | 16 reports, CSV | 16 reports from records; download needs the Export right | Pass | V check 80; B reports | None |
| §25 Notifications | Bell notices | Grouping, reminders | Grouped tabs; hourly reminders for due cards, pending inspections and tests, technical approvals, escalation | Pass (screens); reminders implemented but not tested | V checks 81–82; B notifications (hourly sweep not covered by an automated test) | No e-mail / WhatsApp by design |
| §26 Attendance | Central attendance | Menu entry | Sidebar link to the central screen | Pass | B attendance | None |
| §27–§30 Super Admin section with reasons | Generic Control Centre page | Production pages | 7 pages (overview, masters, workflow, quality, people, reminders, activity); every change needs a reason and is audited | Pass | V checks 83–84; B SA pages; E super-admin/ | None |
| §31 IT monitoring doc | None | Doc | Written | Done | `docs/it-admin/PRODUCTION_MONITORING_REQUIREMENTS_2026-12-12.md` | None |
| §32 Security and performance | requireAuth, rights | Panel scope | Production tier or SA only; module rights V/E/A/X enforced on the server; paged lists | Pass | V permission checks; B access check | None |
| §33 72 tests + regression | n/a | n/a | 86 server checks + 44 browser checks + regression | Pass | Test evidence doc | 1 older suite needs a test-data fix (§6) |
| §34 Screenshots: 16 screens × 5 widths | n/a | n/a | 80 width screenshots + 25 screen + 8 SA | Pass | E widths/, screens/, super-admin/ | None |
| §35 Scenarios A–F | n/a | n/a | Run through the real API | Pass | V tagged [A]–[F] | None |

## 5. Rules kept deliberately safe (brief §38)

Nothing in the list below was invented. Each item is either a setting with a safe default or a "pending" state:

- **Approval limits.**
- **Inspection items, test parameters and tolerances.** These are empty until the Super Admin enters templates. Inspectors then record items by hand.
- **BOM data.** It comes from the order's engineering, not from the CRM.
- **Dispatch rules.** "Accounts clears each dispatch" and "dispatch approval" are **off** until management switches them on.
- **"BOM approval required" and "serial number required for completion".** Both are **off** until switched on.
- **Separation of duties.** It is **on** by default: the person who built a machine cannot inspect it. The Super Admin can switch it off.

## 6. Test results (summary)

- **Server:** 86/86.
- **Browser:** 44/44. This covers 16 screens at 1280, 1366, 1440, 1600 and 1920 wide with no sideways scrolling, and no console errors or failed calls.
- **Regression:** 25 related suites green (see the test evidence document). Two older suites failed once under parallel load and passed when re-run alone. One old browser check was updated for the new 11-item menu.
- **One older suite needs a fix to its test data.** `production-advance-gate-verification.js` fails 3 checks: a Finance rule added earlier means a payment can only be reported once a company bank account exists, and that test creates none. This is not caused by the Production work and was left unchanged.

## 7. Readiness

**Implemented and tested:** everything in the compliance matrix marked Pass.

**Implemented but not tested:** the hourly reminder sweep (job cards due, inspections and tests waiting, technical approvals, issue escalation). It runs without error in the server, but no automated test checks the reminders it sends.

**Blocked by another panel:**

- The Accounts panel needs a button for "Clear for dispatch" / "Commercial hold". The server action exists (`POST /api/orders/:id/dispatch-clearance`, Accounts only) and is tested. Until the button is added, keep "Accounts clears each dispatch" switched off.

**Blocked by missing business data:** the panel works without these items, but they need real data:

- inspection and test templates (items, expected values, tolerances)
- masters (locations, categories, operations, workstations)
- named designers, technical approvers, inspectors and testers
- stage weights

**Blocked by management approval or external configuration:**

- Switching on the dispatch clearance, dispatch approval, BOM approval and serial-required rules.
- Confirming separation of duties stays on.
- Giving the dispatch approver the `dispatch_installation` A right.
- Commit and deploy (not done; awaiting approval).

**Not done by design:** no e-mail, WhatsApp or SMS from this panel (in-CRM notices only); no PPT or training material.
