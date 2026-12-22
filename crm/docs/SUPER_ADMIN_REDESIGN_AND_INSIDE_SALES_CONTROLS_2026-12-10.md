# Super Admin Control Centre and Inside Sales administration — 10 Dec 2026

Status: built and tested locally. **Not committed, not pushed, not deployed.** Only one of the 18 panels (2.7 Inside Sales) has its own administration workspace; the other 17 show their real status (section 14).

---

## 1. Summary

- The old Super Admin menu (grouped list of ~26 work items, Setup page with ~25 side tabs) is **no longer the active interface**. The Super Admin now signs in to the **Control Centre**.
- Permanent left sidebar (same on every Control Centre page): **Overview, Panel Control, Employees & Roles, Approval Matrix, Notifications, Integrations, Audit Logs, System Settings**, plus a folded **Work screens** group (Decisions waiting, Business dashboard, Enquiries, Quotations, Orders, Payments, Reports, …) so daily work screens are still one click away.
- **Panel Control** has a searchable drop-down of the **18 real panels** (IDs and names from the existing panel catalogue, grouped by department), shows the selected panel clearly and remembers it while you move around.
- Each panel gets its **own sidebar**. Settings from different panels never share a page.
- **2.7 Inside Sales** has a complete 12-section administration workspace, wired to the same APIs and services the Inside Sales employee panel (Enquiry Desk) already uses.
- Every change made in the Control Centre **requires a reason**; the server rejects a Control Centre change without one and records actor, previous value, new value, reason, time and source ("Super Admin Control Centre") in the existing audit log.
- No backend route, record, role right, approval workflow, audit history or integration was removed.

## 2. What was replaced and what was kept

| Old | Now |
|---|---|
| Super Admin landing: Control Tower ("SA Today") | Landing: Control Centre Overview. The Control Tower is still available as Work screens → Business dashboard; the approvals queue as Work screens → Decisions waiting |
| Grouped Super Admin menu in `sh-nav-ui.js` (`GROUPS.super_admin`) | Removed; `sh-nav-ui.js` hands the Super Admin's sidebar to `sa-console-ui.js` |
| Setup page with ~25 tabs | Each existing editor is **moved, unchanged, into the page where it belongs** (see table below). The editors keep their own code and endpoints |
| Users screen + separate audit trail list | Employees & Roles → Employee directory (same Users screen); audit trail → Audit Logs page (same `/api/admin/audit-logs`, filters, CSV) |
| Header gear → Setup | Header gear → System Settings |

Where each old Setup editor now lives:

| Old Setup tab | New place |
|---|---|
| Users & role rights | Employees & Roles → Roles & permissions |
| Panel-wise controls | Employees & Roles → Feature access by panel |
| Discounts and price list | Approval Matrix → Discount policies & price list |
| Staff notifications / Customer reminders | Notifications (two tabs) |
| Gateways (e-mail, WhatsApp, IMAP, webhooks) | Integrations → Connection settings |
| Branches, Letterhead, Customer messages, Security, Data & backups, Attachments, Geofence | System Settings (tabs); Maintenance jobs button |
| Sales rules, Lead scoring, Incentives | Panel Control → 2.6 Sales Engineer → Existing settings |
| Service complaint SLA | Panel Control → 2.8 Service Manager → Existing settings |
| Operations rules | Panel Control → 2.5 / 2.12 / 2.13 / 2.16 / 2.18 → Existing settings |
| Lead SLA (default response time, first-contact SLA, sources) | Panel Control → 2.7 Inside Sales → First Contact SLA and Sources & Integrations (all three settings, same endpoints) |
| Setup home | Not needed (the sidebar replaces it) |

## 3. Architecture (how future panels are added)

