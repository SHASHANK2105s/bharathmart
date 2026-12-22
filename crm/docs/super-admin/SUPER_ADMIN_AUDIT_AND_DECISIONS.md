# Super Admin Panel - Audit against "User Access, Role Permissions, Discount Approval & Workflow Requirements"

Date: 22 Oct 2026. Baseline: working tree after the Copilot changes (treated as baseline, not reverted).
Method: (1) every Super Admin screen opened in headless Chrome as Super Admin (isolated database);
(2) an executable acceptance suite, `test/super-admin-requirements-verification.js`, one check per requirement,
run against the real API; (3) the full regression (128 suites); (4) code review of each gap.

## 1. What already meets the document (verified)

| Section | Requirement | Evidence |
| --- | --- | --- |
| 1, 4, 9 | Four levels (role, data scope, action permissions, approval authority); 21 modules x 21 roles matrix editable from Setup without code | acceptance suite: matrix change takes effect immediately (dealer view removed -> 403) |
| 2.1 | Company-wide visibility (users, leads of every state, orders, AMC, service, dealers, overview, system health) | acceptance suite |
| 2.1 | Purchase cost and margin visible to Super Admin only | acceptance suite + rbac-discount |
| 2.1 / 5 | Create, edit, suspend, deactivate, reactivate users; unique login and employee ID; forced password change; last Super Admin protected | acceptance suite |
| 2.1 | Matrix changes audited with before / after | acceptance suite |
| 2.1 | Super Admin approval above all configured limits needs a written reason | acceptance suite (Copilot change) |
| 2.2 | CRM Administrator: no Super Admin creation, no self-escalation, no commercial permissions, no margins, no full audit trail | acceptance suite |
| 3.1 | Discount rules by role, employee, branch/state, product category, transaction type, next / further / final authority, effective date, status, minimum margin, high value | schema + Setup screen |
| 3.3-3.5 | Routing to the lowest capable authority, approve / approve lower / reject / clarify / escalate, reminders, escalation, re-approval, history, notifications | existing suites (rbac-discount, approve-lower-revision, approval-notify, approval-reminder-escalation) |
| 5 | Account fields: employee ID, role, department, branch/state, reporting manager, data scope, product access, per-user action permissions, discount authority, financial limit, mobile access, export permission, MFA required, status, delegation | users table + middleware enforcement (mobile, MFA, export, overrides, suspension) |
| 6.2 | Order release needs verified advance (P16/P17 D-E) | production-advance-gate suite |
| 7.5 | No permanent deletion of leads, customers, orders by ordinary users | no such routes exist |
| 7.7 | Suspension / deactivation ends the open session immediately | acceptance suite |
| 8 | Super Admin Control Tower (all-India pipeline, SLA, workforce, Stage 6A, AMC, branch matrix) | UI audit screenshot |

## 2. Gaps found (to fix)

| ID | Section | Gap | Severity |
| --- | --- | --- | --- |
| G1 | 4, 9 | The matrix is not consulted for Accounts & payments, HR & attendance, Dashboards & reports (changing those cells has no effect) | High |
| G2 | 3.1, 3.2 | Discount rules accept unknown roles, non-numeric % (saved as 0), a next authority with a lower limit than the user, non-existent employees, invalid dates, and duplicate active rules for the same scope | High |
| G3 | 7.9, 2.1 | Audit trail: last 100 rows only, no filters (person, action, record, date), no paging, no export | High |
| G4 | 2.1 | Header shows "Rajesh Kumar / Sales Engineer" for every non-Sales-Engineer user (Super Admin included) | Medium (visible) |
| G5 | 2.1 | Changes to financial limit, per-user permissions, export, MFA, mobile access, reporting manager, branch are audited only as a generic "updated" without before / after | Medium - in routes/auth.js (needs approval to change) |

## 3. Regressions introduced by the recent (Copilot) changes - decisions

Full regression before those changes: 126 / 128. After: 113 / 128. Causes and decisions (all reversible; the matrix is editable from Setup):

