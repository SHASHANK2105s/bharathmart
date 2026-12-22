# UI acceptance and role audit — 25 Oct 2026 (final)

Scope: the cross-panel redesign, the role audit, and the remaining checks requested after the first review. HR (2.17)
stays paused. Nothing was committed or deployed; no database records were changed (browser checks are read-only, the
deep check blocks every write in the browser; tests use isolated databases).

## 1. Recommendation

**UI acceptance can be signed off** for the 21 test logins on laptop (1366px), compact laptop (860px) and phone
(390px), subject to the minor items in section 5. Not production-ready: the blockers in section 8 remain.

## 2. Completed checks

| Check | Coverage | Result |
|---|---|---|
| Every sidebar destination, every role | 170 screens at 1366px, 62 at 390px, 21 logins | 0 page overflows; focus ring on every tabbed control |
| Specialised panel tabs, record details, page 2, dialogs, date pickers | 15 roles + both Sales Engineer layouts: 258 steps first pass (145 tabs, 14 details, 3 second pages, 20 dialogs, 38 phone views), 205 steps re-check | 0 page overflows; 16 writes blocked by the browser guard, none reached the server |
| Wide tables | Enquiries, Service, Control Tower measured column by column | Identifying columns now stay fixed while scrolling; hidden Control Tower columns now reachable |
| Sales Engineer compact layout (769–900px) | Home, tabs, menu | Labels were cut off; now icon-only rail with tooltips (as the base design intended) |
| Reference panels (State Head, Branch Head, Sales Manager) | Compared with the pre-redesign screenshot | Unchanged apart from line icons replacing emoji header icons; upper-case table headers kept |
| Permissions per role | Live permission matrix and server answers per role | Menus show only screens the role may open (section 3) |

### Defects found and fixed in this round
1. Accounts opening an enquiry from an order requested technical data it may not see (403 in the console). The tab
   now says "not available for your role" without asking the server.
2. Accounts panel: a tile clicked while the panel was still refreshing (for example right after Verify) was ignored and
   the old queue came back. The click now runs as soon as the refresh ends. This was the cause of the
   accounts-panel test failing intermittently since before the redesign (now 3 passes in a row).
3. Control Tower exception panels cut off their right-hand columns with no way to scroll; they now scroll.
4. Enquiries, Service and Control Tower branch tables: ID and customer (or branch) columns stay in place when scrolling
   sideways, with the row tint kept; enquiry and ticket IDs no longer break across lines.
5. The larger table headers from the redesign widened the specialised panels' tables (Service Desk by 28px); they keep
   their original header size.
6. The Sales Engineer's sixth KPI tile wrapped onto its own row again (a rule lost its prefix); fixed.
7. Sales Engineer compact rail labels cut off ("Hom", "Quotati"); now icons with tooltips.
8. Unlabelled fields for screen readers: report and tracker date ranges, expense plan date, attendance date, and any
   field whose visible label is not linked (named from its visible label; nothing on screen changes).

## 3. Earlier round (unchanged, for reference)

Redesign: one typeface (Inter), line icons instead of emoji, calm cards, sentence-case labels, one button style,
navy sidebar with More and Collapse for every role except the Sales Engineer workspace. Role audit: menus follow the
live permission matrix (removed screens the role could not use: IT Admin Accounts/Production/State Panel, Management
State Panel, Inside Sales Orders/Spares, HR Admin sales and service screens); Service Engineer gained Expenses
(spec 2.9); expense claims are own-only for everyone except approvers and Accounts (spec 7.2, 6.4).

## 4. Final regression results

| Run (final build unless noted) | Files passed / run | Checks passed / total |
|---|---|---|
| Full suite, during the redesign (build changed mid-run) | 189 / 202 (+11 excluded) | 4,957 / 4,973 |
| All 61 browser tests, final UI build | 58 / 61 | 1,010 / 1,016 |
| permission-matrix-editor re-run alone | 1 / 1 | 9 / 9 |
| Accounts-related browser tests after the Accounts fix (alone) | 4 / 4 | 83 / 83 |
| accounts-panel, two further repeats | 2 / 2 | 38 / 38 |
| Expense and affected server suites (after the expense-scope change) | 7 / 7 | 234 / 234 |

Remaining failures and status:

| File | Status |
|---|---|
| hrms-work-browser (24/28) | Pre-existing HRMS failure, unchanged since before the redesign; HR paused |
| onboarding-phase2-employee-id (15/18) | Pre-existing HRMS failure (last full run); HR paused |
| followup, lead-response, service-complaint-sla (one check each) | Pre-existing: these pass only through the npm script chain (73/73 via `npm run test:lead-response` on 25 Oct; not re-run today) |

