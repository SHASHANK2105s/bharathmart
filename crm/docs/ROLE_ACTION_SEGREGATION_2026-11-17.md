# Role-based action segregation (17 Nov 2026)

**Owner's request:** "there is no role based action segregation".

**Principle:** each role sees only the buttons for the work it does. Anything it cannot do is not shown, and the server refuses it anyway.

**The source of truth** is the permission matrix: Super Admin > Roles & access, defaults in `services/rbac-discount-engine.js`. For every role and module it lists the rights:
- **V** view
- **C** create
- **E** edit
- **A** approve
- **X** export

Changing the matrix on that screen changes both the buttons and the server, with no code change.

## What was wrong

A probe signed in as each of the 17 panels, opened every screen, and listed every action button (`scripts/agent/actions.js`). The menus were already correct, because screens were gated by View. The buttons inside the screens were not checked against Create / Edit / Approve:

| Role | Saw, but must not do | Why not |
|---|---|---|
| Accounts | Start Visit (GPS), Sign-off, Assign Eng (Orders) | Installation is the engineer's and the service / state team's job |
| Management (Sales Head) | Dispatch, Start Visit, Sign-off, Assign Eng | Dispatch & installation: View only |
| Management Viewer (read-only) | + New Enquiry, + New Quotation, Revise, Customer reply | Read-only role |
| Sales Manager | + Add Dealer | Dealers: View + Edit, no Create |
| Service Engineer | + Create AMC | AMC: View + Edit, no Create |
| Service Coordinator | Quote AMC | Quotations: no rights |
| Service Manager | Stock + / − (Spares) | Purchase & inventory: no Edit |
| State Head, Branch Head, Sales Manager, Inside Sales, AMC Coordinator | Chatbot Simulator | A testing tool, not daily work |
| Every role that does not take calls | Active / Break status pill | Only the calling roles set a calling status |

**The server was looser than the matrix in three places.** A direct request would have succeeded even with the button hidden:

| Action | Was allowed for | Now needs |
|---|---|---|
| Start installation, customer sign-off, schedule, complete | Sales Manager, Sales Head, Sales Director, AMC Coordinator (anyone on the management list) | The assigned engineer, **or** Dispatch & installation Edit / Approve |
| Add dealer, edit, suspend, activate, assign rep, delete file | Every management role | Dealers Create / Edit / Approve in the matrix |
| Add spare part, change stock, decide spare-part requests | State Head, Branch Head, Sales Head (on the inventory list) | Purchase & inventory Create / Edit / Approve |

## Who does what (default matrix, main actions)

| Action | Who can |
|---|---|
| New enquiry, import enquiries | Super Admin, IT Admin, Sales Head / Director, State Head, Branch Head, Sales Manager, Sales Engineer, Inside Sales, Service Manager, Support, Marketing, Dealer (portal) |
| Assign / reassign enquiries | Super Admin, Sales Head / Director, State Head, Branch Head, Sales Manager, Inside Sales, IT Admin. Share by state: Super Admin only |
| Call customers (dialer, Log call) | Sales Engineer, Inside Sales, Service Engineer, Support, AMC Coordinator |
| New quotation | Super Admin, Sales Head / Director, State / Branch Head, Sales Manager, Sales Engineer, Service Manager, Service Engineer, AMC Coordinator, Dealer |
| Approve discount | Super Admin, Sales Head / Director, State / Branch Head, Sales Manager, Service Manager, within each person's limit. **Nobody approves their own.** |
| Create order from a won quotation | Super Admin, Sales Head / Director, State / Branch Head, Sales Manager, Sales Engineer |
| Confirm order | Super Admin, Sales Head / Director, State / Branch Head, Accounts |
| Dispatch | Super Admin, State / Branch Head, Production |
| Assign engineer | Super Admin, State / Branch Head, Service Manager, Production |
| Schedule, start, sign-off, complete installation | The same roles, plus the assigned engineer for their own job |
| Record payment | Super Admin, Accounts; the Sales Engineer reports a payment from Orders & payments |
| Verify payment | Super Admin, Accounts |
| Create AMC | Super Admin, Sales Head / Director, State / Branch Head, Service Manager, Support, AMC Coordinator, Sales Engineer |
| Add spare part / change stock / decide requests | Super Admin, Production, Purchase & Stores; Service Manager adds parts and decides requests |
| Add dealer | Super Admin, Sales Head / Director, State / Branch Head |
| Approve campaign | Super Admin, Marketing Manager, Sales Head / Director, State Head |
| Price list, settings, maintenance | Super Admin only |
| Users and roles | Super Admin; IT Admin (no commercial rights) |
| Set targets, award points | Super Admin, Sales Head / Director, State / Branch Head, Sales Manager |
| Management Viewer | Sees everything in scope, changes nothing. Export only. |

## How it works (code)

**Screens:** `public/js/role-actions-ui.js` holds one table. Each action (button id, or the function the button calls) is mapped to the right it needs.
- Buttons the role lacks the right for are hidden.
- The table is re-applied whenever a list redraws.
- The Super Admin always passes.
- If the role's rights have not loaded yet, nothing is hidden, so a screen never shows up empty.

