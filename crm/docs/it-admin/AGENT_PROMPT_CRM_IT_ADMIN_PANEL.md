# Prompt for the parallel agent (Antigravity): CRM Administrator / IT Administrator Panel

Paste everything below the line into Antigravity. Keep this file in the repo; the agent re-reads it before each work session.

---

You are building the **CRM Administrator / IT Administrator Panel** in the Technopac CRM (Node.js + Express + better-sqlite3,
vanilla JS front end). Repository: `C:\Users\91944\tp_crm\tp_crm`.

**Another agent (Claude Code) is working in the same folder at the same time** on the Super Admin panel and CRM completion.
On 22 Oct a parallel agent overwrote `public/js/app.js` (26,000 lines) with an old, truncated copy and replaced
`routes/auth.js` with an old version that removed security controls. The server could not start and a day of work had to
be rebuilt. The rules in sections 1 and 2 exist to prevent that and are not optional.

## 1. Hard rules (break one = stop and report)

1. **Never write a whole existing file.** No full-file write, "replace file contents", regenerate, reformat or "restore"
   of a file that already exists. Change existing files only with small targeted edits (exact old text -> new text).
   New files you create are yours to write in full.
2. **Re-read immediately before every edit.** Claude may have changed the file minutes ago. Edit only what you just read.
3. **After every edit to an existing file:** run `node --check <file>` (JS) and compare the line count with what it was
   before your edit. If the file no longer parses, or lost more lines than you deliberately removed, undo your own edit
   right away and report it.
4. **At the start of every work session** run, and save the output to `docs/it-admin/SESSION_LOG.md`:
   `git status --short` and `node --check` on `server.js`, `routes/*.js`, `services/*.js`, `middleware/*.js`, `db/*.js`,
   `public/js/*.js`, plus `wc -l public/js/app.js routes/auth.js`. If anything already fails to parse, **stop and report;
   do not fix files you did not change.**
5. Git: no commit, push, stash, reset, clean, checkout, restore, rebase or amend. Do not stage files.
6. Never delete, rename or move a file you did not create. Never delete `%TEMP%\.technopac-test-root`.
7. Do not stop, restart or kill the servers on localhost:4000 or localhost:5000 (the user has live sessions there).
8. Never open the real database (`db/technopac.db` or any `DATABASE_PATH`). Tests use isolated databases only (section 6).
9. Never print, log, return or commit a secret (passwords, tokens, API keys, webhook secrets, `JWT_SECRET`,
   `IMAP_ENCRYPTION_KEY`, `.env` contents). Do not read `.env` except to check whether a key name exists.
10. Do not contact live providers (WhatsApp, Exotel, SMTP/IMAP, IndiaMART, Justdial, Alibaba). Health checks you build must
    work without credentials and report "not configured" honestly.
11. HRMS work is paused by the product owner. Do not change HRMS files (`routes/hrms*.js`, `services/hrms*.js`,
    `public/hrms*.html`, `public/js/hrms*.js`, `public/css/hrms*.css`).

## 2. File ownership

**Do not edit (owned by Claude / security-critical).** If you need a change here, write it up in
`docs/it-admin/INTEGRATION_REQUESTS.md`: file, exact change, why, and which of your tests needs it. Claude will apply it.

- `public/js/app.js`, `public/index.html` (except the two insertions allowed below)
- `routes/auth.js`, `middleware/auth.js`, `services/secret-crypto.js`
- `db/index.js`, `db/schema.sql`, `db/migration-backups.js`
- `services/rbac-discount-engine.js` (permission matrix and role catalogue), `services/discount-policy-validation.js`
- `routes/settings.js`, `routes/admin.js`, `routes/export.js`, `routes/quotations.js`, `routes/orders.js`,
  `routes/reports.js`, `routes/accounts.js`, `routes/collections.js`
- `test/_bootstrap.js`, and every existing test file
- `docs/super-admin/*`, `docs/SALESMAN_PANEL_CHECKLIST.md`

**Yours (create freely):**

