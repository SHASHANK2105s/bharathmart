# Panel agent rules (Technopac CRM, from 24 Oct 2026)

Two workers build role panels in parallel: **Claude** (sales panels and integration owner) and **one panel agent**
(service and marketing panels). These rules stop the two from breaking each other's work. If a rule blocks you,
stop and write an integration request (section 4). Do not work around the rule.

## 1. Your files (you may create and edit only these)

| Purpose | File |
|---|---|
| API for the service panels | `routes/service-panel.js` (mounted at `/api/service-panel`) |
| API for the marketing panels | `routes/marketing-panel.js` (mounted at `/api/marketing-panel`) |
| Screen code | `public/js/service-panel-ui.js`, `public/js/marketing-panel-ui.js` (already loaded by index.html, after app.js) |
| Styles | `public/css/service-panel.css`, `public/css/marketing-panel.css` (already loaded) |
| Business logic | New files under `services/` whose names start `service-panel-` or `marketing-panel-` |
| Tests | New files under `test/` whose names start `service-panel-` or `marketing-panel-` |
| Integration requests | New files under `docs/integration-requests/` |

The stubs, mounts, `<script>` tags and `<link>` tags already exist. You never need to touch the shared files.

## 2. Files you must NOT edit

You may read these files. Never write to them:
- `public/js/app.js`
- `public/index.html`
- `public/css/style.css`
- `server.js`
- `db/index.js`
- `db/schema.sql`
- `middleware/*`
- `test/_bootstrap.js`
- every existing `routes/*.js` and `services/*.js`
- every file another worker created, including `sh-*`, `state-head-*`, `team-tracker-*`, `quotation-*`, `commercial-exceptions*`, `it-admin*`, `sa-*` and `calling-policy.js`

If you need a change in one of them, write an integration request (section 4).

**Database changes.** If you need a new table or column, create it in your own service file:
- use `CREATE TABLE IF NOT EXISTS` or a guarded `ALTER TABLE ... ADD COLUMN` (check `PRAGMA table_info` first);
- run it once when the file is loaded, inside try/catch;
- changes are additive only: never drop, rename or rewrite existing data.

## 3. Safety rules (non-negotiable)

- **Git and deployment.** Never commit, push, deploy, reset, stash or restore. Never delete or overwrite a file you did not create.
- **Database.** Never open or modify the real database `db/technopac.db`. Tests use the isolated harness only: `tb.setup({ name, isolate: true })`, then `tb.initIsolatedDb()`, then `tb.startTestServer()`. Always `await db.stageMigrationsPromise`.
- **Servers.** Do not stop or restart anything on localhost:4000 or 5000. The owner uses them.
- **Suites you must never run:**
  - phase1 / phase3 service-engineer suites
  - `phase2-service-lifecycle-verification`
  - `frontend-expenses-pilot-verification`
  - `jwt-secret-rotation-verification`
  - `mfa-and-feedback-security.test.js`
  - `workflow-extensions-verification.js`
  - `exotel-live*`, `exotel-readiness*`
  - `live-smoke-test`
  - `pwa-verification`
  - anything under `scripts/` that mentions hrms
- **HRMS** is out of scope.
- **Security, on the server.** Every endpoint checks the role and the data scope on the server. Use `requireModulePermission(module, letter)` from `middleware/auth` and the existing visibility helpers (`visibleLeadsFilter` from routes/leads, `complaintVisible` from routes/service-complaints, `amcVisible`), then add your own scope checks on top. Hiding something on screen is not security.
- **Confidential money data.** Never show margins, purchase cost or supplier rates to roles the spec does not allow.
- **XSS.** Escape every value placed in HTML with `escapeHtml()`. Test with a `<img src=x onerror=...>` customer name.
- **No invented business values** (percentages, prices, SLA hours, targets). If a setting is not configured, show "Not configured", never a made-up default.
- **Calling.** Only `sales_engineer`, `inside_sales`, `service_engineer`, `support` and `amc_coordinator` may call (`services/calling-policy.js`). Reuse the existing dialler; never build a new one or change who can call.
- **Activation.** A panel activates only for its own tiers; every other role must see no change. Copy the pattern in `public/js/sh-quotations-ui.js`: a MutationObserver on the view, a `wasActive` guard, a root element inserted first, and CSS that hides the legacy children.
- **Shared files.** Before editing any of your files, re-read it. After every step, run `node --check` on each JS file you changed.

## 4. Integration requests

Write a file `docs/integration-requests/<date>-<panel>-<topic>.md` with:
- what is needed;
- the exact file and the exact lines to add;
- why;
- how to test it.

Then continue with work that does not depend on it. Claude applies requests once a day.

## 5. Definition of done (per panel)

1. Server API scoped to the role, with permission checks and audit entries for every change.
2. Screen in the CRM's current visual style: KPI row, filters, work queue table with tabs and pagination, details panel and actions. Matches the owner's mockup if one is provided. Works at 1440 px and 390 px with no horizontal page scroll.
3. A test file that proves:
   - the role sees only its own scope;
   - other roles are refused;
   - every action works through the real API;
   - XSS is safe;
   - there are no console errors (headless Chrome, CDP, like `test/state-head-enquiries-browser.test.js`).
4. A short report: files created, endpoints, test totals (exact numbers), open questions.

**Test users.** Fixture users for service and marketing tiers do not exist in the harness. Insert them in your test, as `test/calling-roles-browser.test.js` does. The available fixtures are `users.serviceKA`, `users.serviceTN`, `users.admin`, `users.rajesh` and `users.shKA`.