- **Registry** — `services/sa-console.js` builds the panel list from the existing `PANEL_CATALOG` (2-1 … 2-18) plus, per panel: roles, assigned/active employees, feature-permission connections, the employee screen it opens, and its **administration status** (`implemented`, `common`, `not_built`). Nothing is hard-coded as "done".
- **Workspaces** — `PANEL_WORKSPACES` lists each panel's sidebar sections. A panel without a workspace gets two generic, data-driven pages: **Status** and **Feature access (existing)**.
- **Adding a panel's administration later**: add its sections to `PANEL_WORKSPACES`, add read endpoints in `routes/sa-console.js`, and add one page function per section in `sa-console-ui.js` (like `IS.*`). The shell, picker, sidebar, reason capture and audit do not change.
- **API** — `routes/sa-console.js`, Super Admin only, **read-only (GET)**. All changes go through the existing write endpoints (settings, users, notifications, locations, enquiry desk), so the employee panels and the Control Centre share one source of truth.
- **Reason and source** — `services/change-context.js` (middleware). A write sent with `X-Change-Source: control-centre` must carry `X-Change-Reason` (5–500 characters) or it is refused with 400. The reason and source travel with the request and `audit()` (`routes/audit-log.js`) adds them to the audit entry, so every existing endpoint records them without being rewritten.
- **Front end** — `public/js/sa-console-ui.js` + `public/css/sa-console.css` (classes prefixed `scc-`). Existing editors are moved into the Control Centre with a placeholder and put back when you leave, so their own scripts keep working.

## 4. Common sidebar pages

| Page | What it shows / does | Data source |
|---|---|---|
| Overview | Employees (active / inactive), CRM panels and how many have administration, decisions waiting, integrations needing attention; important alerts (unassigned enquiries, overdue first contacts, failed captures, decisions waiting) — each opens the matching list; integration health; recent system activity | `/api/sa-console/overview` (live counts) |
| Employees & Roles | Employee directory (the existing Users screen: add, edit, activate/deactivate, view as), Roles & permissions (existing role matrix), Feature access by panel (existing panel-wise editor) | existing RBAC APIs |
| Approval Matrix | Who approves what, per role and module, built from the existing role matrix and approval rules (no second approval engine); Discount policies & price list tab = existing editor | `/api/sa-console/approval-matrix` |
| Notifications | Staff notifications (existing editor) and Customer reminders (existing editor) | existing settings |
| Integrations | Each connection: set up or not, open failures, last failure. A configured connection is shown as **"Set up — not verified"**; nothing is labelled "Live". Secrets are never sent to the browser. Connection settings tab = existing gateways editor | `/api/sa-console/integrations` |
| Audit Logs | When, who, action, panel, record, previous value, new value, reason, source; search, action and date filters; CSV download of the same filter | `/api/admin/audit-logs` |
| System Settings | Company-wide settings only (branches, quotation/PI format, customer messages, security, data & backups, attachments, geofence) + Maintenance jobs | existing editors |

## 5. Panel Control

- Searchable picker (type part of a name, number or department; arrow keys and Enter work; Escape closes). Shows number, name and an administration badge: **Administration built**, **Managed by the common sidebar** (2.1) or **Not built yet**.
- The selected panel and section are remembered (browser storage) while moving between pages.
- Inside the panel: a panel-specific sidebar (becomes a sideways strip on a phone, with the open section scrolled into view).

## 6. Inside Sales (2.7) administration — 12 sections

