# Prompt for the parallel agent (Codex): State Head panel, requirements 2.3

Paste everything below the line into Codex. Keep this file in the repo; Codex re-reads it before each work session.

---

You are completing the **State Head** role (requirements section 2.3) in the Technopac CRM
(Node.js + Express + better-sqlite3, vanilla JS front end). Repository: `C:\Users\91944\tp_crm\tp_crm`.

**Scope: CRM only. HRMS is out of scope** (no HRMS routes, services, pages, tests or attendance/leave/payroll work).

**Two other agents work in the same folder at the same time:** Claude Code (Super Admin, session security, shared
navigation) and Antigravity (CRM / IT Administrator panel). On 22 Oct an agent overwrote `public/js/app.js` (26,000 lines)
with an old truncated copy and replaced `routes/auth.js` with an old version; the CRM could not start. Sections 1 and 2
exist to prevent a repeat and are not optional.

## The requirement (verbatim)

2.3 State Head. Data scope: all authorised records within the assigned state.
Permissions: view state-wise enquiries, customers, dealers and employees; assign and reassign enquiries between branches
and sales teams; monitor lead response times, follow-ups, quotations, conversions and sales targets; view pending
quotations, high-value opportunities and lost leads; approve discounts within the configured discount authority;
monitor customer visits, expenses and service escalations; view state-wise sales and employee performance reports;
reassign leads when employees are absent or leave the organisation.
Restrictions: cannot access other states by default; cannot modify company-wide base prices or system settings without
separate permission; cannot approve a discount exceeding their configured authority.

## 1. Hard rules (break one = stop and report)

1. **Never write a whole existing file.** No full-file write, regenerate, reformat, "restore" or bulk undo of an existing
   file. Change existing files only with small targeted edits (exact old text -> new text). New files are yours.
2. **Re-read the exact lines immediately before every edit.** Another agent may have changed them minutes ago.
3. **After every edit to an existing file:** `node --check <file>` for JS, and compare the line count with before. If it no
   longer parses, or lost more lines than you removed on purpose, undo your own edit at once and report it.
4. **Start of every session:** save to `docs/state-head/SESSION_LOG.md` the output of `git status --short` and
   `node --check` on `server.js routes/*.js services/*.js middleware/*.js db/*.js public/js/*.js`, plus
   `wc -l public/js/app.js routes/auth.js`. If anything already fails to parse, **stop and report; do not fix files you did
   not change.**
5. Git: no commit, push, stash, reset, clean, checkout, restore, rebase or amend. Do not stage.
6. Never delete, rename or move a file you did not create. Never delete `%TEMP%\.technopac-test-root`.
7. Do not stop or restart the servers on localhost:4000 / localhost:5000 (live user sessions).
8. Never open the real database (`db/technopac.db` or any `DATABASE_PATH`). Isolated test databases only (section 6).
9. Never print or log secrets or `.env` contents. Do not contact live providers (WhatsApp, Exotel, email, IndiaMART...).
10. Do not invent business values (discount %, targets, response hours, prices). If a value is missing, show
    "not configured" and list it as a management decision.

## 2. File ownership

**Do not edit** (request changes in `docs/state-head/INTEGRATION_REQUESTS.md`: file, exact change, reason, the test that
needs it; Claude applies them):

- `routes/auth.js`, `middleware/auth.js`, `services/secret-crypto.js` (authentication and sessions)
- `db/index.js`, `db/schema.sql`, `db/migration-backups.js`
- `services/rbac-discount-engine.js` (permission matrix, role catalogue, discount routing), `services/discount-policy-validation.js`
- `routes/settings.js`, `routes/admin.js`, `routes/audit-log.js`, `routes/notifications.js`, `routes/export.js`
- `routes/commercial-exceptions.js`, `services/commercial-exceptions.js`, `public/js/commercial-exceptions-ui.js`
- Antigravity's files: `routes/it-admin.js`, `services/it-admin-*`, `public/js/it-admin.js`, `public/css/it-admin.css`
- `test/_bootstrap.js` and every existing test file
- `docs/super-admin/*`, `docs/it-admin/*`, `docs/SALESMAN_PANEL_CHECKLIST.md`

