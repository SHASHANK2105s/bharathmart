# Sales Opportunity Demo Panel — 10 December 2026

## Purpose and existing functionality reused

The Sales Opportunity Panel is a separate, least-privilege demo workspace for handling assigned enquiries through initial qualification and a State Head handover. It uses the existing CRM lead records and shared call history, follow-up tasks, quotation-request controls, field-visit scheduling and State Head sales-workflow services. It does not create a second customer database or replace the Sales Engineer panel.

The existing Sales Engineer experience remains available at its current route with its payment and order workflow. The new `sales_opportunity` tier is separate; it does not inherit Sales Engineer quotation, discount, order or Accounts permissions. The regular Super Admin tier can access the dedicated panel for demo assignment, while its normal panel selection remains Super Admin.

## New screens and workflow

- A separate `/salesopportunity` panel and navigation, with dashboard, assigned enquiries, follow-ups, requests and handover views.
- Assigned enquiry list and details are scoped on the server to the employee's allowed records. Employees can record genuine calls and permitted customer activities in the shared CRM history.
- Requirements can be saved in stages. Lead classification requires a reason and is audited.
- Quotation preparation is requested and reviewed through the existing authorization boundary. This role cannot create or approve a quotation or discount.
- Field visits are requests until the State Head schedules them; only then is a shared visit created.
- Follow-ups use the shared Tasks API.
- A HOT handover captures qualification, interaction summary, objections, quotation and visit status, next step and supporting-document notes. The State Head can accept or return it with a reason. On acceptance, State Head becomes primary owner; the original employee keeps read-only tracking. Return restores the original owner. Workflow and ownership history are retained.
- Super Admin can assign an open, same-state demo lead to an eligible Sales Opportunity employee with a reason and assignment history.
- Existing Google Ads and Meta Ads source labels are displayed from lead records. This work does not verify live delivery from either provider.

## Backend and data changes

- Added `sales_opportunity_requests` as an additive table, initialized safely with `CREATE TABLE IF NOT EXISTS` by the panel service and represented in `db/schema.sql`.
- Added the `/api/sales-opportunity-panel` routes and mounted them in `server.js`. Direct API checks enforce role, ownership and State Head state scope.
- Added the `sales_opportunity` role catalog and permission matrix. Payment, Accounts, order, quotation creation and discount approval remain denied.
- Reused the existing `sales_workflow_cases` and `sales_workflow_events` model. HOT acceptance records owner transfer and snapshot data; return preserves history and restores ownership.
- Requirement lookup reads the current schema's `technical_data.requirement_form` and related stored fields.
- Added `test:sales-opportunity-panel` and an isolated HTTP integration test using disposable records.

## Main files

- `config/panels.js`
- `middleware/auth.js`
- `routes/auth.js`
- `routes/sales-opportunity-panel.js`
- `server.js`
- `services/rbac-discount-engine.js`
- `services/sales-opportunity-panel.js`
- `services/sales-opportunity-workflow.js`
- `db/schema.sql`
- `public/index.html`
- `public/css/sales-opportunity-panel.css`
- `public/js/sales-opportunity-panel-ui.js`
- `test/sales-opportunity-panel-verification.js`
- `package.json`

The shared repository already had extensive unrelated local changes before this work. No unrelated panel was intentionally modified for this demo panel; review the existing working tree before staging anything.

## Verification

On 10 December 2026, the isolated Sales Opportunity HTTP/API integration suite passed **23/23**. It covers role access, ownership scope and direct API denial, call recording, saved requirements and classification, quotation and visit requests, follow-up creation, handover acceptance and read-only support access, handover snapshot retention, State Head scope and return, Super Admin assignment, and Google/Meta source labels. Its database and records are disposable.

Related existing isolated checks already run during this task:

- Sales Engineer call workflow: **22/22 passed**.
- Inside Sales structured-location and correction workflow: **50/50 passed**.
- Finance guard: **3/3 passed**.
- Inside Sales policy guards: **8/8 passed**.

The above totals are separate suites; the current demo-panel suite is 23/23. The aggregate across these five suites is **106/106**.

## Blocked checks and remaining gaps

- Existing role-access and Inside Sales desk suites could not start child server processes in this environment (`spawn EPERM`). They are blocked by process-launch restrictions, not counted as passing.
- Browser screenshot/crawl could not launch Chrome/CDP (`spawn EPERM`). Therefore desktop/mobile visual verification and a clean panel crawl have **not** been demonstrated. The panel is not declared fully browser-verified or production-ready.
- Google Ads and Meta Ads provider delivery was not exercised; this panel only displays records/source values already in CRM.
- No Sales Opportunity employee account was created. An authorized administrator must provision a user with the `sales_opportunity` tier through the existing user-management flow before sign-in testing.
- The user's CRM server on port 5000 was not stopped or restarted, and no production/live database was modified. Because the owner's server was left untouched, it may need its normal controlled restart to load the new panel route and frontend assets.
- No commit, push or deployment was performed.

## Controlled manual verification

1. Ask an existing Super Admin to provision a disposable employee with the `sales_opportunity` tier and the intended branch/state scope.
2. Open `http://localhost:5000/salesopportunity` after the local development server has been restarted through the owner's usual process.
3. Confirm the employee sees only assigned records. Try an out-of-scope lead URL and confirm the API refuses access.
4. Record a test call, save incomplete requirements, classify with a reason, schedule a follow-up, and submit quotation and field-visit requests.
5. As a same-state State Head, approve the quotation preparation request, schedule the visit, accept one HOT handover and return another with a reason. Confirm the original employee can track but cannot edit an accepted handover.
6. Confirm the Super Admin can assign a same-state disposable lead with a mandatory reason; confirm the demo employee cannot access that assignment endpoint.
7. Verify payment, order, quotation creation and discount controls remain denied for the demo role, while an existing Sales Engineer account still follows its old workflow.

Do not use real customer records for this verification.