| # | Section | What the Super Admin sees and controls | Saves through |
|---|---|---|---|
| 1 | Dashboard | Filters (date, source, state, city, status). 11 cards: total, new today, automatically assigned, waiting for assignment, needs attention, first contact overdue, failed captures, pending location verification, possible duplicates, service complaints, AMC requests. Each card opens the matching Enquiry Desk queue with the filters applied. Assignment, SLA and exception summaries | read only (`inside-sales-analytics`, `enquiry-desk`) |
| 2 | Employee & Access | The Inside Sales employee(s) (one today; no Inside Sales Manager role), add / edit account, role matrix rights, server-checked allowed / not-allowed actions, account and role-right history | existing Users modal and role matrix |
| 3 | Enquiry Workflow | Flow steps, required fields, missing-details working hours and days (editable), duplicate rules and review counts, location rules, invalid-enquiry reasons (always need a reason, reversible), permitted status changes (from the live server rule) | `PUT /settings/lead-details` |
| 4 | Location & Coverage | States, verified cities, spelling variations, PINs, location updates waiting for review; each Sales Engineer's coverage (All Cities only within the verified list), products and open enquiries → Edit coverage; add a city/alias/PIN from a named source → review queue → approve / reject. Original customer location is always kept | `POST /admin/locations/import-queue`, `…/:id/review`, Users modal |
| 5 | Engineer Assignment Rules | The order the service uses: **lowest open workload → fewest pending calls → least recently assigned**; who is eligible (state, city, product, active, available — no GPS, no distance); no workload cap (the optional cap was removed on 10 Dec 2026, see section 16); "Try it" preview (assigns nothing); eligible engineers and live workload; waiting enquiries with the reason; open assignment exceptions; latest assignment history (15 shown, "Show all") | `PATCH /settings/assignment-rules` |
| 6 | First Contact SLA | States plainly: **elapsed time (24 × 7); working-hours calendars are not connected**. Monitor on/off, deadline override, reminder minutes, escalation roles; 30-day performance by engineer; reminder, escalation and timer history | `PUT /settings/lead-first-contact-sla` |
| 7 | Sources & Integrations | 12 source groups with set-up status (never "Live"), last enquiry, last failure, open/retrying/recovered failures, field mapping; source list (on/off, response time), add a source, company-wide default response time | `PUT /settings/enquiry-sources`, `PATCH /settings/default-lead-sla` |
| 8 | Service & AMC Routing | Service complaints and AMC requests counted separately; current service routing rules; link to the separate Service / AMC desks (the two workflows stay separate) | read only |
| 9 | Exception Management | Counts and links into the existing queues (unassigned, failed captures, location verification, duplicates, missing details, assignment exceptions, invalid) | read only (`enquiry-desk`) |
| 10 | Notifications | Each Inside Sales alert type with on/off (switches the real notification for everyone), the daily summary schedule and recipients, its history | `PUT /notifications/settings`, `PUT /enquiry-desk/daily-summary/settings` |
| 11 | Reports & Export | Existing Inside Sales reports, **CSV only** (no PDF/Excel) | existing report endpoints |
| 12 | Activity & Audit History | Inside Sales changes grouped by type (coverage, assignment rule, SLA, notification, location, source/integration, invalid enquiry, customer-detail correction, manual reassignment, enquiry downloads), with previous / new value, reason and source | `/api/sa-console/panels/2-7/activity` |

## 7. How the controls govern the real employee panel

The Control Centre writes to the **same settings and records the Inside Sales employee panel reads**. The verification suite proves this end to end on a disposable database:

- Removing a Sales Engineer's coverage removes them from the eligible list (the same eligibility check the real assignment uses).
- The first-contact SLA saved in the Control Centre is the configuration the SLA service reads.
- Switching an Inside Sales alert off stops its delivery.
- Switching a source off changes the live source list (the New Enquiry form shows it disabled — checked in `super-admin-2-1-browser`); adding one adds it.
- Approving a location row makes the city usable for assignment; a pending row is not used.
- The role boundaries are checked by the server: Inside Sales cannot change its own notification schedule or Sales Engineer coverage (403); a State Head cannot change an Inside Sales employee (403, fix in section 9).

## 8. Reasons and audit

- Every save from a Control Centre form asks "Why are you making this change?" (5–500 characters). Cancel = nothing saved.
- Existing editors embedded in the Control Centre are covered too: their writes are intercepted and the reason is asked once per action (one Save that sends several requests asks once). Editors that already have their own "Audit reason" box (permission matrix, feature access) reuse that reason instead of asking twice.
- The server enforces it: a Control Centre write without a reason → 400, nothing saved.
- Audit entries carry `reason` and `change_source: "Super Admin Control Centre"` in addition to the existing previous / new values.

## 9. Security and role boundaries

- **Fixed (existing bug):** `PATCH /api/auth/users/state-team/:id` let a State Head re-tier an Inside Sales employee in their own state (for example into a Sales Engineer). It now accepts only Sales Engineers, Service Engineers, Branch Heads and Sales Managers (403 otherwise). The State Head therefore cannot manage Inside Sales.
- All `/api/sa-console/*` endpoints are Super Admin only (other roles 403) and read-only.
- Integration secrets are never returned; only "set up / not set up".

## 10. Problems found and fixed during this work