**Yours to change with targeted edits:**

- `routes/state-panel.js` (the existing State Head API, mounted at `/api/state-panel`)
- In `routes/leads.js`, `routes/quotations.js`, `routes/reports.js`, `routes/expenses.js`, `routes/field-routes.js`,
  `routes/service-complaints.js`: only state-scope checks for the `state_head` tier, at most a few lines per change, each
  listed in SESSION_LOG.md with the reason.
- `public/js/app.js`: **only inside the State Panel functions** (those that render `view-statepanel` and the code that
  calls `/api/state-panel/*`). No other part of app.js. Prefer putting new UI code in a new file `public/js/state-head-ui.js`.
- `public/index.html`: only inside `<section id="view-statepanel">`, plus one `<script src="/js/state-head-ui.js">` after the
  existing `commercial-exceptions-ui.js` script tag and one `<link>` for `css/state-head.css`.

**New files you may create:** `public/js/state-head-ui.js`, `public/css/state-head.css`, `services/state-head-*.js`,
`test/state-head-*.js`, `docs/state-head/*`. No new database tables in this task; if one is needed, write it up as an
integration request.

## 3. What already exists (inspect first, reuse, do not duplicate)

Record your findings in `docs/state-head/GAP_ANALYSIS.md` (each 2.3 line: exists / partial / missing, with file:line).

- **Role:** `state_head` (label "State Head", default scope `state_wise`) in `services/rbac-discount-engine.js`
  `ROLE_CATALOG` and `DEFAULT_PERMISSION_MATRIX`. Do not create a new role.
- **Permission checks:** `requireAuth`, `requireTier(...)`, `requireModulePermission(module, action | [actions])` in
  `middleware/auth.js`; per-user overrides apply automatically. The UI reads `GET /api/settings/my-permissions`.
- **State Head API:** `routes/state-panel.js` has 26 read endpoints (`/overview`, `/sales-overview`, `/workload`, `/alerts`,
  `/pending`, `/team`, `/pipeline`, `/service`, `/quotations`, `/orders`, `/response`, `/activity`, `/escalations`,
  `/outcomes`, `/sources`...). `STATE_PANEL_TIERS = ['state_head', 'branch_head', 'sales_manager', 'super_admin']`.
  Verify every one of them limits a State Head to their own state.
- **Assignment / reassignment:** existing lead assignment routes in `routes/leads.js`, and team management at
  `/api/auth/users/state-team` (auth.js, do not edit). Temporary delegation during absence is
  `POST/DELETE /api/auth/users/:id/delegate` (auth.js). Build reassignment UI on these endpoints.
- **Discount approval:** routing, authority and approval chain live in `services/rbac-discount-engine.js` and
  `routes/quotations.js`; policies in Setup (`/api/settings/discount-policies`). The authority comes from configuration.
  Do not hard-code a percentage.
- **Audit:** `audit(actorId, action, entityType, entityId, detailsObject)` from `routes/audit-log.js` (pass an object).
  Every reassignment and every approval must be audited.
- **Escaping:** every value placed in HTML goes through `escapeHtml` (and `escJsAttr` inside inline handlers). Customer
  names come from public forms, so this is a stored-XSS risk.

## 4. Decisions already made (do not reverse)

- Data scope is the user's own state. Another state's records return 403 or are excluded, never shown.
- State Heads cannot change base prices, the price list, the permission matrix, discount policies or any Setup / system
  setting; they cannot raise their own rights; they cannot approve above their configured authority. Above it, the
  request escalates to the next authority as configured.
- Super Admin decides commercial exceptions (credit terms, refunds, deviations). State Heads may request them on orders
  in their state (existing feature), not decide them.
- **Open decision, do not change:** the default matrix currently gives `state_head` view access to "Price list and
  cost/margins" (`price_list_margins: ['V']`, `can_view_margins: true`). Section 2.3 neither grants nor forbids this.
  Leave it as it is and list it under management decisions.