The Orders and Quotations rows (`renderOrderActions`, `renderQuoteActions` in `app.js`) first drop the actions the role may not do, then choose the main button. A row therefore never shows an empty "More" menu or no button at all.

**Server:**
- `routes/orders.js`: `managesInstallation()`.
- `routes/dealers.js` and `routes/spares.js`: `needs(module, rights)` next to the existing role lists.
- Everything else was already enforced. The existing proof is the permission test pack of 4 Nov: 142 role-access checks and 24 matrix-enforcement checks.

## Checks

| Check | Result |
|---|---|
| `test/role-action-segregation-verification.js` (`npm run test:role-actions`) | 15/15: each tightened rule is refused for the wrong role and still allowed for the right one; the assigned engineer and the Super Admin are never refused |
| Action probe, all 17 panels, before and after | Only the buttons in the tables above disappeared; nothing was lost by the Super Admin or by roles that are allowed |
| Management Viewer probe | Only view buttons remain: Documents, History, Payments, filters |

## To change who can do what

Open Super Admin > Roles & access, tick or untick the right for the role, and save. The buttons and the server follow on the user's next page load. No code change is needed.

## Round 2 (18 Nov 2026): only what each role's work needs

**Owner's request:** "remove unnecessary options not required for that role".

Round 1 hid the buttons a role has no right to use. Round 2 removes screens and sections that a role is allowed to open but does not need for its work.

### Each role's menu now

| Role | Menu | Removed, and why |
|---|---|---|
| Super Admin | Unchanged (grouped menu) | |
| IT Admin | IT Admin, Attendance | Alerts (sales call-backs), New Enquiry button: the IT Admin looks after the system, not customers |
| Management (Sales Head / Director / Viewer) | Home, Tracker, Enquiries, Quotations, Orders, Dealers, My Team, Reports, Alerts; More: AMC, Service, Production, Spares, Accounts, Marketing, Expenses, Attendance | Reminders (repeats the service visits under Service) |
| State Head, Branch Head | Unchanged (10 items) | |
| Sales Manager | Home, Tracker, Enquiries, Customers, Quotations, Orders, Dealers, Workforce, Reports | Service (the service team's tickets) |
| Sales Engineer | Unchanged (9 items, 16 Nov) | |
| Inside Sales (enquiry desk) | Enquiries, Service, Alerts, Attendance | Tracker (the salesman's target sheet, with everyone's targets), Reminders (service visits) |
| Service Manager, Service Coordinator, AMC Coordinator, Service Engineer | Unchanged | |
| Production | Production, Spares, Attendance | Alerts, Reminders |
| Purchase & Stores | Purchase & Stores, Attendance | Alerts, Reminders |
| Accounts | Accounts, Orders, Expenses, Attendance | Alerts, Reminders |
| Marketing | Marketing, Attendance | Alerts, Reminders |
| Dealer | Unchanged (Portal, Alerts) | |

### Inside the screens

| Where | Change |
|---|---|
| **Alerts** (server, `routes/reports.js`) | Each role is alerted only about its own work. Sales alerts (first call late, call-back overdue, quotation waiting) go to sales roles and their managers. Service-visit alerts go to service roles and the managers above them. Everyone gets the tasks they own. **Before:** a Production login showed 158 sales call-back alerts and a bell badge of 158. **Now:** 0. |
| Alerts: the person's own tasks | The person's own overdue tasks never appeared: the code read a column that does not exist (`assigned_to`; the column is `owner_id`). Fixed. |
| Sales Manager Home | The "Service & Expense Overview" card became **Team Expenses**. The AMC, service-request and service-visit parts were removed. |
| Management Home | Removed: the personal "Monthly targets… your manager will assign these" box and the motivational quote. "My Action Queue" is now **Needs attention (all teams)** and "My Opportunities" is now **Open quotations**. The six figure tiles were stacked one per row (a display bug); they sit in one row again. |
| Attendance | Office roles (desk, coordinators, factory, stores, accounts, marketing, IT) no longer see the "Field Visits & Client Work" tab or the "Client Visit" status. The title is "Staff Attendance". |
| Bottom bar | "To Do List" shows only when the role has a Home screen, and "Notifications" only when it has Alerts; before, they led to screens the role does not use. The "Active" status shows only for the calling roles. |
| Orders (Accounts) | "Handoff details" (machine specifications) is hidden; Accounts has no Technical data rights. |

### Fault found on the way

**Accounts sign-in bounced back to the login page.** `public/js/acct-ui.js` (unchanged since 25 Oct) called a promise as a function (`load(...)()`). This happened whenever the Accounts screen was already open when the first data refresh finished. The start-up error was swallowed and the login page shown again. Fixed. A start-up check then ran for all 17 roles, and all start cleanly.

### Checks

| Check | Result |
|---|---|
| `npm run test:role-actions` | 19/19 (adds 4 alert checks: the State Head is alerted, Production / Accounts / Purchase get no sales alerts, Accounts gets its own overdue task) |
| `node scripts/agent/role-check.js --who all` | For each role: menu, alert count, bottom bar, status pill and attendance parts, as in the table above |