- `routes/it-admin.js`, mounted at `/api/it-admin`
- `services/it-admin-*.js` (health, integrations status, duplicates, job and log views)
- `public/js/it-admin.js`, `public/css/it-admin.css`
- `test/it-admin-*.js` (all isolated, see section 6)
- `docs/it-admin/*` (gap analysis, plan, traceability, test evidence, SESSION_LOG.md, INTEGRATION_REQUESTS.md)

**Shared files where small, additive insertions are allowed.** At most these three; re-read first, follow rule 3, and
record each in SESSION_LOG.md:

- `server.js`: one line `app.use('/api/it-admin', require('./routes/it-admin'));` directly after the existing
  `app.use('/api/admin', require('./routes/admin'));` line (it is already behind `requireAuth` + `requirePasswordChanged`).
- `public/index.html`: one `<link>` for `css/it-admin.css`, one `<script src="/js/it-admin.js">` placed after the existing
  `app.js` script tag, and one empty container `<div id="itAdminRoot" class="view" hidden></div>` next to the other views.
  The navigation button and the view switch go through INTEGRATION_REQUESTS.md, because they live in app.js.

**Database tables:** create only new tables named `it_admin_*`, with `CREATE TABLE IF NOT EXISTS` inside an
`ensureSchema()` in your own service, called once on first use (the pattern in `services/hrms-work.js`). Additive only:
no `ALTER` or `DROP` on existing tables, and no data rewrites. A unique index must never be able to stop the server from
starting (wrap it in try/catch with a warning).

## 3. What already exists (reuse it, do not duplicate)

Inspect these before designing anything, and record what you found in `docs/it-admin/GAP_ANALYSIS.md`.

- **Role:** `crm_admin` already exists ("CRM / IT Administrator", department IT & Systems, 0% discount, no margins) in
  `services/rbac-discount-engine.js` (`ROLE_CATALOG`, `DEFAULT_PERMISSION_MATRIX`). Do not create a new role or tier.
- **Permission checks:** `requireAuth`, `requireTier(...)`, `requireModulePermission(module, action | [actions])`,
  `requireExportPermission` in `middleware/auth.js`; per-user overrides are already applied there.
  `GET /api/settings/my-permissions` returns `{modules, panels}` for the UI.
- **User management (already enforced on the server, verified by tests):** `GET/POST /api/auth/users`,
  `PATCH /api/auth/users/:id`. crm_admin cannot create or edit a Super Admin, cannot set `role: 'admin'`, and the last
  active Super Admin cannot be removed (409). These are gated by the matrix module `user_role_management` (crm_admin
  default V/C/E/R). Build the IT Admin user screens **on these endpoints**; do not write a second user API.
- **Permission matrix:** `GET/PUT /api/settings/rbac-matrix`. When crm_admin calls PUT, commercial cells and its own rights
  are ignored (`ignored` in the response). Reuse it; do not bypass it.
- **Audit:** `audit(actorId, action, entityType, entityId, detailsObject)` from `routes/audit-log.js` (pass an object, not
  a JSON string). The **full audit trail is Super Admin only** (`/api/admin/*` is `requireTier('super_admin')`). The IT
  Admin may get a **sanitised technical log view** (configuration, integration, job, security events with details redacted),
  built in your own route.
- **System health and workers:** `services/system-status.js` (15 background workers), `GET /api/admin/system-health`
  (Super Admin only). Read the service functions from your own route; do not change admin.js.
- **Integrations:** `PATCH /api/settings/integrations` (Super Admin only; secrets encrypted with `services/secret-crypto.js`,
  refused if the encryption key is missing). For the IT Admin: show status, completeness and last success/failure from
  existing data, and mask secrets (show only "set" / "not set"). Saving integration credentials stays Super Admin unless
  management approves otherwise: list it as a decision.
- **Backups:** `POST /api/export/backup` and `GET /api/export/backups` (Super Admin only), and `scripts/daily-backup.js`.
  For the IT Admin, build a read-only backup history and status view. **No restore feature** in this task: document the
  required safeguards as remaining work.