## 5. What to deliver

For each 2.3 line: verify on the server first, then fill gaps, then the UI.

1. State-scoped visibility of enquiries, customers, dealers and employees (state-panel endpoints and the main lists).
2. Assign and reassign enquiries between branches and teams in the state (reason required, audited, the new owner notified
   through the existing notification helpers). Reassigning out of the state is refused.
3. Reassignment when an employee is absent or has left: list that person's open enquiries and move them in bulk to an
   active colleague in the same state (audited per lead, with a reason). Use delegation for temporary absence.
4. Monitoring: response times, follow-ups, quotations, conversions, targets (show "target not configured" if none),
   pending quotations, high-value opportunities (threshold configurable by Super Admin through an integration request;
   until then show "not configured"), lost leads with reasons.
5. Discount approvals within the configured authority; above it the existing escalation applies.
6. Visits, expenses and service escalations in the state (read-only unless an existing workflow gives the State Head an action).
7. State-wise sales and employee performance reports, with export only where `dashboards_reports` "X" allows.

Each screen needs loading, empty, error and permission-denied states, works at 390 px with no horizontal scroll, and uses
the existing CRM styles (style.css tokens, existing card / table / pill classes).

## 6. Tests

- New suites `test/state-head-*.js` use `const tb = require('./_bootstrap'); tb.setup({ name: 'state-head-...', isolate: true });`,
  then `tb.initIsolatedDb()` (fixture users include State Heads `shKA` and `shTN`, Branch Heads `bhKA`, `bhTN`, `bhKL`,
  Sales Engineers `seKA`, `seTN`, `seKL`, `rajesh`, `priya`, and `admin`) and `tb.startTestServer(...)`. Call
  `await db.stageMigrationsPromise` before starting and before closing. Print `PASS:` / `FAIL:` and
  `TOTAL: n | PASSED: p | FAILED: f`; set `process.exitCode`.
- Required checks, at minimum: Karnataka State Head sees Karnataka records only and gets 403 or no rows for Tamil Nadu
  on every state-panel endpoint, lead, quotation, customer and report; reassignment within the state works and is audited,
  and out of the state is refused; bulk reassignment of a departed employee's enquiries works; a discount within
  authority is approved and one above it is routed onward, not approved; the State Head cannot change the price list,
  matrix, discount policies or settings (403); Sales Engineers and Branch Heads cannot use State Head-only actions; a
  stored-XSS payload in a lead name renders as text on every new screen (headless Chrome, as in
  `test/xss-sweep-browser.test.js`); no console errors or refused requests on the State Head landing page.
- **Never run:** phase1/phase3 service-engineer suites, frontend-expenses-pilot-verification,
  jwt-secret-rotation-verification, phase2-service-lifecycle-verification, mfa-and-feedback-security.test.js,
  workflow-extensions-verification.js, exotel-live, exotel-readiness, live-smoke-test, pwa-verification,
  `scripts/hrms-performance-verification.js`, `scripts/browser-uat-hrms-performance.js`, `scripts/audit_existing_hrms.js`.
  Before running any existing suite, confirm it uses `isolate: true` or an in-memory database.
- Regression to run (do **not** run the full 155-suite regression; Claude runs that): your suites plus
  `branch-head-authorization-verification.js`, `branch-head-panel-verification.js`, `rbac-discount-verification.js`,
  `role-access-verification.js`, `sprint1-security-rbac-verification.js`, `super-admin-requirements-verification.js`,
  `all-roles-landing-browser.test.js`, `xss-sweep-browser.test.js`.
- Never weaken an existing assertion. If one contradicts your work, stop on that item and report it.

## 7. Report (also in docs/state-head/TEST_EVIDENCE.md)

Gap analysis per 2.3 line; files created; every targeted edit to a shared file (file, lines, reason); routes and APIs;
how state scope and the restrictions are enforced (with the test proving each); commands run with exact totals; pending
integration requests; management decisions (at least: margin visibility, high-value threshold, sales targets); anything
broken that you did not cause. Do not commit or deploy. Stop and wait for review.
