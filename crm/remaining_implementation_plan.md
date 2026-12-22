# Technopac CRM & HRMS — Remaining Implementation Plan

> **Audit Baseline**: 12 October 2026  
> **Prioritization Order**:  
> 1. **Security, Package Hygiene & Data Integrity (P0 — Sprint 1)**  
> 2. **Critical Business Workflows (P1 — Sprint 2)**  
> 3. **Daily Sales Tracker (DSR), Reporting & Usability (P1/P2 — Sprint 3 & Sprint 4)**

---

## Executive Effort & Dependency Summary

| Sprint | Focus Area | Priority | Tasks | Estimated Effort | Key Dependencies |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Sprint 1** | Security, Package Hygiene, RBAC Middleware & HRMS Integrity | **P0 (Blocker)** | 8 Tasks | **20 Hours** | None — must execute first before any feature work |
| **Sprint 2** | Quotation PDF/Order Math, High-Value/Floor Rules, Service & HRMS Bugs | **P1 (High)** | 8 Tasks | **24 Hours** | Depends on Sprint 1 RBAC & scope unification |
| **Sprint 3** | Unified Daily Sales Tracker (DSR) + Excel Export & Multi-Item Quotes | **P1/P2** | 5 Tasks | **18 Hours** | Depends on Sprint 2 commercial schema updates |
| **Sprint 4** | Geofence UI, Route Plan, Marketing Calendar & External Credentials | **P2 (Medium)** | 5 Tasks | **14 Hours** | External SMTP/WhatsApp/Webhook credentials from IT |
| **TOTAL** | **Full Production Readiness Remediation** | — | **26 Tasks** | **76 Hours (~9.5 Person-Days)** | — |

```mermaid
flowchart LR
    S1["Sprint 1 (20h)\nSecurity, Hygiene, RBAC & Scopes"] --> S2["Sprint 2 (24h)\nQuote PDF/Order Math, Service & HRMS Fixes"]
    S2 --> S3["Sprint 3 (18h)\nDaily Sales Tracker (DSR) & Multi-Item Quotes"]
    S3 --> S4["Sprint 4 (14h)\nGeofence UI, Route Plans & Live Integrations"]
```

---

## Sprint 1: Security, Package Hygiene, RBAC Runtime & Data Integrity (P0 — 20 Hours)