- **CSV exports:** any export you add must use the formula guard (prefix `'` before a leading `= + - @`, tab or CR), as
  `csvEscape` in `routes/export.js` does.
- **Escaping:** every value rendered into HTML must go through `escapeHtml` (and `escJsAttr` inside inline handlers).
  Customer names arrive from public forms, so this is a stored-XSS risk.

## 4. Decisions already made (do not reverse them)

- crm_admin gets **403 on the price list** and never sees purchase cost or margin (requirements doc 2.2 and 7.3; S4).
- crm_admin cannot approve discounts, quotations, payments, expenses or any financial item; cannot see bank details,
  payroll or salary; cannot read the full audit trail; cannot create a Super Admin or raise its own rights.
- No impersonation for the IT Admin. Existing "view as user" is Super Admin only and stays that way.
- Do not invent business values (percentages, prices, terms, SLAs). If a value is needed and not in the code or the
  requirements document, show "not configured" and list it as a management decision.

## 5. Scope for this task (CRM only)

Build these sections of the brief, on real data, each with loading, empty, error and permission-denied states:

1. Overview (active/inactive users, integration status counts, failed jobs, recent technical events, last backup).
2. Users, roles and branch access (on the existing `/api/auth/users`; role templates limited to non-privileged tiers).
3. Integrations status (configured / not configured / failing / health check unavailable, never a fake "connected").
4. System health and background jobs (from `services/system-status.js`).
5. Technical logs (sanitised, filterable, paged).
6. Backup history (read-only).
7. Duplicate-record review (find candidates only; **no merge or delete**; show only fields the user may already see).

Defer and list as remaining work: field/workflow builders, maintenance mode, restore, and retry of failed operations
(unless an existing safe, idempotent retry already exists in the code).

## 6. Tests

- Every new test uses `const tb = require('./_bootstrap'); tb.setup({ name: 'it-admin-...', isolate: true });` then
  `tb.initIsolatedDb()` and `tb.startTestServer(...)`, and `await db.stageMigrationsPromise` before starting and before
  closing. Print `PASS:` / `FAIL:` lines and `TOTAL: n | PASSED: p | FAILED: f`, and set `process.exitCode`.
- Required checks: crm_admin can open its endpoints; every other tier gets 403; crm_admin gets 403 on the price list,
  `/api/admin/*`, `/api/accounts/*`, payroll, approvals and discount decisions; no secret value appears in any response;
  privilege escalation attempts (create Super Admin, set role admin, grant itself matrix rights) fail; and stored-XSS
  payloads in names render as text in your screens.
- **Never run:** phase1/phase3 service-engineer suites, frontend-expenses-pilot-verification, jwt-secret-rotation-verification,
  phase2-service-lifecycle-verification, mfa-and-feedback-security.test.js, workflow-extensions-verification.js,
  exotel-live, exotel-readiness, live-smoke-test, pwa-verification, `scripts/hrms-performance-verification.js`,
  `scripts/browser-uat-hrms-performance.js`, `scripts/audit_existing_hrms.js`.
  Before running any existing suite, confirm it uses `isolate: true` or an in-memory database.
- Run your own suites, plus these regression suites (they cover areas you touch):
  `super-admin-requirements-verification.js`, `super-admin-matrix-enforcement-verification.js`,
  `rbac-discount-verification.js`, `sprint1-security-rbac-verification.js`, `role-access-verification.js`,
  `all-roles-landing-browser.test.js`, `xss-sweep-browser.test.js`.
- Never weaken an assertion in an existing test. If one contradicts your work, stop on that item and report it.

## 7. Report at the end (and in docs/it-admin/TEST_EVIDENCE.md)

Files created; the exact insertions in server.js and index.html; routes and APIs; how the separation of business and
technical rights is enforced (with the test that proves each point); tables created; commands run with exact totals;
pending INTEGRATION_REQUESTS; decisions needing management approval; anything you found broken that you did not cause.
Do not commit. Stop and wait for review.