Verified by re-running: permission-matrix-editor (9/9 alone; timing under two workers), all-roles-landing, hrms-splash,
super-admin-2-1 (pass alone), reports-dashboard, website-webhook, quotation-revision-pdf-portal (start-up database
lock in the test harness; pass on re-run). **The full suite was not re-run end to end after the last changes, so a
clean full-suite result is not claimed.**

## 5. Remaining defects and untested areas

- Minor: some Service Desk ticket tabs are up to 30px wider than the card at 1366px with live data and scroll inside
  the card; Enquiries scrolls inside its card (ID and customer stay fixed); Collapse gives more room.
- Phone: panel tab strips and wide tables scroll sideways (reachable, but a scroll hint would help).
- Not exercised: saving or submitting any dialog (writes were blocked by design), file uploads, printing invoices,
  dates before/after month ends, and pages beyond page 2.
- Notification messages that start with an emoji keep it (stored text).

## 6. IT Admin permissions (spec 2.2) — recommendation, not applied

What the IT Administrator can read today (checked read-only): all 139 enquiries, all 15 quotations with selling price,
discount, net amount and competitor price, all 24 orders with amounts and GST, AMC estimates, dealer commission rates,
executive reports. Accounts and margins are refused (correct). Spec 2.2: no automatic access to pricing margins, bank
details, payroll or financial approvals; business-data access granted separately; IT Admin troubleshoots duplicates
and integrations.

| Module (Setup > roles) | Today | Recommended default | Why |
|---|---|---|---|
| Enquiries and leads | V C E R | V | duplicate and integration troubleshooting needs to see records, not change them |
| Customer database | V E | V | as above |
| Lead assignment | V E | — | a sales-management action, not IT |
| Quotations | V | — | selling prices, discounts, competitor prices |
| Order management, Dispatch | V | — | order values and GST |
| Production, AMC, Purchase, Calls, Technical data | V | — | business operations |
| Dealer management | V C E | — | commission rates, dealer onboarding is commercial |
| Digital marketing | V E | — | budgets and spend |
| Service tickets | V C E | V | integration troubleshooting of ticket intake |
| Product master | V C E | V | products are configured by the Super Admin (2.1) |
| Dashboards and reports | V | — | executive revenue reports |
| User and role management | V C E R | keep | spec 2.2 |

How: the Super Admin changes these in Setup > roles (no code). The IT Admin menu follows automatically. Nothing is
weakened on the server; every API keeps its own check. Owner decision needed before changing.

## 7. HRMS within the two-panel scope

- Scope as instructed: Employee Panel and HRMS Super Admin Panel only. HRMS is its own portal (`/hrms`), untouched by
  the redesign. No HR panel was built or extended.
- The CRM sidebar's "HRMS" item opens a manager dashboard whose data the server limits to managers and HR
  (`isManagerOrAdmin`). Employees who open it (IT Admin, Inside Sales) get a 403 console error and an empty screen.
  Intended permission: correct as is (employees must not see the HR dashboard). Recommended fix, awaiting approval:
  for employees, that menu item should open the Employee Panel instead. Access was not broadened.
- HRMS tests: hrms-work (24/28) and onboarding-phase2 (15/18) fail as before the redesign; hrms-splash passes.
- An existing HR Administrator CRM login (hr_admin) remains as it was; its menu now follows its permission matrix.

## 8. Production blockers still outstanding

From docs/HANDOVER_REPORT_2026-10-25.md section 8: billing company details (legal name, GSTIN, address) not entered,
so invoice issuance stays blocked; npm audit findings (1 critical, high and moderate) awaiting approval; deployment
environment, secrets and backups not set up; test accounts to be removed before go-live; targets and the high-value
threshold awaiting management decisions; the full suite to be re-run end to end before release.

## 9. Files changed (uncommitted)

`public/css/premium.css` (new), `public/js/premium-ui.js` (new), `public/js/sh-nav-ui.js`, `public/js/app.js`
(overdue copy, engineer Expenses, technical-data guard), `public/js/acct-ui.js` (dropped-click fix),
`public/index.html` (links, versions, field labels), `routes/expenses.js` (own-only claims). Tests: production-,
purchase-, service-, marketing-panel, dealer-portal, branch-head-panel, state-head-dashboard, super-admin-quote-list,
super-admin-panel (new sidebar; no assertion weakened).