| ID | Symptom | Decision | Basis |
| --- | --- | --- | --- |
| S1 | Order confirmation now needs order-management "A"; Branch Head, Sales Manager and Production get 403 | Default matrix: Branch Head gains order-management "A". Production and Sales Manager do not confirm; tests that used them switch to an authorised role (assertions unchanged) | 6.2 (confirmation is a commercial check before production), 2.4, 2.12 ("view confirmed orders") |
| S2 | A quotation becomes "Sent" only when a provider confirms delivery; with no provider configured nothing can ever be sent, accepted or won | Keep "no false delivery". Add an explicit "Shared manually" action (channel, note, who, when; labelled as manual, not system delivery) that moves the quotation to Sent | 3.3 step 6, 7.9; small-team setup without providers |
| S3 | Reopening a frozen engineering approval requires production-QC "E", which no management tier has (only Super Admin can reopen) | Gate on technical-data "A" (management tiers have it; Production stays refused as before) | 6.1 |
| S4 | Reading the price list now needs product-master "V" and price/margin "V"; the CRM Administrator gets 403 for the whole list | Reading needs product-master "V"; cost and margin stay masked for anyone without confidential-margin rights | 2.2 (restriction is on margins), 7.3 |
| S5 | Purchase / Stores can no longer record dispatch | Keep refused: the document gives Purchase / Stores no dispatch duty; the sprint1 assertion follows the document (old value kept as a comment) | 2.13, 4 |
| S6 | Integration settings return 400 in the credential-free suite | Correct hardening (credentials are not stored without the server encryption key). Fixture: give that suite a test key | 7.10 |
| S7 | super-admin-comprehensive expects 12 background workers | Expected 15 (verified list), old value kept as a comment | P18 item 3 |

## 4. Security finding: stored cross-site scripting (fixed)

A browser sweep (`test/xss-sweep-browser.test.js`) planted script payloads in a public enquiry's name, company, city
and product and in a staff name, then opened every screen as Super Admin, Branch Head and Sales Engineer.
**Before the fix the payload ran for all three roles as soon as the CRM opened** (recent enquiries table, report
product filter, expense employee filter, team and sales-overview tables, unassigned-enquiry table). Enquiries
arrive from public web forms, IndiaMART, JustDial and WhatsApp, so an outsider could run script in a Super Admin's
session. Fixed by escaping every such value (29 places in public/js/app.js plus the shared `fillSelect` helper and
`initials`; a new `escJsAttr` for names inside inline handlers). After the fix: 0 payloads run or render on 13
(Super Admin), 21 (Branch Head) and 12 (Sales Engineer) screens. Detail windows not reached by the sweep were fixed
from code review of every remaining unescaped name / company interpolation.

## 5. Implemented in this round

| ID | Change | Files | Evidence |
| --- | --- | --- | --- |
| G1 | Accounts & payments, HR & attendance, Dashboards & reports read access follows the matrix | routes/accounts.js, collections.js, attendance.js, reports.js | acceptance suite (3 checks) |
| G2 | Discount rules validated (roles, %, chain, employee, date, status, transaction type, duplicates) | services/discount-policy-validation.js (new), routes/settings.js | acceptance suite (6 checks) |
| G3 | Audit trail: filters, paging, totals, CSV export (export audited), escaped display | routes/admin.js, public/index.html, public/js/app.js | acceptance suite (3) + panel browser test |
| G4 | Header shows the signed-in user's own name and role | public/js/app.js | panel browser test |
| S1 | Branch Head confirms orders by default; tests use authorised confirmers | services/rbac-discount-engine.js; 7 test fixtures | order suites green |
| S2 | "I shared it myself" (manual share, honest record); drafts have no "sent via" until shared | routes/quotations.js, public/index.html, public/js/app.js; 3 test fixtures | panel browser test; quotation suites green |
| S3 | Reopen frozen approvals gated on technical-data "A" | routes/orders.js | stage-6a green |
| S4 | Price list readable with product view, margins masked | routes/settings.js | rbac-discount green |
| S5 | Purchase / Stores refused dispatch (assertion follows the document) | test/sprint1-security-rbac-verification.js | sprint1 41/41 |
| S6 | Integration fixtures: Alibaba credentials as JSON with webhook secret | test/credential-free-enhancements-verification.js | 64/64 |
| S7 | 15 background workers expected | test/super-admin-comprehensive-verification.js | 82/82 |
| S8 | Stage moves gated by the owning module (production vs installation) | routes/orders.js; 1 test fixture | production-dispatch green |
| XSS | Stored XSS fixed (section 4 above) | public/js/app.js | xss sweep 3/3 |
| L1 | Every role's landing page loads only what the role may see (was: 11 of 21 roles hit refused requests - marketing, service, field routes, production queue, accounts, executive reports, attendance). Server publishes tier-guarded panel flags; screens check them | routes/settings.js (my-permissions panels), routes/reports.js, public/js/app.js | all-roles-landing-browser 21/21 (was 10/21) |
| HR | First-login profile step re-added beside the Copilot splash | public/js/hrms-profile-step.js, public/css/hrms-profile-step.css, public/hrms.html | hrms-profile-step-browser 14/14 |