| Problem | Effect | Fix |
|---|---|---|
| Phone-menu helper (`sa-mobile-menu.js`) re-ran its setup on every class change when the menu had none of its "primary" items | **The Super Admin page froze** right after sign-in (found by screenshot testing) | Primary items now point at the Control Centre menu, and setup only re-runs while a primary item is unmarked (no loop possible) |
| Console CSS prefix `sac-` was already used by the Customers screen (`sa-customers.css`) | Card numbers rendered at 12 px; styles bled both ways | All console classes renamed to `scc-` |
| Manual (re)assignment from the desk | The manager's required reason was replaced by "Lowest workload…" in assignment history | `routes/leads.js` now passes the reason as the history detail |
| Inside Sales activity listed every download in the company | Accounts' Tally checks appeared as Inside Sales activity | Only enquiry downloads (`enquiries_leads`) are listed |
| Audit Logs labelled all downloads "Inside Sales" | Wrong panel column | Downloads now map to their module's panel; sign-ins show "Sign-in" |
| Assignment history unbounded | Page ~7,000 px tall, raw codes like `sla_breach` | 15 rows + "Show all"; plain labels ("Moved: first contact overdue") |
| Old Lead SLA editor not placed | "Default response time" and "add a source" unreachable | Both added to 2.7 Sources & Integrations (same endpoints) |
| Phone: menu items squashed; old rail buttons showing under the open menu; picker search had a double border | Layout | Phone rules for the new menu; rail hidden while the menu is open; picker input fixed |

## 11. Files

New:
- `services/change-context.js` — reason / source middleware
- `services/sa-console.js` — registry and read-only aggregation for all pages
- `routes/sa-console.js` — Super Admin GET endpoints
- `public/js/sa-console-ui.js`, `public/css/sa-console.css` — the Control Centre
- `test/sa-console-verification.js` (`npm run test:sa-console`)
- `docs/super-admin-redesign-2026-12-10/` — screenshots

Changed:
- `server.js` — mounts the middleware and `/api/sa-console`
- `routes/audit-log.js` — adds reason / source to audit details
- `routes/auth.js` — State Head boundary fix
- `routes/leads.js` — exports the status rule; manual-assignment reason fix
- `routes/settings.js` — exports `getEnquirySources`
- `public/js/app.js` — `api()` accepts extra headers; Super Admin lands on the Control Centre
- `public/js/sh-nav-ui.js` — old Super Admin menu removed; hands over to the Control Centre
- `public/js/desk-ui.js` — `deskOpenQueue()` so cards open the filtered queue
- `public/js/sa-mobile-menu.js` — loop fix and new primary items
- `public/index.html` — Control Centre view, rail button, CSS/JS includes, `?v=` bumps (app.js 2.11.39, sh-nav-ui.js 2.5.0, desk-ui.js 1.3.1, sa-mobile-menu.js 1.1.3, sa-console.css 1.0.4, sa-console-ui.js 1.0.8)
- `package.json` — `test:sa-console`
- `scripts/agent/crawl.js` — reads the Control Centre menu and visits the Inside Sales sections (agent tool only)
- Tests updated for the new Super Admin navigation (section 12)

Nothing was written to `db/technopac.db`. The owner's servers (ports 4000 / 5000) were not stopped or restarted by me; the nodemon dev server reloads backend files on its own.

## 12. Test results

All suites run one at a time on isolated, disposable databases. Exact output lines:

**New suite**

| Suite | Result |
|---|---|
| `test/sa-console-verification.js` (`npm run test:sa-console`) | TOTAL: 40, PASSED: 40, FAILED: 0 |

**Inside Sales (Batches 1–5) and boundaries**

| Suite | Result |
|---|---|
| inside-sales-desk-verification | TOTAL: 11, PASSED: 11, FAILED: 0 |
| inside-sales-exception-workflow-verification | first run 28 / 29 (manual-reassignment reason lost, a real bug), after the fix TOTAL: 29, PASSED: 29, FAILED: 0 |
| inside-sales-location-corrections-verification | TOTAL: 50, PASSED: 50, FAILED: 0 |
| inside-sales-batch4-verification | TOTAL: 23, PASSED: 23, FAILED: 0 |
| sales-engineer-coverage-verification | TOTAL: 19, PASSED: 19, FAILED: 0 |
| state-head-scope-verification | TOTAL: 8, PASSED: 8, FAILED: 0 |
| state-head-supervision-verification | TOTAL: 25, PASSED: 25, FAILED: 0 |
| routing-verification | 18 PASS lines, 0 FAIL, exit 0 (this suite prints no total line) |
| role-access-verification | **Crashes during its own setup**, before any check runs (`NOT NULL constraint failed: orders.lead_id`). Cause: its seeded Sales Engineer has no verified coverage, so the coverage rule from the Inside Sales batches rejects that engineer's enquiry. This failure was already there and is not caused by this work (section 15, item 6) |

