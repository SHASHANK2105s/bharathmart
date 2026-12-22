# Super Admin panel: product review and redesign (14 Nov 2026)

## 1. Who the Super Admin is

The Super Admin is the business owner. They are not a system operator. They open the CRM for three things:

1. **Decide.** Approve prices and discounts, verify payments, and decide expense claims, spare parts, campaigns and exceptions.
2. **Watch.** See whether sales, collections and service are on track, and who on the team is behind.
3. **Control.** Set up users, roles, prices, assignment rules, SLAs and integrations, and check the audit trail.

**Goal for the design:** each of these takes **one click from the dashboard**, and the most urgent one ("what needs me now?") is answered **without scrolling**.

## 2. What was wrong (found on the live screens)

| # | Problem | Impact |
|---|---|---|
| P1 | The dashboard was a **5,600 px single scroll**. It held 3 layers stacked over 10 Nov to 2 Nov: a welcome card, 9 KPI cards, the full 26-row decision table, the command-centre figures, 6 graphs, a team table and a legacy fold. | The owner could not see the state of the business at a glance. The important items were buried. |
| P2 | **The same figure was shown 2–3 times.** Orders, collected and new enquiries appeared in the hero, the KPI cards and the command-centre tiles. There were also two sets of month graphs. | The page looked noisy and untrustworthy ("which number is right?"). |
| P3 | There was **no visual priority**. Urgent items (decisions, overdue call-backs) used the same card style as information (active employees). | Things that needed action did not stand out. |
| P4 | The **decision queue was embedded mid-page**. Each row had 3 buttons that wrapped onto 2 lines, so each row was about 60 px tall. | Clearing approvals, the owner's main job, was tiring. |
| P5 | Two queue filters showed **raw database keys** (`purchase_request`, `production_change`). | It looked unfinished. |
| P6 | **Sidebar labels were cut off** ("Enquiries & lea…", "Calls & follow-…", "Accounts & pa…"), and group headings wrapped onto 2 lines. | It looked cheap and was hard to scan. |
| P7 | The header used a heavy black "Super Admin" badge, and the quick actions sat in a separate card that took a full row. | Space was wasted and the page had no clear focal point. |

## 3. Design principles adopted

1. **One screen, one question.** Each tab answers one question. Detail is one click away, never repeated.
2. **Action before information.** The "needs your attention" strip comes first, coloured by urgency. Business figures come second. Analysis comes third.
3. **Every number opens its list.** No figure is a dead end.
4. **Count once.** Each measure appears in exactly one place, with its definition on hover.
5. **Calm by default, loud when it matters.** Neutral cards, with red and amber only on real exceptions. An "all clear" state is shown when the count is zero.
6. **Nothing is lost.** The older sections were moved (to Trends and System), not deleted. Server rules, permissions and decision logic are unchanged.

## 4. Information architecture

### Dashboard (Control Tower): header plus 6 tabs

| Tab | Question it answers | Contents |
|---|---|---|
| **Overview** (default) | "What needs me, and how is the business doing?" | <ul><li>Attention strip: decisions, overdue call-backs, unassigned enquiries, open service tickets.</li><li>6 KPIs for this month: orders confirmed, money collected, outstanding, active pipeline, new enquiries, team signed in.</li><li>Charts: sales and collections (12 months), and enquiries by stage.</li><li>The top 5 decisions, with "Review all".</li><li>Recent activity.</li><li>Branch performance.</li><li>Target vs achievement.</li></ul> |
| **Approvals** (with a count badge) | "What do I have to decide?" | <ul><li>The full queue, oldest first, with type filters.</li><li>Approve / Reject / Verify inline, with the reason rules.</li><li>Commercial exceptions.</li></ul> |
| **Team** | "Who is ahead and who is behind?" | The Sales Engineer table for the chosen period: calls, quotations, orders, value against target, and overdue call-backs. |
| **Trends** | "Where is the business heading?" | Period figures, the funnel, enquiry sources, and enquiries and orders by month. |
| **Activity** | "What happened recently?" | Important updates from the last 3 days. |
| **System** | "Is the operation healthy?" | <ul><li>Legacy KPI cards.</li><li>Branch operations matrix.</li><li>SLA, Stage 6A and AMC health.</li><li>Maintenance jobs.</li></ul> |