## 5a. Stabilisation (22-23 Oct)

| Item | Root cause | Resolution | Evidence |
| --- | --- | --- | --- |
| WORKLOG-1 API (was 10/13) | (a) An entry saved with a title only defaulted to "done", which then needed minutes. The form defaults to Pending. (b) Export turned one CRLF line break into two spaces | (a) A new entry with no status and no time is Pending; any time given keeps the "done" default, so completed work still needs minutes. (b) One line break becomes one space | hrms-worklog-1-api 13/13 |
| WORKLOG-1 browser (was 15/16) | Test defect: Node-side regex `/\\r?\\n/` matched a literal backslash, so the row count was always 1 | Single escapes; the assertion is now stricter | hrms-worklog-1-browser 16/16 |
| GCM tag length | Decrypt did not pin the auth-tag length, so a truncated tag was accepted | `authTagLength: 16` on decipher | round trip OK; truncated tag rejected |
| CSV formula injection | `csvEscape` in routes/export.js (main data export) had no guard; a lead named `=HYPERLINK(...)` ran in Excel | Leading `= + - @`, tab or CR prefixed with `'`; numbers untouched | export suites green |
| Matrix enforcement (item 3) | Verification only | New suite: each module allowed, refused (403) when the cell is removed, allowed when restored | super-admin-matrix-enforcement 16/16 |

**Incident, 22 Oct 14:36-17:14 (another agent, not this programme):** public/js/app.js was replaced by an old copy truncated
at 5,639 of about 26,000 lines (did not parse; the CRM could not load). routes/auth.js was replaced by an old version without
secure cookies, the self-registration block, the user-management matrix gates and the last-Super-Admin guard, and with a
duplicate declaration (the server could not start). db/index.js lost the quotation delivery-status migration.
Repair (23 Oct): app.js rebuilt from the 22 Oct 11:41 copy plus the four later edits replayed from saved scripts; auth.js =
last commit + the four reviewed 22 Oct hunks (+35/-4); delivery-status migration restored; the new employee-code unique
index made non-blocking (inside a guard in db/index.js, removed from schema.sql). Kept: the other agent's additive
middleware changes (session revocation after password change, "invited" status). Lost: its TP-YYYY-NNNN employee-ID
numbering, which existed only in the broken auth.js (HRMS onboarding, paused). Full pre-repair backup kept outside the
repo. Regression after repair: 152 / 153 (the one failure is HRMS navigation, below).

**Own error corrected:** this programme had overwritten the existing test/permission-matrix-enforcement-verification.js;
restored unchanged, and the new suite is test/super-admin-matrix-enforcement-verification.js.

## 5b. Requirements 2.1 round (Super Admin, company owner)