### Task 1.1: Package Sanitization & Production Secret Hardening (2 Hours)
- **Target Files**:
  - [`.gitignore`](file:///c:/Users/91944/tp_crm/tp_crm/.gitignore)
  - [`.env.example`](file:///c:/Users/91944/tp_crm/tp_crm/.env.example#L43)
  - [`middleware/auth.js`](file:///c:/Users/91944/tp_crm/tp_crm/middleware/auth.js#L3)
  - [`server.js`](file:///c:/Users/91944/tp_crm/tp_crm/server.js#L36)
  - [`db/index.js`](file:///c:/Users/91944/tp_crm/tp_crm/db/index.js#L669-L684)
- **Action**:
  1. Remove live databases, backups (`db/*.bak*`, `db/backups/*`, `db/technopac_backup_*.db`), browser profiles (`db/chrome_unified_*`), `scratch/` password-check scripts, `safe_checkpoint_backup_20261009/`, and `tp_crm.zip` from distribution packages.
  2. Replace the static `IMAP_ENCRYPTION_KEY` in `.env.example:43` with a placeholder (`<generate-64-char-hex-key>`).
  3. Throw a startup error in `middleware/auth.js:3` and `server.js:36` if `NODE_ENV === 'production'` and `JWT_SECRET` or `SESSION_SECRET` is missing.
  4. Guard demo user seeding (`suresh@technopac.com`, `kiran@technopac.com`, `nitin@technopac.com`) in `db/index.js:669-684` behind `process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_USERS === 'true'`.
- **Acceptance Criteria**: Server refuses to boot in production with fallback secrets; no demo users are seeded in production; clean package contains zero `.db`, `.env`, or customer upload files.

### Task 1.2: Wire `requireModulePermission(moduleKey, action)` Across All 28 Route Files (4 Hours)
- **Target Files**:
  - [`middleware/auth.js`](file:///c:/Users/91944/tp_crm/tp_crm/middleware/auth.js)
  - [`services/rbac-discount-engine.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/rbac-discount-engine.js#L792-L805)
  - All route files in `routes/*.js`
- **Action**:
  1. Export an Express middleware `requireModulePermission(moduleKey, action)` in `middleware/auth.js` that invokes `checkModulePermission(req.user, moduleKey, action)` and returns `403` when denied.
  2. Add `management_viewer` (`Level 85`, `all_india`, read-only on all modules) to `TIERS` (`middleware/auth.js:11-16`) and `ROLE_CATALOG`, and add `sales_director` to `ROLE_CATALOG`.
  3. Wire `requireModulePermission` into `leads.js`, `quotations.js`, `orders.js`, `service.js`, `service-complaints.js`, `amc.js`, `spares.js`, `dealers.js`, `marketing.js`, `reports.js`, `expenses.js`, `feedback.js`, `tasks.js`, `machines.js`, `users.js`, `settings.js`, and `hrms.js`.
- **Acceptance Criteria**: Toggling any permission checkbox in `#view-admin` immediately grants or revokes access on the corresponding API endpoint for all 19 roles.

### Task 1.3: Unlock New Role Tiers in Module `MANAGEMENT_TIERS` & Route Guards (4 Hours)
- **Target Files**:
  - [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L106-L107): Add `'hr_admin'` to `HR_ADMIN_TIERS` and `MANAGEMENT_TIERS`; add `'sales_head'` and `'sales_director'` to `MANAGEMENT_TIERS`.
  - [`routes/service-complaints.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/service-complaints.js#L25): Add `'service_manager'`, `'amc_coordinator'`, `'crm_admin'` to `MANAGEMENT_TIERS` and `complaintMutable` (`lines 58-63`).
  - [`routes/amc.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/amc.js#L24): Add `'service_manager'`, `'amc_coordinator'`, `'sales_head'`, `'crm_admin'` to `MANAGEMENT_TIERS` (`scopedManagement` at `lines 79-118`).
  - [`routes/marketing.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/marketing.js#L19): Add `'marketing_manager'`, `'sales_head'`, `'crm_admin'` to `MANAGEMENT_TIERS` and `PATCH /api/marketing/:id/decision` (`line 191`).
  - [`routes/leads.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/leads.js#L1184): Add `'inside_sales'`, `'sales_head'`, `'crm_admin'` to `POST /api/leads/:id/assign` (`line 1184`) and `TECH_DATA_WRITE_TIERS` (`line 1255`).
  - [`routes/orders.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/orders.js#L134-L138): Add `'accounts'`, `'purchase_stores'`, `'sales_head'`, `'sales_director'`, `'crm_admin'` to `visibleOrder` (`lines 134-138, 189-192`), allow `'accounts'` on `POST /api/orders/:id/confirm` (`line 366`), allow `'purchase_stores'` on dispatch routes, and allow `'service_manager'` on installer assignment (`line 498`).
  - [`routes/spares.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/spares.js#L15), [`routes/dealers.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/dealers.js#L21), [`routes/reports.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/reports.js#L15), [`routes/expenses.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/expenses.js#L25), [`routes/export.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/export.js#L18), [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js#L836-L837).
- **Acceptance Criteria**: Automated role-access matrix test passes for all 19 roles across their primary endpoints.

### Task 1.4: Complete `team_wise` Data Scope Enforcement Across All Modules (3 Hours)
- **Target Files**:
  - [`routes/branch-scope.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/branch-scope.js#L89-L124)
  - [`routes/leads.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/leads.js#L100-L107)
  - `routes/orders.js`, `routes/service-complaints.js`, `routes/amc.js`, `routes/tasks.js`, `routes/spares.js`, `routes/dealers.js`, `routes/marketing.js`, `routes/reports.js`, `routes/expenses.js`
- **Action**:
  1. Update `resolveBranchScope(user)` in `routes/branch-scope.js:89-124` to return `{ kind: 'team', userIds: getTeamUserIdsRecursive(user.id) }` when `user.access_scope === 'team_wise'`.
  2. Update `managementScopeAllows(req.user, lead)` in `routes/leads.js:100-107` to check `getTeamUserIdsRecursive(req.user.id).includes(Number(lead.assigned_to))`.
  3. Update SQL `WHERE` clause builders across all modules to filter by `IN (${teamUserIds})` when `scope.kind === 'team'`.
- **Acceptance Criteria**: A user with `access_scope = 'team_wise'` can view and update records belonging to themselves and their direct/indirect reports across Leads, Quotations, Orders, Tasks, Service, AMC, Expenses, and Reports, and receives `403` on non-team records.

### Task 1.5: Enforce Section 5 User Security Flags at Runtime (2 Hours)
- **Target Files**:
  - [`routes/export.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/export.js#L18) & [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L8598)
  - [`routes/auth.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/auth.js#L140-L195)
  - [`routes/quotations.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/quotations.js#L540)
  - [`routes/dealers.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/dealers.js#L47-L60)
- **Action**:
  1. Block CSV/Excel downloads (`HTTP 403`) whenever `Number(req.user.export_allowed) === 0`.
  2. Block mobile User-Agent login (`HTTP 403`) when `Number(user.mobile_access) === 0`.
  3. Enforce `req.user.financial_approval_limit` when approving quotations/orders (`total_amount > req.user.financial_approval_limit` escalates to higher tier).
  4. Scope `dealer_partner` users strictly to `dealer_id = req.user.dealer_id`.
- **Acceptance Criteria**: Setting `export_allowed = 0` immediately blocks `/api/export/*` and `/api/hrms/reports/export`; `dealer_partner` only sees their own dealer records.

### Task 1.6: Secure All Static Upload Subdirectories (1.5 Hours)
- **Target Files**:
  - [`server.js`](file:///c:/Users/91944/tp_crm/tp_crm/server.js#L89-L96)
  - [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L8796-L8854)
- **Action**:
  1. Remove `app.use('/uploads', requireAuth, express.static(...))` in `server.js:96`.
  2. Route `/uploads/:subfolder/:filename` through a unified RBAC file handler covering `quotations`, `orders`, `order-approvals`, `lead-documents`, `technical-data`, `banners`, `selfies`, `bills`, `avatars`, `resumes`, and `expenses`.
- **Acceptance Criteria**: Cross-branch or unauthorized roles receive `403 Forbidden` when requesting another branch's uploaded quotation PDF, PO attachment, or TIDS drawing.

### Task 1.7: Block HRMS Self-Approval on Targets, Performance, Rewards & Payroll (2 Hours)
- **Target Files**:
  - [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L2791-L2810) (`POST /api/hrms/targets`, `POST /api/hrms/adjust` at `line 3291`, `POST /api/hrms/submit-review` at `line 3340`, `POST /api/hrms/payroll/structures` at `line 8040`, `POST /api/hrms/payroll/adjustments` at `line 8245`)
  - [`services/hrms-rewards.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/hrms-rewards.js#L859-L908) (`decideRedemptionRequest`)
  - [`services/payroll-engine.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/payroll-engine.js#L684-L695) (`decideAdjustment`)
- **Action**: Add `if (Number(targetUserId) === Number(req.user.id)) return res.status(403).json({ error: 'Self-approval is not permitted' });` across all 6 endpoints.
- **Acceptance Criteria**: Any manager/admin attempting to approve their own target, scorecard, reward redemption, salary structure, or payroll adjustment receives `403 Forbidden`.

### Task 1.8: Remove Hardcoded Dummy Statutory Strings (`ABCPK1234D`) from Payroll (1.5 Hours)
- **Target Files**:
  - [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L8136-L8139)
  - [`services/payroll-engine.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/payroll-engine.js#L477-L480) (`lines 477-480, 1121-1129`)
- **Action**: Replace hardcoded `'ABCPK1234D'`, `'100984512390'`, and `'*********4321'` fallbacks with `null` in DB writes and `'Not Provided'` in payslip PDF rendering.
- **Acceptance Criteria**: Creating a salary structure without PAN/UAN/Bank stores `NULL` in `employee_salary_structures` and displays `'Not Provided'` on the PDF payslip.

---

## Sprint 2: Critical Business Workflows — Quotations, Orders, Service & HRMS Bugs (P1 — 24 Hours)

### Task 2.1: Fix Quotation PDF Double-Division Math & Render Full Commercial Breakdown (3 Hours)
- **Target Files**:
  - [`services/pdf-generator.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/pdf-generator.js#L152-L161)
  - [`routes/quote-portal.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/quote-portal.js#L105) (`lines 105, 161`)
- **Action**:
  1. In `services/pdf-generator.js:152-161`, stop dividing `q.amount` by `1.18`. Render `q.qty || 1`, `q.base_selling_price`, `q.discount_pct`, `q.discount_amount`, `q.net_price_before_tax`, `q.tax_pct`, `q.tax_amount`, and `q.total_amount`.
  2. Update `/q/:token` in `routes/quote-portal.js` to display the itemized Base Price, Discount, Net Taxable Value, GST, and Grand Total.
- **Acceptance Criteria**: Downloaded Quotation PDF and `/q/:token` public page match the exact rupee figures stored in `quotations`.

### Task 2.2: Persist Full Commercial Breakdown on Quotation-to-Order Conversion (2.5 Hours)
- **Target Files**:
  - [`db/index.js`](file:///c:/Users/91944/tp_crm/tp_crm/db/index.js) (`orders` schema migration)
  - [`routes/quotations.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/quotations.js#L978-L988) (`POST /api/quotations/:id/win`)
  - [`routes/orders.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/orders.js)
- **Action**: Add `quotation_id`, `base_selling_price`, `discount_pct`, `discount_amount`, `net_price_before_tax`, `tax_pct`, `tax_amount`, and `total_amount` to `orders`, and populate `orders.amount = String(q.total_amount)` on conversion.
- **Acceptance Criteria**: Converting an approved quotation creates an order with the GST-inclusive `total_amount` and preserves all discount and tax columns.

### Task 2.3: Enforce `high_value_threshold` Escalation & Machine `min_selling_price` Floor (2.5 Hours)
- **Target Files**:
  - [`services/rbac-discount-engine.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/rbac-discount-engine.js#L721-L786) (`evaluateDiscountPolicy`)
  - [`routes/quotations.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/quotations.js#L230-L290)
- **Action**:
  1. In `evaluateDiscountPolicy`, check if `total_amount >= policy.high_value_threshold` (`₹25,00,000`) and escalate to `sales_director` / `super_admin` if the creator is below that tier.
  2. When `machine_id` is linked on a quotation, check `netUnitSellingPrice < machine.min_selling_price` and route to `super_admin` approval.
- **Acceptance Criteria**: A quotation above ₹25,00,000 or below machine floor price automatically enters `pending_approval` even if `discount_pct === 0`.

### Task 2.4: Build Service Repair / Spare Estimate Workflow (4 Hours)
- **Target Files**:
  - [`routes/service-complaints.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/service-complaints.js)
  - [`routes/quotations.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/quotations.js)
  - [`public/index.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/index.html) & [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js)
- **Action**: Allow `service_engineer` and `service_manager` to generate a Service Repair / Spare Estimate directly from a breakdown complaint (`complaint_id` link), compute spare + labor + GST total, apply discount approval rules, and generate a downloadable Repair Estimate PDF.
- **Acceptance Criteria**: Service Engineer can create a repair estimate from `#view-service-complaints`, route it for Service Manager/Branch Manager approval if discounted, and download the PDF once approved.

### Task 2.5: Public Customer Feedback Link & Unlinked Complaint Feedback Support (3 Hours)
- **Target Files**:
  - [`routes/feedback.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/feedback.js#L28) (`lines 28, 75`)
  - [`server.js`](file:///c:/Users/91944/tp_crm/tp_crm/server.js)
- **Action**:
  1. Remove the `if (!complaint.lead_id) return null;` guard in `routes/feedback.js:28` so standalone service tickets generate `feedback_requests` with a secure `public_token`.
  2. Add a public unauthenticated customer page `GET /feedback/:token` and `POST /feedback/:token` for customers to submit 1–5 star ratings and remarks directly.
- **Acceptance Criteria**: Closing any installation or service ticket generates a shareable `/feedback/:token` URL that a customer can submit without a staff login.

### Task 2.6: Fix HRMS Performance Engine Scoped Feedback & Category Alias Bugs (3 Hours)
- **Target Files**:
  - [`services/performance-engine.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/performance-engine.js#L575-L585) (`lines 575-585, 746-755`)
  - [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L3277-L3330)
  - [`public/js/hrms-app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/hrms-app.js#L2744-L2879)
- **Action**:
  1. Filter `feedback_requests` in `services/performance-engine.js:575-585` by `assigned_engineer_id = user.id` and `strftime('%Y-%m', submitted_at) = month`.
  2. Normalize adjustment category aliases (`attendance_punctuality -> attendance`, `target_achievement -> targets`, `quality_of_work -> quality`) in `routes/hrms.js:3277` before saving.
  3. Fix `hasAdj('<cat>')` in `public/js/hrms-app.js:2744-2879`.
- **Acceptance Criteria**: Each Service Engineer receives their own monthly customer rating score; score adjustments using either short or long category keys recalculate `final_score` and display the `Adjusted` badge in the UI.

### Task 2.7: Strip Hardcoded Demo Data (`Rajesh Kumar`) from `public/js/hrms-app.js` (3 Hours)
- **Target Files**:
  - [`public/js/hrms-app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/hrms-app.js#L4388-L4937) (`lines 4388-4937` and `lines 8576-8900`)
- **Action**:
  1. Delete `ATT_MONTH_CONFIGS` (`lines 4388-4465`), synthetic row generators (`lines 4520-4680`), and the Oct 1–10 date filter (`line 4927`).
  2. Delete `fvReferenceVisitsByMonth` (`lines 8576-8805`) and the hardcoded `+8 / +5 / +6 / +2` KPI offsets (`lines 8890-8900`).
- **Acceptance Criteria**: `#hrms-pane-attendance` and `#hrms-pane-visits` render 100% real database rows with zero fabricated `Rajesh Kumar` entries.

### Task 2.8: Fix HRMS Company Hub Announcement RBAC & Job Posting SQL Error + CRM `#navExpenses` Visibility (3 Hours)
- **Target Files**:
  - [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js#L7121) (`lines 7121, 7154, 7500`)
  - [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js#L920-L924) (`lines 920-924, 948`)
- **Action**:
  1. In `routes/hrms.js:7121, 7154`, block `branch_head` from editing/deleting announcements where `target_branch_id IS NULL`.
  2. In `routes/hrms.js:7500`, fix `SELECT branch_name AS name FROM branches WHERE id = ?`.
  3. In `public/js/app.js:920-924, 948`, expose `#navExpenses` in the CRM sidebar for `sales_engineer`, `telecaller`, and `inside_sales`.
- **Acceptance Criteria**: `POST /api/hrms/jobs` with a `branch_id` succeeds (`201 Created`); `branch_head` receives `403` when deleting a company-wide announcement; Sales Engineers see `Expenses` in the main CRM sidebar.

---

## Sprint 3: Unified Daily Sales Tracker (DSR) & Multi-Item Quotations (P1/P2 — 18 Hours)

### Task 3.1: Backend Unified Daily Sales Tracker API (`GET /api/reports/daily-tracker`) (4 Hours)
- **Target Files**: [`routes/reports.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/reports.js)
- **Action**: Create `GET /api/reports/daily-tracker?from=YYYY-MM-DD&to=YYYY-MM-DD&branch=&user_id=` aggregating per user per date: Check-In/Out time & GPS status, Calls logged, Field Visits & distance, New Leads, Follow-ups completed, TIDS captured, Quotations created & value, Orders won & value, Expense claimed, and End-of-Day remarks.
- **Acceptance Criteria**: Returns scoped daily work rows for `own`, `team_wise`, `branch_wise`, `state_wise`, and `all_india` users.

### Task 3.2: Daily Sales Tracker Excel/CSV Export (`GET /api/export/daily-tracker.xlsx`) (3 Hours)
- **Target Files**: [`routes/export.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/export.js)
- **Action**: Generate a multi-column formatted Excel/CSV Daily Sales Tracker report matching the Technopac daily tracker log structure, protected by `req.user.export_allowed`.
- **Acceptance Criteria**: Managers and permitted users can download a ready-to-share Daily Tracker `.xlsx`/`.csv` file filtered by date range, branch, and executive.

### Task 3.3: Frontend `#view-daily-tracker` Screen & End-of-Day DSR Submission Modal (4 Hours)
- **Target Files**: [`public/index.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/index.html), [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js)
- **Action**: Add a dedicated **Daily Tracker** view in the Salesman Panel and Management sidebar showing the daily activity log table, KPI summary strip, End-of-Day summary submission, and one-click Excel export button.
- **Acceptance Criteria**: Salesmen can log and review their complete daily tracker in one screen; managers can filter by branch/team/date.

### Task 3.4: Multi-Line-Item Quotations Schema & Calculation Engine (4 Hours)
- **Target Files**: [`db/index.js`](file:///c:/Users/91944/tp_crm/tp_crm/db/index.js), [`routes/quotations.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/quotations.js), [`services/pdf-generator.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/pdf-generator.js)
- **Action**: Add `quotation_line_items` table (`id, quotation_id, machine_id, item_name, description, qty, unit_price, discount_pct, discount_amount, tax_pct, tax_amount, line_total`), compute header totals from line items, and render all rows in the Quotation PDF and `/q/:token` portal.
- **Acceptance Criteria**: Quotations with multiple machines and accessories calculate per-line and aggregate GST/discounts accurately and render multi-row tables on the PDF.

### Task 3.5: Multi-Line-Item Quotation UI Repeater in `#view-quotations` (3 Hours)
- **Target Files**: [`public/index.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/index.html), [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js)
- **Action**: Replace the single item input in `#quoteModal` with an "Add Line Item" repeater table with machine catalog selector, quantity, unit price, and live total preview.
- **Acceptance Criteria**: Users can add, edit, and remove multiple line items in the New Quotation and Revise Quotation modals.

---

## Sprint 4: HRMS Admin Modals, Route Plans, Marketing Calendar & Live Integrations (P2 — 14 Hours)

### Task 4.1: HRMS Create Employee Modal & Branch Geofence Configuration UI (3.5 Hours)
- **Target Files**: [`public/hrms.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/hrms.html), [`public/js/hrms-app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/hrms-app.js)
- **Action**: Add a `+ Add Employee` modal in `#hrms-pane-employees` (calling `POST /api/users`) and a `Configure Branch Geofences` modal in `#hrms-pane-attendance` (calling `GET/PUT /api/hrms/geofences/:branchId`).
- **Acceptance Criteria**: HR Admin and Super Admin can onboard employees and update branch latitude/longitude/radius directly inside `/hrms`.

### Task 4.2: Field Weekly Beat/Route Plan & Expense Policy Rate Master (3.5 Hours)
- **Target Files**: [`routes/hrms.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/hrms.js), [`routes/expenses.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/expenses.js), [`public/hrms.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/hrms.html)
- **Action**: Add `weekly_route_plans` table for pre-planned field visits and `expense_policy_rates` (per-km fuel rate and tier-wise DA caps) with automatic policy validation on claim submission.
- **Acceptance Criteria**: Out-of-policy expense claims are flagged for manager review; weekly beat plans show planned vs. actual visit completion.

### Task 4.3: Marketing Content Calendar, Impressions/Clicks Metrics & Creative Approvals (4 Hours)
- **Target Files**: [`routes/marketing.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/marketing.js), [`public/index.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/index.html), [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js)
- **Action**: Add `impressions`, `clicks`, `cpl`, and `roi_pct` metrics to `marketing_campaigns`, plus a `marketing_content_calendar` table and UI tab for scheduling social/ad creatives and Marketing Manager approval.
- **Acceptance Criteria**: Digital Marketers can log daily ad metrics and submit creatives on the calendar for `marketing_manager` approval.

### Task 4.4: Customer 360 Directory View (1.5 Hours)
- **Target Files**: [`public/index.html`](file:///c:/Users/91944/tp_crm/tp_crm/public/index.html), [`public/js/app.js`](file:///c:/Users/91944/tp_crm/tp_crm/public/js/app.js), [`routes/leads.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/leads.js)
- **Action**: Add a Customer 360 drawer/tab displaying all linked Leads, Quotations, Orders, Installed Machines, AMC Contracts, and Service Complaints for any customer record.
- **Acceptance Criteria**: Clicking a customer opens a unified lifecycle timeline across sales and service.

### Task 4.5: External Production Integrations Cutover & Verification (1.5 Hours)
- **Target Files**: Production environment variables (`.env` on production host)
- **Action**: Configure live SMTP/IMAP credentials, Meta WhatsApp Cloud API tokens, and Indiamart/TradeIndia/JustDial webhook keys; verify live webhook ingestion and outbound WhatsApp/Email delivery.
- **Acceptance Criteria**: Live marketplace inquiries auto-create leads in CRM, and quotation/service notifications deliver via live WhatsApp and SMTP.