**Super Admin / RBAC / audit (API)**

| Suite | Result |
|---|---|
| admin-control-centre-verification | 27 passed, 0 failed |
| admin-control-tower-verification | 54 / 54 |
| super-admin-2-1-verification | 35 / 35 |
| permission-matrix-enforcement-verification | 25 / 25 |
| mnc-super-admin-verification | 90 / 90 |

**Browser suites (headless Chrome) that use Super Admin screens**

| Suite | Result |
|---|---|
| super-admin-2-1-browser | 20 / 20 (after the test update; before: 4 / 5, timed out on the new reason dialog) |
| super-admin-panel-browser | 23 / 23 (after update) |
| super-admin-analytics-browser | 15 / 15 |
| super-admin-decide-inline-browser | 7 / 7 (after update) |
| super-admin-quote-list-browser | 7 / 7 (after update) |
| permission-matrix-editor-browser | 9 / 9 |
| amc-coordinator-browser | 16 / 16 (after update) |
| dealer-admin-browser | 14 / 14 (after update) |
| finance-browser | 11 / 11 (after update) |
| hr-browser | 12 / 12 (after update) |
| service-coordinator-browser | 15 / 15 (after update) |
| service-manager-browser | 13 / 13 (after update) |
| se-quick-quote-browser | 57 / 57 (after update) |
| discount-policy-settings-browser | 11 / 11 |
| marketing-panels-browser | 41 / 41 |
| production-panel-browser | 35 / 35 |
| recommend-not-approve-browser | 7 / 7 |
| security-signin-browser | 12 / 12 |
| sales-rules-editors-browser | first run 6 / 7 ("CRM loaded" timeout); rerun 9 / 9. Flaky start-up, no product change made |
| sales-manager-browser | **5 / 6. Fails.** The Sales Manager's manual reassignment is refused because the test's second Sales Engineer has no verified coverage (`lead-assignment.target()`). This was already failing, has the same cause as role-access, and is not caused by this work |

**Screen crawl** (`scripts/agent/crawl.js`, every menu item plus all 12 Inside Sales sections and one generic panel; looks for error messages and content running past the screen edge):

| Run | Result |
|---|---|
| superadmin @1440px | 38 screens, 0 with problems |
| superadmin @390px | 38 screens, 0 with problems |
| statehead @1440px | 27 screens, 0 with problems |
| insidesales @1440px | 16 screens, 0 with problems |

The crawler only knew the old menu, so it first reported "0 screens" for the Super Admin. It was taught the Control Centre menu (see section 11).

The crawl and screenshots ran against a preview server that started before the last two backend edits (manual-reassignment reason, Inside Sales download filter). Both edits are covered by the API suites above.


**Tests changed because they expected the old Super Admin interface** (each change carries a dated comment citing this brief; no assertion was removed or loosened):

| Suite | Old expectation | Now |
|---|---|---|
| `super-admin-2-1-browser` | Saves from Setup without a reason | Answers the reason dialog like a user; **added** a check that the reason reaches the audit log |
| `super-admin-panel-browser` | Users menu item + old audit list; Setup → Panel-wise controls | Audit Logs page (same total, escaping, action filter and filtered-CSV checks); Employees & Roles → Feature access by panel |
| `super-admin-decide-inline-browser` | Landed on the Control Tower | Opens Work screens → Business dashboard first |
| `super-admin-quote-list-browser` | Old Quotations menu item | Work screens → Quotations |
| `se-quick-quote-browser` | Edited the price list without a reason | Answers the reason dialog (the price list is now under Approval Matrix → Discount policies & price list) |
| `amc-coordinator-browser`, `finance-browser`, `hr-browser`, `dealer-admin-browser`, `service-coordinator-browser`, `service-manager-browser` | Old per-panel menu items | Panel Control → that panel → "Open the panel's own screen" |

## 13. Screenshots (visual check)

Taken with headless Chrome against the preview server (a read-only copy of the database, port 5057), signed in as the test Super Admin. Desktop 1440 px, phone 390 px.