| 2.1 line | Before | Built | Evidence |
| --- | --- | --- | --- |
| "All sensitive changes must be logged" (G5) | Account changes logged as a generic "updated" | One `access_settings_changed` entry with before / after for financial limit, discount %, per-user permissions, export, MFA, mobile access, manager, dealer, branch, state, data scope, cities, products. No entry when nothing changed. Never the password or hash | super-admin-2-1 (5 checks) |
| "Use a separate everyday account" | Nothing | Super Admin designates the master account (Setup > Users); reminder banner while it is used (hideable per session); every audit entry made with it is tagged `via_master_account` and badged in the audit trail. Warns, never blocks | super-admin-2-1 (6) + browser (4) |
| "Approve exceptional ... credit terms, refunds and commercial deviations" | No flow | Commercial exceptions: requested on an order (roles with order "C" or payments "E", within their order scope), exact terms / amount / justification required, one pending per order and type, decided only by a Super Admin with a written reason, nobody decides their own request, history, audit, notifications, withdraw by requester. Control Tower queue; "Exception" on order screens. No thresholds invented; the order is not changed automatically | super-admin-2-1 (14) + browser (8) |
| "Configure ... enquiry sources" | Hard-coded list; per-source hours editable without validation | Setup > Lead SLA: add a source, switch one off (never delete), response hours 0-168; switched-off sources stay on existing enquiries and filters; feeds the existing escalation map; the older endpoint now rejects bad hours; notice when the single default time overrides per-source hours | super-admin-2-1 (6) + browser (2) |
| "Configure ... notifications" | Nothing | Setup > Staff Notifications: each type on / off; approval requests and escalations always on (3.3-3.5 depend on them); audited. Recipients stay as each workflow decides | super-admin-2-1 (4) + browser (2) |
| "... approval limits and escalation workflows" | Already built | Verified, not rebuilt: discount authority per role / employee, approval reminder + escalation hours, lead and service SLA | rbac-discount, approval-reminder-escalation suites |
| UI quality | "I shared it myself" used the browser prompt() | Accessible dialog (focus trap, Esc, inline validation, errors keep it open) reused by all new screens; audit trail shows before -> after and time | super-admin-panel-browser 14/14 |

Files: routes/auth.js (audit lines only), routes/settings.js, routes/audit-log.js, routes/notifications.js,
routes/commercial-exceptions.js (new), services/commercial-exceptions.js (new; tables commercial_exceptions and
commercial_exception_events, created on first use, additive), server.js (one mount line), public/index.html,
public/js/app.js, public/js/commercial-exceptions-ui.js (new), public/css/commercial-exceptions.css (new),
test/super-admin-2-1-verification.js (new, 35), test/super-admin-2-1-browser.test.js (new, 19),
test/super-admin-panel-browser.test.js (drives the dialog instead of stubbing prompt; same assertions).

## 5c. "View as user" session security (23 Oct, approved by management)

Investigated behaviour before the fix: starting view-as replaced the admin session with a 7-day token for the target user;
exit minted a **fresh 7-day Super Admin session**, so view-as / exit extended the session indefinitely without signing in;
anyone holding the view-as cookie could obtain a Super Admin session; an admin password change did not stop it (the
revocation check looked at the viewed user, and exit skipped it); losing Super Admin rights did not end it; and exit
dropped the MFA flag (MFA-required admins were then refused on every request).

Fix (routes/auth.js impersonate / exit-impersonation; middleware/auth.js impersonated-request checks; public/js/app.js
messages): the view-as session lasts at most 1 hour and never beyond the admin's own session; it records the admin
session's expiry, issue time and MFA state; exit restores exactly that session (same expiry and issue time, MFA kept) and is
refused with "sign in again" (cookie cleared, audited `impersonation_exit_refused`) when the original session has ended or
was never recorded (tokens from before the fix), the admin's password changed, or the account is no longer an active Super
Admin; every view-as request also ends when the admin loses Super Admin rights or changes password. Normal sign-in
sessions are unchanged (7 days).

Evidence: test/impersonation-session-security-verification.js (new): **9/20 before the fix, 20/20 after**. Security reruns
after the fix: admin-gateway 25/25, sprint1-security-rbac 41/41, role-access 142/142, branch-head-authorization 123/123,
super-admin-requirements 35/35, super-admin-2-1 35/35, super-admin-matrix-enforcement 16/16, price-master-authority exit 0,
super-admin-panel-browser 14/14, super-admin-2-1-browser 19/19, all-roles-landing 21/21, xss-sweep 3/3.
Not run (on the never-run list): mfa-and-feedback-security, jwt-secret-rotation.

## 5d. Regression and parallel-agent review (23 Oct)