**Header:**
- the date and a one-line greeting that names what needs attention;
- the actions: Add user, Share new enquiries by state, Audit trail, and More (backup, AMC sweep);
- a Live / Refresh indicator.

### Sidebar (unchanged groups, now readable)

| Group | Items |
|---|---|
| Dashboards & reports | Dashboard, Reports |
| Sales | Enquiries & leads, Customers, Lead assignment, Calls & follow-ups, Quotations, Approvals (opens the Approvals tab) |
| Products | Price list & discounts |
| Operations | Orders & dispatch, Production & QC, Service tickets, AMC, Purchase & inventory |
| Finance | Accounts & payments |
| Dealers & marketing | Dealers, Digital marketing |
| People & access | HR & attendance, Users, Roles & access |
| System | Settings, Audit log |

## 5. What was built in this round

**Files:**

| File | What changed |
|---|---|
| `public/js/sa-dashboard-ui.js` | Rewritten: tabs, the new Overview, header arrangement and sidebar highlight sync. |
| `public/css/sa-command.css` | New. Design tokens, tabs, the attention strip, the KPI row, cards, the decision preview, activity and responsive rules. Scoped to `body.sa-theme`, so no other role changes. |
| `public/js/sa-today-ui.js` | Every queue type now has a human label (fixes P5). |
| `public/js/sh-nav-ui.js` | "Approvals" opens the Approvals tab, and "Dashboard" returns to Overview. |
| `public/index.html` | Stylesheet link and version bumps. |

**Results:**

| Measure | Before | After |
|---|---|---|
| Overview page height (1440 px wide) | 5,588 px | about 1,850 px |
| Figures repeated on the first screen | 3 (orders, collected, new enquiries) | 0 |
| Clicks to the full approval queue | scroll about 1,700 px | 1 (tab or sidebar) |
| Sidebar labels cut off | 7 | 0 |

**Tests run after the change, all passing:**
- `super-admin-decide-inline-browser.test.js`: 7/7. This covers the graphs, inline approve and reject, 390 px phone fit, and no errors.
- `mnc-super-admin-verification.js`: 90/90.
- `super-admin-command-centre-verification.js`: 29/29.

## 6. Roadmap (recommended next phases)

| Phase | Scope | Why |
|---|---|---|
| **2. Approvals inbox** | <ul><li>Bulk approve for low-risk types (spare parts, expenses under a limit).</li><li>Keyboard shortcuts (A / R / J / K).</li><li>A side drawer with the full record instead of navigating away.</li><li>An SLA colour for each row.</li></ul> | Clearing 26 items today takes about 26 page trips. |
| **3. List screens** | <ul><li>One shared list pattern for Enquiries, Quotations, Orders and Customers: a filter bar on one row, saved views as tabs, a column chooser, sticky header, and row actions in a "⋯" menu.</li><li>The Enquiries filters currently span 3 rows.</li></ul> | Consistency and density. These are the most-used screens. |
| **4. Global command palette** | <ul><li>Ctrl+K: jump to any screen, enquiry, quotation, order or customer.</li><li>Run actions ("new quotation", "add user").</li></ul> | MNC-grade speed for power users. |
| **5. Settings console** | <ul><li>Group Setup into Organisation, People & access, Sales rules, Pricing, Automation, Integrations and Data.</li><li>Show each item's status (configured / needs attention).</li><li>Add a "setup health" score.</li></ul> | The owner cannot see today what is not configured, such as SMTP, WhatsApp, Exotel or targets. |
| **6. Security centre** | <ul><li>Failed sign-ins (272 failed attempts on one account appear only as an activity line today).</li><li>Active sessions, MFA coverage, impersonation log and test accounts still active.</li></ul> | Go-live readiness. |
| **7. Dark mode and density toggle** | Tokens are in place in `sa-command.css`. | Comfort for long sessions. |

## 7. Decisions for the owner

1. Should **Overview** stay the landing tab, or should the Super Admin land on **Approvals** when anything is waiting? The recommendation is Overview, because the count badge already shows on the Approvals tab.
2. Should a **"Targets"** link stay in the sidebar? It is hidden since 10 Nov, but the Overview now prompts "No targets set for November → Set targets".
3. The Security centre (phase 6) should be scheduled before go-live. The test accounts (`*@technopac.test`) are still active.