| File | Shows |
|---|---|
| `docs/super-admin-redesign-2026-12-10/desktop/overview.png` | Overview |
| `…/desktop/is-dashboard.png` | Panel Control → 2.7 Inside Sales → Dashboard (11 cards) |
| `…/desktop/picker-open.png` | Panel picker open, searching "pro" |
| `…/desktop/is-assignment.png` | Engineer Assignment Rules |
| `…/desktop/is-sla.png` | First Contact SLA |
| `…/desktop/panel-2-15-hr-status.png` | A panel without administration (2.15 HR) — real status |
| `…/desktop/audit.png` | Audit Logs |
| `…/desktop/employees.png` | Employees & Roles → directory |
| `…/phone/phone-menu.png` | Phone: full menu open |
| `…/phone/is-sla.png` | Phone: First Contact SLA with the section strip |

Not visually checked: every embedded old editor inside every tab (they are unchanged code; their own browser suites pass), and tablet widths.

## 14. Status of the other 17 panels

Live figures from the preview copy on 10 Dec 2026. "Not built yet" means no dedicated administration workspace in the Control Centre; the panel's employee screens themselves are unchanged and still work.

| Panel | Admin status in Control Centre | Employees (active / assigned) | What the Super Admin can already do |
|---|---|---|---|
| 2.1 Super Admin | Managed by the common sidebar | 4 / 4 | All common pages |
| 2.2 CRM / IT Administrator | Not built yet | 1 / 1 | Status, feature access, open IT Admin screen |
| 2.3 State Head | Not built yet | 2 / 2 | Status, feature access, open screen |
| 2.4 Branch / Regional Head | Not built yet | 10 / 10 | Status, feature access, open screen |
| 2.5 Sales Manager | Not built yet | 1 / 1 | + existing Operations rules editor |
| 2.6 Sales Engineer | Not built yet | 20 / 21 | + existing Sales rules, Lead scoring, Incentives editors |
| 2.8 Service Manager | Not built yet | 1 / 1 | + existing Service complaint SLA editor |
| 2.9 Service Engineer | Not built yet | 6 / 6 | Status, feature access, open screen |
| 2.10 Support / Service Coordinator | Not built yet | 1 / 1 | Status, feature access, open screen |
| 2.11 AMC Coordinator | Not built yet | 1 / 1 | Status, feature access, open screen |
| 2.12 Production / Project Team | Not built yet | 3 / 3 | + existing Operations rules editor |
| 2.13 Purchase / Stores / Spare Parts | Not built yet | 2 / 2 | + existing Operations rules editor |
| 2.14 Accounts / Finance | Not built yet | 2 / 2 | Status, feature access, open screen |
| 2.15 HR / Attendance Administrator | Not built yet | 2 / 2 | Status, feature access, open screen |
| 2.16 Digital Marketing Manager | Not built yet | 1 / 1 | + existing Operations rules editor |
| 2.17 Digital Marketing Executive | Not built yet | 1 / 1 | Status, feature access, open screen |
| 2.18 Dealer / Distributor | Not built yet | 1 / 1 | + existing Operations rules editor |

**Not all 18 panels are done. Only 2.7 Inside Sales has a full administration workspace.**

## 15. Known gaps, decisions for the owner, and manual tests

Gaps (not fixed here):
1. First-contact SLA counts **elapsed time**; a working-hours calendar is not connected (shown on the page).
2. Notification type `lead_assignment_exception` is created by the assignment service but is missing from the notification catalogue, so it has no on/off switch. Location-verification alerts have no switch either.
3. No integration is shown as working: delivery for e-mail, WhatsApp, IMAP and the lead webhooks has not been verified with real providers.
4. Table `super_admin_notification_configs` (written by `routes/admin.js`) is not read anywhere; the Control Centre does not use it.
5. ~~Tally status check audited as "report downloaded" on every Super Admin sign-in.~~ **Fixed in the follow-up (section 16).**
6. ~~`test/role-access-verification.js` crashes during its own setup.~~ **Fixed in the follow-up (section 16):** the test seed now gives its engineers verified coverage and a check-in.
7. ~~Lead creation returns the generic "The request could not be processed" for that coverage error.~~ **Fixed in the follow-up (section 16).**
8. ~~The optional pending-call cap still exists.~~ **Removed in the follow-up (section 16).**
9. ~~The Sales Manager's own "overload" limit (`overload_max`, default 25) is a separate setting.~~ **Removed on 11 Dec (owner decision).** The Sales Manager's assign methods now use the workload rule (lowest open, then least recently assigned) with no cap. See `INSIDE_SALES_FINAL_ACCEPTANCE_AND_REGRESSION_2026-12-11.md`.