- Full regression, 155 isolated suites: 152 passed in the run. click-to-dial failed because an 11:39 write by another agent
  truncated the click-to-dial panel in index.html (15 lines restored; 19/19 after). daily-sales-tracker failed with
  "database is locked" at test-server start (contention); 18/18 when rerun alone. hrms-work-browser 24/28 (HRMS, out of
  scope). CRM result: 154/155 with the single HRMS exception.
- Antigravity (IT Admin): its suite 38/38 run independently; its direct app.js nav edits reviewed and kept; **finding F1
  (High): `/api/it-admin/logs?action=...` bypasses the technical allow-list and returns Super Admin-only business audit
  entries (reproduced).** Its file, so reported in docs/it-admin/REVIEW_FINDINGS_FROM_CLAUDE.md, not changed here. Release blocker until fixed.

## 5e. Calling restricted to Sales Engineers (product owner, 23 Oct)

Decision: only Sales Engineers place customer calls; higher-authority and back-office roles maintain and oversee.
Before: any signed-in user could start a call (`POST /api/telephony/click-to-call` required only sign-in) and every role saw
the softphone, dial pad, phone-call panel, call buttons, callback auto-dial and incoming-call pop-ups (plus a background
call poll). Now: one list in `services/calling-policy.js` (`CALLING_TIERS = ['sales_engineer']`); the server refuses all
other roles (403 `CALLING_NOT_PERMITTED`); `GET /settings/my-permissions` publishes `panels.calling`; for non-callers the
screens show phone numbers as text and hide the softphone, dial pad, phone-call panel, call buttons and call pop-ups, and
the call poll does not start. Call history (`/telephony/calls/recent`) and reports stay available for oversight.
Open question: Inside Sales / Telecaller and Service Engineer are not "higher authority" but are now non-callers under the
literal rule; adding either back is one line in calling-policy.js.

Evidence: test/calling-roles-browser.test.js (new) 12/12 (all 20 other roles refused; Sales Engineer allowed; screens for
Sales Engineer, Branch Head, Super Admin; rendered dialer widget intact); click-to-dial 19/19, telephony-foundation 13/13,
self-hosted-telephony 29/29, call-disposition 15/15, sales-engineer-calling-followup passed, clock-autodial 48/48,
role-access 142/142, sales-engineer-crm-workflows-browser 37/37, all-roles-landing 21/21 (one transient 20/21 while
another agent was writing; 21/21 on two reruns), super-admin-panel 14/14, super-admin-2-1 browser 19/19, xss-sweep 3/3.

Second index.html damage (about 12:21, likely Codex): a stray unterminated `<div class="field" style="...` line swallowed
the start of the dialer widget; removed (docs/state-head/REVIEW_FINDINGS_FROM_CLAUDE.md).

## 5f. Super Admin Sales Analytics workspace (23 Oct)

Gap: the Control Tower had KPI cards and exception lists but no trend or breakdown charts; the only charts were four in
Reports / feedback. Built a dedicated **Sales Analytics** workspace (rail "Analytics", tab "Sales Analytics"; Super Admin
only) on live data:

- **Server:** `GET /api/admin/analytics` (routes/admin.js, Super Admin-only router) backed by `services/sales-analytics.js`
  (new, read-only, no new tables). Filters: period (default last 90 days, max 3 years), state, branch, product. Every
  KPI is compared with the previous period of the same length. Weekly buckets up to about 3 months, monthly beyond.
- **KPIs:** new enquiries; answered within SLA and median first reply; win rate (of decided enquiries); orders booked
  (value, count); collected; outstanding receivables (all dates); average discount; average margin (marked confidential).
- **Panels, each with a one-line takeaway computed from the data and a table view:** enquiries and wins; booked vs
  collected; sales funnel (enquiry > contacted > quoted > won, biggest drop named); sources (click opens those enquiries);
  orders by state (click focuses the dashboard; branches within a state); first reply within SLA; sales team
  leaderboard (top 10, click opens a person's enquiries); why quotations are lost and competitors (link to lost
  enquiries); orders by product; margin by category (confidential); receivables by age; discounts and approval status;
  after-sales health (complaints, resolved, service SLA misses, AMC ending in 30 days).
