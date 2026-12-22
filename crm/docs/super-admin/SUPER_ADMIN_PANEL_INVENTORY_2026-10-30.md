# Super Admin panel: module inventory and this round's work (30 Oct 2026)

Scope: the Super Admin panel only. It is built on the existing modules; nothing was rebuilt or duplicated.

**Method.**
- Every menu item was opened in a headless browser as `superadmin@technopac.test` on the dev server (read-only), and failed requests and console errors were recorded.
- The code, schema and earlier audits (`SUPER_ADMIN_AUDIT_AND_DECISIONS.md`) were read.
- The dev database was only read (read-only connection), never written.
- New behaviour is proven by isolated test databases.

**Status codes:**
- **WORKING:** verified this round or by an existing passing suite.
- **PARTIAL:** works, with the gap named in the table.
- **MISSING:** not built.
- **FIXED:** was broken, repaired this round.
- **OUT OF SCOPE:** deliberately elsewhere.

## 1. What was found and fixed

| # | Finding | Status |
|---|---|---|
| F1 | The Super Admin menu reached 14 screens. Accounts, Purchase / Spares, Marketing, Dealers, Production, Expenses, Feedback, Service reminders and Targets & rewards were hidden from the Super Admin (`SUPER_ADMIN_HIDDEN_VIEWS`), although the Super Admin has full rights on every module and each screen loads without errors. | FIXED: one grouped menu with 24 screens (Overview, Sales, Operations, Finance, People, System) |
| F2 | The Executive Approvals Center read only `approval_status = 'pending_approval'`. Quotations waiting for a price or discount decision are `'pending'`, so none ever appeared (3 were waiting in the dev data). | FIXED (`routes/admin.js`) |
| F3 | The follow-up sweep marks a task `overdue` when its time passes. My Day, the one-call-back rule and payment calls treated only `open` / `scheduled` as open, so an overdue payment call dropped off My Day, and a new call-back could sit beside an overdue one. | FIXED (an overdue follow-up stays the enquiry's open call-back, and rescheduling it sets it back to scheduled) |
| F4 | Reports called two different rates "win rate": 25% of quotations won, and 54.5% of decided enquiries won. The funnel table showed raw keys ("overall conversion rate", "assigned"). | FIXED (each rate names what it measures; plain labels) |
| F5 | No company-wide customer database for the Super Admin. The State Head Customers screen is limited to one state. | FIXED: new Customers screen |
| F6 | The Control Tower had no single place for today's work figures and the decisions waiting. | FIXED: "Today's command centre" |
| F7 | Two API calls are made before sign-in (`/api/auth/me` and `/api/hrms/visits` return 401 on the sign-in page). | Open (harmless; to tidy) |

## 2. New this round

### Today's command centre (Control Tower)

- **Data:** `GET /api/admin/today`, in `services/admin-today.js` (read-only).
- **Live figures:**
  - open enquiries;
  - unassigned enquiries;
  - assigned but never called;
  - call-backs later today;
  - overdue call-backs;
  - active quotations, with quoted value;
  - awaiting price approval;
  - outstanding from customers;
  - open service complaints;
  - AMC ending in 30 days.
- **Figures for the chosen period** (today, this week, this month, last 30 days, this quarter, or custom dates):
  - new enquiries;
  - quotations sent (each counted once);
  - orders confirmed, with value including GST;
  - money collected.
- **Definitions:** every figure has a written definition, shown on hover.
- **Value measures kept apart:** enquiry counts, quotation value, confirmed order value and collected money are separate figures. Collected money counts only payments recorded in Accounts, never quotation amounts.
- **Outstanding** uses the same calculation as the Accounts screen, so the two always agree.
- **Each figure opens its list.** The enquiry figures open Enquiries filtered by the same definition.
- **"Waiting for your decision":** one list, oldest first, covering:
  - price and discount approvals;
  - commercial exceptions;
  - payments to verify;
  - expense claims;
  - spare-part requests.

  There's a filter by type, and each row opens the screen where it is decided.

### Customers

- **Data:** `GET /api/admin/customers` and `GET /api/admin/customers/:key`, in `services/customer-directory.js` (read-only).
- **How a customer is formed:** enquiries that share a phone number (last 10 digits) or a GSTIN. There's no new table and no copied records.
- **List columns:**
  - enquiries (and how many are open);
  - quotations;
  - orders;
  - order value;
  - outstanding;
  - open complaints and active AMC;
  - possible-duplicate flags (from the existing duplicate detection);
  - last activity.
- **List tools:** search (a phone search matches on digits only), state filter, quick filters, sort, and pages.
- **Profile:** contact details, GSTIN, location, and the full history:
  - enquiries, each opening the enquiry;
  - quotations, with revision;
  - orders, with paid and balance;
  - payments received;
  - service complaints;
  - AMC contracts;
  - open duplicate flags.

### Menu

The Super Admin menu (`public/js/sh-nav-ui.js` GROUPS) has six groups:

| Group | Screens |
|---|---|
| Overview | Control Tower, Sales Analytics, Reports |
| Sales | Enquiries, Customers, Quotations, Orders, Sales Activity, Dealers, Marketing |
| Operations | Production, Spares & Stock, Service, AMC, Reminders, Feedback |
| Finance | Accounts, Expenses |
| People | Users, Attendance, Targets & Rewards |
| System | Setup, IT Admin, Alerts |

It collapses to an icon rail and becomes the bottom bar on phones. Only personal screens stay hidden from the Super Admin: a salesperson's cockpit and call list, a state manager's home, and a service engineer's own jobs.

## 3. Module inventory

| Module | Status | Evidence / gap |
|---|---|---|
| 1 Dashboard | WORKING | Control Tower (branch matrix, SLA, workforce, Stage 6A, AMC, commercial exceptions, approvals center, system health) + Today's command centre + Sales Analytics (20/20, 15/15). |
| 2 Enquiries | WORKING / PARTIAL | List, create, edit, search, assign / reassign, sources, duplicate flags, SLA, lost reasons, activity history. **Gap:** the Excel import reports how many rows were rejected, not which rows or why. |
| 3 Sales Engineer management | WORKING | Sales Activity (daily tracker, target vs achievement), Team Tracker, leaderboard, reassignment. Sales Engineers keep their own panel. |
| 4 Customers | WORKING (new) | See section 2. **Gap:** delivery address is not a separate field on enquiries (a delivery address is entered on the proforma invoice). |
| 5 Products & price list | WORKING / PARTIAL | Setup > Discount Policies & Pricing; Super Admin-only price edits; quotations use price-list items; historical quotation prices are kept. **Gap:** price changes are in the audit trail (before / after) but there is no per-product price-history view. |
| 6 Quotations | WORKING | List, multi-machine, GST, terms, validity, approval, sent / viewed / accepted / expired, PDF, revisions, customer response, conversion to order; the letterhead warning blocks invalid PDFs. |
| 7 Discount approval | WORKING | Configurable limits by role / employee / branch / category, server-enforced, no self-approval, approve / approve lower / reject / clarify, history, notifications. Approvals Center fixed (F2). |
| 8 Pipeline | WORKING | Derived stages (`services/sales-pipeline.js`), conversion = order confirmed; analytics funnel; stalled / overdue lists in the Control Tower. |
| 9 Proforma & orders | WORKING / PARTIAL | PI from an approved, sent quotation with the owner's figures; order confirmation, PO, payment milestones, dispatch and installation. **Gap:** the Super Admin has no menu entry to issue a PI (Sales Engineers issue it from the quotation; Generator is in the Sales Engineer menu). |
| 10 Follow-ups & reminders | WORKING | One open call-back per enquiry, overdue handling (F3), reminders, escalation sweeps, notifications. |
| 11 Service & AMC | WORKING | Complaints, SLA, assignment, visits, AMC renewals and sweeps, service reminders. |
| 12 HRMS | OUT OF SCOPE here | HRMS moved to the separate app `technopac-hrms` on 29 Oct (see `docs/HRMS_REMOVAL_2026-10-29.md`). The CRM keeps users / roles, attendance and field visits. Leave requests and payslips are in HRMS. |
| 13 Expenses | WORKING | Claims with receipts, approval / rejection, advances and balances (maker-checker kept); now in the Super Admin menu and the decision queue. |
| 14 Inventory & purchase | PARTIAL | Spares stock, movements, requests and low-stock alerts in Spares & Stock. Purchase requests / POs / goods receipt exist in the Purchase panel for Purchase / Stores staff; the Super Admin sees spares but not that panel. |
| 15 Marketing | WORKING | Campaigns, content calendar, approvals; now in the Super Admin menu. |
| 16 Feedback | WORKING | Feedback requests, public links, ratings report; now in the Super Admin menu. |

## 4. Not changed / decisions for the owner

- Discount percentages and limits remain the configurable values already in Setup. No prices, tax rates or company details were invented.
- Should the Super Admin get the Purchase panel (PR / PO / goods receipt) in the menu, and a "Generator" entry to issue a proforma invoice? Both are existing screens; neither is added until confirmed.

## 5. Tests

- **New:** `test/super-admin-command-centre-verification.js`, 24 checks. It uses exact figures from a seeded dataset:
  - period filter, and Accounts agreement;
  - access: 403 for Branch Head, Sales Engineer and Accounts; 401 signed out;
  - the decision queue, and the Approvals Center fix;
  - customer grouping, history, filters and phone search;
  - an overdue follow-up being moved rather than duplicated.
- **Updated to the new decision:** `test/mnc-super-admin-verification.js` (the Super Admin menu now reaches every module; personal screens stay hidden), 90/90.

## 6. Two-panel operating model (2 Nov 2026)

Owner's instruction: plan as if only the Super Admin and the calling Sales Engineer use the CRM.

**1. Every management action is open to the Super Admin.**
- `test/super-admin-capability-probe-verification.js` reads every write route and calls each one (239 of them) as the Super Admin on an isolated database. It fails on any refusal by role.
- Result: no refusals.
- By design, the live call controls (answer / decline / wrap-up / link a complaint) stay with the person on the call.

**2. A whole sale runs with just the two people.**
- `test/two-panel-e2e-verification.js` (24 checks) covers:
  - enquiry, assignment and the first call;
  - quotation, sent for approval, approved by the Super Admin (the Sales Engineer is refused), shared, with the call-back on My Day;
  - won, order confirmed, all 7 technical sign-offs;
  - advance reported by the Sales Engineer, verified by the Super Admin (the Sales Engineer cannot verify their own report);
  - production, dispatch;
  - the dashboard and the customer history;
  - a payment dispute notified to the Super Admin.

**3. Nobody else to tell.** Escalations and reminders that went to a State Head or Branch Head now go to the Super Admin when no such person covers the customer. This applies to:
- 11 notifications in `routes/notifications.js` (via `stateHeadOrAdmin`);
- payment disputes, reschedules and escalations (`services/collections.js managersFor`);
- the incomplete-enquiry escalation (`services/lead-details-intake.js`).

Approvals already did this (`services/approval-sla.js approversFor`).

**4. The decision queue also lists:**
- confirmed orders waiting for technical sign-off (Stage 6A, opens Production);
- marketing campaign requests (opens Marketing).

**5. Control Tower, top to bottom:**
1. Executive actions.
2. Today's command centre: figures, decision queue, business graphs, the Sales Engineer table.
3. Commercial exceptions (approve / reject).
4. "More detail" fold: the older KPI cards, branch matrix, exceptions by team, approvals by stage, system health (unchanged, one click away).

The four graphs:
- enquiries and orders by month (last 6 months);
- order value and money collected by month;
- sales funnel for the period;
- enquiry sources for the period.

They read `GET /api/admin/analytics`, so they agree with Sales Analytics. Each has a one-line takeaway, a hidden data table for screen readers, and a written empty state instead of empty axes. They use the colours already used by Sales Analytics (#2a78d6 / #eb6834). The palette validator script was not available this round, so the check was not re-run.

The Sales Engineer table shows, for the period:
- open enquiries;
- calls;
- quotations sent;
- orders and their value;
- overdue call-backs.

It shows the top 8 first (orders, then overdue call-backs), with "Show all"; a name opens that person's enquiries.

## 7. Deciding from the Control Tower, and targets (2 Nov 2026, product decisions taken on the owner's instruction)

**Approve / Reject (Verify for payments) on each row of "Waiting for your decision".**
- Clicking a button opens a confirm line under the row that names what is being decided and the amount.
- The reason box follows each module's rule:
  - a reason is required to reject;
  - a reason is required both ways for commercial exceptions;
  - payments carry the hint "Verify only after you see the money in the bank statement".
- Each decision calls the module's own route, so its rules apply unchanged: no self-approval, financial limits, required reasons, audit, notifications to the requester.
- Technical sign-off (7 stages) keeps "Open" only.
- Price approvals show the asked price against the quoted price.

**The Sales Engineer table shows the target when the period is one calendar month** (Targets & Rewards):
- confirmed order value against the revenue target, with a progress bar and %;
- calls against the call target.

**Tests:**
- `test/super-admin-decide-inline-browser.test.js`, 7 checks:
  - approve an expense;
  - reject a payment (refused without a reason, saved with it);
  - approve a price;
  - technical sign-off has Open only;
  - the graphs, the team table and the fold;
  - fits at 390 px;
  - no errors.
- `test/super-admin-command-centre-verification.js`, 27 checks (target added).

## 8. Daily summary, import report, price history (2 Nov 2026, product decisions taken on the owner's instruction)

**Daily summary** (`services/daily-brief.js`)
- **When:** from 09:00 IST, once per active Super Admin per day.
- **Content:**
  - yesterday: new enquiries, quotations sent, orders confirmed with value, money collected;
  - today: overdue call-backs, call-backs due, unassigned, not called yet;
  - decisions waiting (oldest age);
  - outstanding;
  - open complaints;
  - the Sales Engineers with most overdue call-backs.
- **Channels:**
  - in the app (notification type `daily_brief`, optional in Setup > Staff notifications, group "Daily summary");
  - email and WhatsApp through `services/notify.js` (these log instead of sending until SMTP / WhatsApp are configured).
- **Link:** `APP_BASE_URL` (optional) adds a link to the Control Tower.
- **Preview:** "Daily summary" button on the command centre (`GET /api/admin/daily-brief`, Super Admin only).
- **Test:** `test/super-admin-daily-brief-verification.js` (8).

**Enquiry import report** (`routes/import.js`, `app.js showImportReport`)
- Every row not imported has a reason:
  - name or phone missing;
  - phone without 10 digits;
  - already an enquiry with that phone in the last 30 days (with its id);
  - repeated in the same file (with the row);
  - outside the importer's state.
- Every imported enquiry that is not assigned has a reason: state not set up, no Sales Engineer covering the state and product, or held for inside sales.
- Phones are normalised (`normalizePhone`), so +91 / 0 / spaces no longer create duplicates.
- **On screen:** a result window with the counts, both lists, and a CSV of the rejected rows.
- **Test:** `test/lead-import-report-verification.js` (7).

**Price history** (`GET /api/settings/price-list/:id/history`, "History" button on each price-list row)
- Every change, newest first, with who made it: added, price change with %, minimum-margin change, specifications, deactivated.
- Built from the audit trail.
- Margins are shown only to roles that may see confidential margins.
- Existing quotations keep their price.
- **Test:** `test/price-history-verification.js` (7).