Manual test steps (preview or dev server, as the Super Admin):
1. Sign in → you land on **Control Centre → Overview**. Click each card / alert; each opens its list.
2. Panel Control → open the picker → type "sales" → choose **2.7 Inside Sales** → the 12-section sidebar appears; move to Overview and back — 2.7 is still selected.
3. Inside Sales → Location & Coverage → Edit coverage of a test Sales Engineer → remove a state → Engineer Assignment Rules → "Try it" with that state → the engineer is no longer eligible.
4. First Contact SLA → change reminder minutes → Save → enter a reason → Audit Logs shows previous / new value and your reason, source "Super Admin Control Centre". Try Cancel on the reason dialog → nothing saved.
5. Sources & Integrations → switch a source off → open New Enquiry → the source is shown disabled.
6. Notifications (2.7) → switch "New enquiry" off → create a test enquiry → no new-enquiry bell for staff.
7. Pick 2.12 Production → Status shows "Not built yet", real employee count, "Open the panel's own screen" opens the Production board.
8. Phone (≈390 px): bottom bar shows Overview, Panel Control, Employees, Audit Logs and Menu; Menu opens the full list; choosing an item closes it.
9. Sign in as a State Head → try to edit the Inside Sales employee (state team) → refused.

## 16. Follow-up results (10–11 Dec 2026)

Details: `docs/INSIDE_SALES_FINAL_ACCEPTANCE_2026-12-10.md`.

- **Removed:** the optional pending-call cap (no workload cap anywhere in Inside Sales assignment).
- **Tally status check:** no longer audited as "report downloaded" (`requireExportPermission(module, { audit: false })` on `/api/export/tally/status`).
- **Test setup fixed** in role-access-verification and sales-manager-browser (verified coverage + check-in for their engineers; nothing weakened).
- **Lead creation coverage error** now shows a plain message (gap 7).
- **Assign dialog** now gives the real reason when there is no suggestion: unverified city, nobody covers the city, or covering engineers are not checked in.
- **Super Admin dashboard** "Location pending" now counts the period only, matching the cards.
- **Activity & Audit:** sign-ins are listed as "Sign-in and session", and before/after values are shown in plain words instead of raw JSON.
- **State Head bulk reassignment** no longer returns a 500 after saving (High).
- **Final run:** 64 suites in the main run, 61 passed. Then:
  - lead-assignment-concurrency passed 22/22 when rerun on its own;
  - team-status fails only between 00:00 and about 05:00 IST (a timing issue in the test);
  - super-admin-capability-probe fails on the Sales Opportunity panel, which another agent is building (resolved 11 Dec, see 16.1);
  - two dealer suites wait for an owner decision on dealer-rep routing (resolved 11 Dec, see 16.1).
- **Single combined user guide** (employee guide, Super Admin controls, management integration needs): `docs/inside-sales-guide-2026-12-10/`.

### 16.1 Owner decisions applied on 11 Dec 2026

- **Inside Sales does not call.** The last paths are closed:
  - a call outcome or callback while recording an enquiry;
  - a stage change, which stamped the first contact;
  - the "Telecaller" label and the missed-call wording.
- **Dealer enquiries:**
  - the dealer's own Sales Engineer goes first, only when eligible and checked in;
  - otherwise the normal rule picks someone;
  - if nobody is eligible, the enquiry waits unassigned with a reason;
  - the rep is told who has it.
- **Sales Manager 25 limit removed.**
- **Failed captures without a verified state** go to a central queue for all Inside Sales:
  - minimal details only;
  - "Verify location" needs a reason and is audited;
  - after verification the capture is assigned by the normal rule.
- **The capability probe** now *asserts* that the Super Admin is refused inside the Sales Opportunity employee workspace (403). The Super Admin was given no employee-panel access.

Full results: `INSIDE_SALES_FINAL_ACCEPTANCE_AND_REGRESSION_2026-12-11.md`.