- **What stands out:** up to five insights generated from the figures (top source, best-converting source, leading
  state, receivables over 90 days, enquiries not yet contacted, approvals waiting). Nothing is invented. Panels without
  data say so, and no targets are shown because none are configured.
- **Design:** CRM tokens and cards; validated palette (slots 1-2, all checks pass on white); one axis per chart; whole-number
  count axes; loading skeleton, empty, error and retry states; keyboard-reachable controls; 4-up KPI grid on desktop,
  single column on phones (no horizontal scroll at 390 px). The existing Reports tab label changed from "Analytics" to
  "Reports" so the two are not confused (page title was already "Reports & Analytics").

Evidence: test/super-admin-analytics-verification.js (new) 20/20, with exact figures from a seeded dataset (win rate,
SLA %, median reply, booked / collected / quoted value, receivables ageing, weighted discount and margin, funnel, sources,
geography, leaderboard, losses, approvals, filters, validation, Super Admin only: 403 for Branch Head, Sales Engineer,
State Head, Accounts and CRM Admin; 401 signed out). test/super-admin-analytics-browser.test.js (new) 15/15 (hidden for
Branch Head; tiles, 9 charts plus correct empty panels, insights, leaderboard; XSS payload as text; table view; state,
period and clear filters; leaderboard drill-down; 390 px). Screenshots reviewed at 1440 and 390 px. Reruns: admin-gateway
25/25, super-admin-requirements 35/35, reports-dashboard 95/95, role-access 142/142, all-roles-landing 21/21,
super-admin-panel 14/14, super-admin-2-1 browser 19/19, calling-roles 12/12, xss-sweep 3/3, mnc-super-admin 89/89.

Open for management: sales targets (to show attainment); a definition of "high-value" opportunity; whether other
management roles (Sales Head / Director, State Head) should get a scoped version of this workspace.

## 5g. Independent verification of Antigravity and Codex (23 Oct, afternoon)

- **Antigravity, IT Admin F1:** fixed and verified (Claude's probe blocked; its suite 41/41 run by Claude). New lower
  finding F4: exact-name redaction lets `role_changed` show discount-authority before/after to the IT Admin
  (docs/it-admin/REVIEW_FINDINGS_FROM_CLAUDE.md). Its edit to all-roles-landing (harness reset order) reviewed and kept.
- **Codex, State Head 2.3:** reviewed. The four new state-panel routes take the State Head's own state from the account,
  never the request; enquiry and new owner must be in that state; a reason is required; each move is audited (existing
  `assignment_history` table, `lead_reassigned`) and the new owner notified. The UI has no calling code; all inserted text
  is escaped or set through textContent; the CSV has a formula guard. Its suites, run by Claude: analytics 8/8, reassignment
  25/25 (including cross-state refusals and price-list 403), analytics browser 6/6, State Head browser 4/4.
- **Test-isolation defect found and fixed:** role-access-verification (and any of the 23 suites that spawn server.js
  themselves) called the in-app backup with no BACKUP_DIR, so each run copied its isolated test database into the real
  `db/backups` folder (6 such files today, 1.3 MB each; the real database is 2.7 MB). test/_bootstrap.js now pins
  BACKUP_DIR inside the isolated root for every isolated suite; verified `db/backups` unchanged across role-access,
  reports-dashboard and inapp-backup-dir runs. The 6 files (technopac-2026-10-23T06-02 ... T08-40, .sqlite) contain
  test fixtures only; left in place for the owner to delete.
- Claude's suites rerun after both agents' changes: 2.1 35/35, analytics 20/20, session security 20/20, matrix 16/16,
  2.1 browser 19/19, analytics browser 15/15, Super Admin panel 14/14, calling roles 12/12, all-roles landing 21/21,
  xss-sweep 3/3, click-to-dial 19/19. All JS files parse; index.html has no unclosed attributes.

## 5h. Team Tracker for management roles (23 Oct, from the owner's mockup)

The Tracker tab for Super Admin, Sales Head / Director, State Head, Branch Head, Sales Manager and Management Viewer now
shows the management layout ("Daily Sales Tracker & Target vs. Achievement"); Sales Engineers keep their personal
tracker unchanged. Data is the existing, server-scoped `GET /api/reports/daily-tracker` with new additive options and
fields: `?tiers=` (Sales Engineers only, so totals match the table), `?compare=1` (previous period of the same length),
per person `last_activity_*`, `followups_due_today`, `followups_upcoming_7d`, `pace_status` (achievement vs share of
the month gone: on pace / under pace / under half of pace / target not set) and totals `followups_by_type`.
Screen: 7 KPI tiles with change vs last period; Team Target vs Achievement with "Set targets" (monthly revenue target and
orders to win, via `POST /api/rewards/targets`); Follow-up & SLA overview (overdue / due today / next 7 days with lists,
open follow-ups by type); Sales Engineer daily activity (leads, calls, WhatsApp, visits, quotations, orders, last
activity, status, view details); "Detailed daily records" keeps the existing target scorecard, date-wise rows and
drill-down for the same filters; CSV / Excel export as before. Monitoring only: no calling controls.
Targets: `user_targets.target_revenue` (additive migration, a guarded no-op where HRMS migrations already added it);
revenue target optional and kept when omitted; validated (0 or more); audited with previous values; Sales Head and
Sales Director may now set targets (scope checked per person as before).

Evidence: test/team-tracker-verification.js (new) 18/18; test/team-tracker-browser.test.js (new) 15/15 (screenshots
reviewed at 1536 and 390 px); existing daily-sales-tracker-verification 18/18 (unchanged; it briefly failed while the
detail cards were lost on first load, fixed in the UI), reports-dashboard 95/95, role-access 142/142, all-roles-landing
21/21, calling-roles 12/12, super-admin-analytics-browser 15/15, sales-engineer-crm-workflows-browser 37/37, xss-sweep 3/3.
Not run (not isolated): rewards-gamification-verification, sprint2-workflows-verification (they set TEST_DB_PATH
themselves; not reviewed in this session).

Open for management: the actual monthly targets per Sales Engineer (none are seeded).

## 5i. State Head home dashboard (23 Oct, from the owner's mockup; taken over from Codex on the owner's instruction)

The State Head's home (State Panel view) is now the "<State> State Head Dashboard". Codex's earlier State Panel content
is hidden for State Heads (not deleted: one CSS rule on `#view-statepanel.shd-on`); Branch Heads and others keep the
existing State Panel. Files: services/state-head-dashboard.js and routes/state-head-dashboard.js (new; mounted at
`/api/state-head/dashboard`, needs Dashboards & reports "V"), public/js/sh-dashboard-ui.js and public/css/sh-dashboard.css
(new), server.js and index.html (one line / two tags). It wraps `renderStatePanel` for State Heads only.

Scope: a State Head always gets their own state (a requested state is ignored); Super Admin, Sales Head, Sales Director
and Management Viewer may choose a state; Branch Head, Sales Engineer, Accounts and others get 403. No cost or margin.
Panels (all live): 6 KPI tiles (enquiries vs previous period, pending follow-ups with overdue, pending quotations,
orders won with value, sales vs monthly target, Sales Engineers checked in today); enquiries pipeline doughnut (New,
Contacted, Qualified = technical requirements recorded, Quotation, Negotiation = customer asked for changes or a counter-
offer, Won; Lost counted separately); branch / city orders won; today's activity vs yesterday; overdue follow-ups;
pending quotations (Negotiation / Approval pending); high value opportunities (top open quoted enquiries; no threshold
configured); team performance; recent sales activity; service & expenses (AMC, open service requests, expenses this
month, upcoming service visits). Period picker (this month, last 30 days, last month, this quarter, custom).

Evidence: test/state-head-dashboard-verification.js (new) 22/22 with exact figures and scope checks;
test/state-head-dashboard-browser.test.js (new) 14/14; screenshots reviewed at 1672 and 390 px against the mockup.
Reruns: Codex's state-head suites 4/4, 4/4, 6/6, 8/8, 25/25 (note: its browser checks read the hidden panel's content,
so they no longer prove what a State Head sees; the new browser suite covers the visible dashboard); all-roles-landing
21/21; calling-roles 12/12; xss-sweep 3/3; branch-head-ui 126/126; branch-head-panel exit 0.

## 5j. State Head navigation and dashboard corrections (23 Oct)

- Navigation (State Heads only, `body.shd-nav`): wide navy sidebar with line icons and labels in the mockup order (Home,
  Tracker, Enquiries, Quotations, Orders, Dealers, AMC, Workforce, Service, Expenses, Marketing, Spares, Reports); the
  second tab row is hidden. Each item presses the existing rail button or top tab for that view, so permissions and
  view switching are unchanged and an item shows only if the role can already open the view. Other screens the role
  can open (Overview, HRMS, Reminders, Feedback, My Team, Production, Finance) are under "More". The mockup's
  "Customers" item is omitted: the CRM has no separate customer screen. Files: public/js/sh-nav-ui.js,
  public/css/sh-nav.css (new); index.html (two tags). Other roles keep the existing navigation.
- Branch Performance: grouped by city; a missing city or one equal to the state name shows as "City not recorded";
  official old / new city names merged (Bangalore-Bengaluru, Mysore-Mysuru, Mangalore-Mangaluru, Hubballi-Hubli).
- Monthly targets and the high-value threshold: unchanged by owner instruction (pending management). The dashboard
  shows "monthly targets not set" and "no high-value threshold is configured" where applicable; no defaults added.

Evidence: state-head-dashboard-browser 17/17 (adds sidebar order, active item, "More", tab row hidden, Branch Head
unaffected); state-head-dashboard 22/22; team-tracker-browser 15/15; daily-sales-tracker 18/18; calling-roles 12/12;
xss-sweep 3/3; Codex state-head suites 4/4, 4/4, 6/6; super-admin-panel 14/14; super-admin-analytics-browser 15/15;
sales-engineer-crm-workflows-browser 37/37; branch-head-ui 126/126; all-roles-landing 20/21 once (amc_coordinator page
did not finish loading within 25 s, no errors) then 21/21 on rerun - recorded as a timing flake, not related.

## 6. Decisions needing management sign-off

1. S1 order confirmation by Branch Head (and not by Production / Sales Manager).
2. S2 "Shared manually" counting as Sent.
3. S5 Purchase / Stores may not record dispatch; S8 installation moves need dispatch & installation "E".
4. G5 is now built (audit lines only in routes/auth.js, done on the owner's instruction to complete 2.1); confirm.
5. Discount percentages remain the document's illustrative values until Technopac sets its own.
6. Commercial exceptions: who may request (order "C" or payments "E") and that only a Super Admin decides; whether an
   approved exception should also change the order automatically (today it is the recorded authority only).
7. Mandatory notifications list (approval requests and escalations cannot be switched off).
8. Master account rule warns rather than blocks.
9. Exiting "view as user" issues a 7-day Super Admin session without fresh sign-in or MFA (routes/auth.js
   /exit-impersonation; pre-existing). Recommended: short-lived token and re-authentication. Login code: needs approval.

## 7. Remaining work and release blockers

Release blockers:
1. Item 9 above (impersonation exit): FIXED 23 Oct (section 5c), pending review. Decisions 6-8 approved by management
   23 Oct as built (requesters with order "C" / payments "E"; Super Admin decides; no self-approval; no automatic order
   change in 2.1; approvals and escalations mandatory; master account warns, never blocks).
1a. IT Admin technical-log filter leak (5d, F1) - Antigravity's file.
2. Real database check before deploy: duplicate employee codes (the new unique index is skipped with a warning if
   any exist) and a backup taken before the first start with the new migrations.
3. HRMS (paused): hrms-work-browser 24/28 after the other agent rewrote the HRMS front end on 22 Oct (navigation tabs);
   the employee-ID numbering lost in the incident; onboarding suites not run. Not CRM blockers, but HRMS cannot ship.

Remaining work:
4. Notification recipients by role (each workflow decides today).
5. Go-live procedure: the owner designates the master account and works from an everyday account.
6. Matrix enforcement on modules with partial checks (enquiries, customers, technical data, marketing): route-by-route.
7. The HRMS portal does not consult the matrix "HR & attendance" cell (G6; defaults match; design note only).
