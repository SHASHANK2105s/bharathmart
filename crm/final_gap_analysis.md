# Technopac CRM & HRMS — Final Requirement Verification Audit (`final_gap_analysis.md`)

**Audit Date:** 2026-10-12  
**Audit Scope:** Full-stack, read-only forensic inspection of `c:\Users\91944\tp_crm\tp_crm` against:
1. **Technopac CRM — User Access, Role Permissions, Discount Approval & Workflow Requirements** (Word Specification, Sections 1–9).
2. **Technopac CRM Requirement Architecture Blueprint** (Modules 1–9A, Role Access, Dashboards & Reports, Rewards, Attendance & HR, Service Engineer Portal, Field Route & Expense Plan, Digital Marketers Work Plan & Approval).
3. **Salesman Panel, Daily Tracker, & Separate HRMS Portal (`/hrms`)**.

> [!CAUTION]
> **Production Readiness Verdict: NOT PRODUCTION-READY.**  
> Although 168 assertions pass across `test/rbac-discount-verification.js` (7/7 groups), `test/quotation-workflow-verification.js` (24/24), and `test/role-access-verification.js` (137/137), **passing selected automated tests does not make the system complete or production-ready**. Code-level inspection confirmed critical security, RBAC enforcement, commercial calculation (PDF/Order), HRMS data-integrity, and package-hygiene defects that must be remediated before live deployment.

---

## 1. Package Hygiene, Secrets, Databases & Private Uploads Audit

Per audit instructions, the project directory (`c:\Users\91944\tp_crm` and `c:\Users\91944\tp_crm\tp_crm`) was inspected for `.env` files, credentials, customer data, database backups, and private uploads (**no secret values are displayed or reproduced below**):

| Category | Inspection Finding | Exact Location(s) | Risk / Severity | Recommended Action |
| :--- | :--- | :--- | :---: | :--- |
| **`.env` File on Disk** | Present in project root (`c:\Users\91944\tp_crm\tp_crm\.env`). Protected by `.gitignore` (line 2), **but included if the folder is zipped/copied directly**. | `tp_crm/.env` | **CRITICAL** | Remove `.env` from any distribution zip; distribute only `.env.example` and inject secrets via host environment / secret manager. |
| **Hardcoded Fallback Secrets in Code** | `middleware/auth.js:3` falls back to `'technopac-dev-secret-change-me'` if `JWT_SECRET` is unset; `server.js:36` falls back to `'technopac-crm-secret-key-2026'`; `.env.example:43` contains a static 64-hex `IMAP_ENCRYPTION_KEY` example. | `middleware/auth.js:3`, `server.js:36`, `.env.example:43` | **HIGH** | Fail fast on startup when `NODE_ENV=production` if `JWT_SECRET` or `IMAP_ENCRYPTION_KEY` is missing or equals placeholder values. |
| **Live SQLite Databases & Hot Backups Included in Project Tree** | Multiple SQLite database files, WAL/SHM journals, and automated backup copies exist directly inside the workspace and backup directories. | `tp_crm/technopac.db`, `tp_crm/db/technopac.db`, `tp_crm/db/crm.db`, `tp_crm/db/technopac_backup_20261001_074021.db`, `tp_crm/db/technopac.db.bak_clean`, `tp_crm/db/technopac.db.bak_master`, `tp_crm/db/technopac.pre-prompt5-20260929-095304.db`, `tp_crm/db/backups/*.db`, `safe_checkpoint_backup_20261009/*.db`, `tp_crm.zip` | **CRITICAL** | Purge all `.db`, `.db-wal`, `.db-shm`, `.bak*`, `db/backups/*`, `safe_checkpoint_backup_20261009/`, and `tp_crm.zip` before packaging or deploying. |
| **Browser Profiles & Scratch Password Scripts in Repo** | 4 Chromium user-data directories (`db/chrome_unified_*`) and `scratch/` scripts (`find_pws.js`, `check_pw_match.js`, `check_hash.js`, `api_audit_results.json`) exist on disk. | `tp_crm/db/chrome_unified_*`, `tp_crm/scratch/*` | **HIGH** | Delete `db/chrome_unified_*` and `scratch/` before packaging. |
| **Private Uploads Included on Disk** | 20 upload subdirectories (`selfies`, `bills`, `resumes`, `avatars`, `banners`, `expenses`, `quotations`, `orders`, `order-approvals`, `service-visits`, `signatures`, `technical-data`, `lead-documents`, `lead-actions`, `amc`, `dealers`, `marketing`, `feedback`, `email-enquiries`, `imports`) exist in `tp_crm/uploads/` and `safe_checkpoint_backup_20261009/uploads/`. | `tp_crm/uploads/*`, `uploads/*`, `safe_checkpoint_backup_20261009/uploads/*` | **HIGH** | Store production uploads outside the application code directory (`UPLOAD_DIR`) and purge test/demo uploads from the distribution package. |

---

## 2. Ranked Audit Findings (Security & Data Integrity $\rightarrow$ Critical Business Workflows $\rightarrow$ Reporting & Usability)

### Priority Tier 1: Security, Access Control & Data Integrity Defects (P0 — Blockers)

1. **`[SEC-01]` 21-Module RBAC Permission Matrix (`checkModulePermission`) Is Unenforced on 99.5% of API Endpoints (`Defective`)**
   - **Evidence:** `checkModulePermission(req.user, moduleKey, action)` (`services/rbac-discount-engine.js:792-805`) is called **only once** in the entire backend: `routes/quotations.js:197` (`POST /api/quotations`). All other 27 route files (`leads.js`, `orders.js`, `service-complaints.js`, `amc.js`, `spares.js`, `dealers.js`, `marketing.js`, `reports.js`, `expenses.js`, `hrms.js`, `export.js`, etc.) rely on hardcoded legacy `requireTier(...)` arrays.
   - **Impact:** Toggling module permissions (`V/C/E/A/X/R/D`) in the Setup Console (`#rbacMatrixTable`) or per-user `action_permissions` saves to SQLite (`app_settings` / `users`) but **does not change actual API access** on any route except `POST /api/quotations`.

2. **`[SEC-02]` Newly Added Role Tiers Are Locked Out of Their Primary Modules by Legacy `requireTier` Arrays (`Defective`)**
   - **Evidence:**
     - `hr_admin`: Excluded from `HR_ADMIN_TIERS` (`routes/hrms.js:107`, which is hardcoded to `['super_admin']`) and `MANAGEMENT_TIERS` (`routes/hrms.js:106`). An HR Administrator cannot manage leaves, attendance exceptions, salary structures, payroll, or holidays!
     - `service_manager` & `amc_coordinator`: Excluded from `MANAGEMENT_TIERS` in `routes/service-complaints.js:25` (`complaintMutable` at lines 58–63 returns `false`, blocking them from scheduling visits, logging work, resolving, or reassigning service tickets) and excluded from `scopedManagement` in `routes/amc.js:24, 79-118` (blocking `amc_coordinator` and `service_manager` from viewing, renewing, updating, or reassigning AMC contracts/visits!). Also excluded from `POST /api/orders/:id/installation/assign` (`routes/orders.js:498`).
     - `marketing_manager`: Excluded from `MANAGEMENT_TIERS` in `routes/marketing.js:19`, blocking `marketing_manager` from approving/rejecting campaigns (`PATCH /api/marketing/:id/decision` at line 191) or managing `sub_marketer` campaigns (lines 246, 277, 394, 427).
     - `inside_sales` (Telecaller): Granted Lead Assignment (`A`) and TIDS (`C/E`) in `DEFAULT_PERMISSION_MATRIX`, and enabled in frontend `public/js/app.js:77`, but blocked (`403`) by `POST /api/leads/:id/assign` (`routes/leads.js:1184`) and `PUT /api/leads/:id/technical-data` (`routes/leads.js:1255` `TECH_DATA_WRITE_TIERS`).
     - `accounts` & `purchase_stores`: Excluded from `visibleOrder` (`routes/orders.js:134-138, 189-192`) and `POST /api/orders/:id/confirm` (`routes/orders.js:366`).
     - `sales_head` & `crm_admin`: `sales_head` is omitted from `MANAGEMENT_TIERS` in `routes/dealers.js:21`, `routes/reports.js:15, 842, 1158`, `routes/expenses.js:25`, `routes/export.js:18`, `routes/hrms.js:106`, `routes/state-panel.js:14`, and `routes/rewards.js:13, 18`. `crm_admin` is hidden from `#navUsers` and `#navAdmin` in `public/js/app.js:836-837` (`isSuperAdmin` check).

3. **`[SEC-03]` `team_wise` Access Scope Fails Open/Closed Across 90% of Route Scope Helpers (`Partial / Defective`)**
   - **Evidence:** While `middleware/auth.js` and `routes/leads.js:66-70, 89-92` implement `team_wise` (`manager_id = user.id`), `team_wise` is **missing** in:
     - `routes/branch-scope.js:89-124` (`resolveBranchScope` falls through to `{ kind: 'own', userId: user.id }`, breaking `team_wise` in `state-panel.js`, `attendance.js:140`, `hrms.js`, and `rewards.js:322`).
     - `routes/leads.js:100-107` (`managementScopeAllows` returns `false` for `team_wise`, breaking `service-complaints.js:53, 62`, `amc.js:82`, and `tasks.js:39`).
     - `routes/spares.js:129-140`, `routes/dealers.js:47-60`, `routes/marketing.js:70-80`, `routes/reports.js:33-42, 1410-1418`, and `routes/expenses.js:33-39, 157-169`.

4. **`[SEC-04]` Section 5 User Security Flags (`export_allowed`, `mobile_access`, `mfa_required`, `financial_approval_limit`, `dealer_id`) Are Stored in DB but Never Enforced (`Partial`)**
   - **Evidence:**
     - `export_allowed`: Never checked in `routes/export.js:18-132` or `routes/hrms.js` export routes; users with `export_allowed = 0` can still download CSVs.
     - `mobile_access`: Never checked in `routes/auth.js` (`POST /login`) or `middleware/auth.js` against mobile User-Agent / PWA clients.
     - `mfa_required`: Stored on `users`, but no OTP/TOTP challenge is triggered during `POST /api/auth/login` (`routes/auth.js:74-144`).
     - `financial_approval_limit`: Stored on `users`, but never checked against quotation net/total value in `routes/quotations.js:559-753`, order confirmation in `routes/orders.js:366`, campaign approval in `routes/marketing.js:191`, or expense approval in `routes/expenses.js:237`.
     - `dealer_id`: Not exposed in `#modalUser` (`public/index.html`) and not used to filter `routes/dealers.js:47-60` or `routes/leads.js` for `dealer` logins.

5. **`[SEC-05]` Static Upload Fallback & Announcement Banner RBAC Bypass (`Defective`)**
   - **Evidence:** `server.js:89-96` intercepts `/uploads/:subfolder/:filename` only for `['selfies', 'bills', 'avatars', 'resumes', 'expenses']`, and then mounts `app.use('/uploads', requireAuth, express.static(path.join(__dirname, 'uploads')))`.
   - **Impact:**
     1. Branch-targeted announcement banners (`uploads/banners/:filename`), which have branch RBAC on `GET /api/hrms/announcements/banners/:filename` (`routes/hrms.js:7177-7212`), bypass RBAC via `GET /uploads/banners/:filename`.
     2. Confidential quotation PDFs (`uploads/quotations/`), customer POs (`uploads/orders/`, `uploads/order-approvals/`), lead documents (`uploads/lead-documents/`), and TIDS CAD drawings (`uploads/technical-data/`) can be downloaded by **any logged-in user (including a Service Engineer or Dealer)** if they know or guess the filename under `/uploads/...` because `express.static` only checks `requireAuth`, not lead/order/branch visibility!

6. **`[SEC-06]` Unconditional Demo Staff Seeding on Every Server Boot (`Defective`)**
   - **Evidence:** `db/index.js:669-684` unconditionally inserts 3 active staff accounts (`suresh@technopac.com`, `kiran@technopac.com`, `nitin@technopac.com`) with weak password `'staff123'` (`must_change_password = 0`) on every server start if those emails are not present, without checking `NODE_ENV !== 'production'` or `SEED_DEMO_DATA === 'true'`.

7. **`[SEC-07]` HRMS Self-Approval Vulnerabilities in Targets, Performance Scorecards, Reward Redemptions & Payroll (`Defective`)**
   - **Evidence:**
     - **Targets (`routes/hrms.js:2791-2810`):** `handleTargetAssignOrRevise` checks `canAccessEmployee(req.user, targetUserId)` which returns `true` when `actor.id === targetUserId` (`line 348`). Managers/Branch Heads can assign or lower their own monthly targets.
     - **Performance Scorecards (`routes/hrms.js:3291-3383`):** `handleScoreAdjustment` and `handleSubmitReview` lack `targetUserId !== req.user.id` guards; managers can boost their own subjective scores and submit their own reviews.
     - **Reward Redemptions (`services/hrms-rewards.js:859-908`):** `reviewRewardRedemption` lacks a self-approval guard.
     - **Payroll Structures & Adjustments (`routes/hrms.js:8040-8159, 8245-8329`):** `accounts` staff can create auto-approved salary structures (`status = 'active'`) and bonus adjustments (`status = 'approved'`) for themselves. The guard in `approvePayrollRun` (`services/payroll-engine.js:684-695`) only checks if the Super Admin (`actor.id`) self-adjusted, missing self-adjustments created by `accounts` users!

8. **`[SEC-08]` Hardcoded Dummy PII (`Rajesh Kumar`, `ABCPK1234D`, `100984512390`, `*********4321`) Written to Payroll DB & Payslip PDFs (`Defective`)**
   - **Evidence:** `routes/hrms.js:8136-8139` (`POST /api/hrms/payroll/structures`) and `services/payroll-engine.js:477-480, 1121-1129` fall back to `'Karnataka Bank'`, `'*********4321'`, `'ABCPK1234D'`, `'100984512390'`, and `'Rajesh Kumar'` when bank/PAN/UAN fields are blank, persisting fake tax/bank identifiers into `employee_salary_structures`, `payroll_items`, and official PDF payslips.

---

### Priority Tier 2: Critical Business Workflow Defects & Gaps (P1)

9. **`[WF-01]` Quotation PDF Generator (`services/pdf-generator.js`) & Public Quote Portal (`routes/quote-portal.js`) Miscalculate GST and Omit Discounts (`Defective`)**
   - **Evidence:**
     - In `routes/quotations.js:254-255`, when a quotation is created with `base_selling_price` and `discount_pct`, `q.amount` is saved as `String(comm.net_amount)` (which is **ex-GST** after discount), while `q.total_amount` holds `net_amount + gst_amount`.
     - However, `services/pdf-generator.js:152-161` hardcodes quantity as `'1 Set'`, ignores `base_selling_price`, `discount_pct`, `discount_amount`, `gst_amount`, and `total_amount`, and divides `q.amount` by `1.18` (`const baseAmount = Math.round(numAmount / 1.18)`), **treating the ex-GST net amount as GST-inclusive and understating the PDF total by 18%**!
     - Similarly, `routes/quote-portal.js:105, 161` (`GET /q/:token`) displays only `₹${formattedAmount}` (`q.amount`) without showing `base_selling_price`, `quantity`, `discount_pct`, `discount_amount`, `gst_amount`, or `total_amount`.

10. **`[WF-02]` Order Conversion (`POST /api/quotations/:id/win`) Discards Commercial, Discount & GST Breakdown (`Partial`)**
    - **Evidence:** `routes/quotations.js:978-988` copies only `q.item` and `q.amount` into `orders`, discarding `base_selling_price`, `quantity`, `discount_pct`, `discount_amount`, `net_amount`, `gst_pct`, `gst_amount`, and `total_amount`.

11. **`[WF-03]` High-Value Quotation Escalation (`high_value_threshold`) & Product Floor Price (`min_selling_price`) Not Enforced (`Partial`)**
    - **Evidence:** `discount_approval_policies.high_value_threshold` (`2500000` / ₹25L) is stored in SQLite (`services/rbac-discount-engine.js:543`), but `routes/quotations.js:257-290` only checks `exceedsDiscountLimit` and `belowMinMargin`. A ₹50,00,000 quotation with 0% discount does not trigger high-value approval routing.

12. **`[WF-04]` Single-Line-Item Quotations Only (`Partial`)**
    - **Evidence:** `quotations` stores a single item per quote (`item`, `product_code`, `base_selling_price`, `quantity`). Multi-machine / multi-accessory itemized tables (`quotation_line_items`) are not yet supported.

13. **`[WF-05]` Service Engineer Portal Lacks Out-of-Warranty Service Repair / Spare Estimate Workflow (`Missing`)**
    - **Evidence:** Blueprint Module 5 (lower branch) requires Service Engineers/Support to generate a **Service Estimate / Repair Quotation**, send it via WhatsApp/Email, and collect client confirmation. Currently, `service_engineer` is blocked (`403`) from `routes/quotations.js`, and `routes/service-complaints.js` has no repair estimate table or endpoint.

14. **`[WF-06]` Unlinked Service Complaints Skip Customer Feedback & No Public Tokenized Feedback Form (`Partial`)**
    - **Evidence:** `routes/feedback.js:28` requires a non-null `lead_id` (`feedback_requests.lead_id NOT NULL`). Service complaints created directly via webhook/call without a matching pre-sales `lead_id` return `false` when resolved and never generate a feedback request. Furthermore, `POST /api/feedback/:id/submit` (`line 75`) requires staff `requireAuth` rather than providing a public tokenized link for customers to submit ratings directly.

15. **`[WF-07]` HRMS Performance Engine Defects: Global Unscoped Feedback Query & Adjustment Category Mismatch (`Defective`)**
    - **Evidence:**
      - `services/performance-engine.js:575-585` (`calculateCustomerHandling`) runs `SELECT avg(rating) FROM feedback_requests WHERE rating IS NOT NULL AND status = 'submitted'` with **no user filter and no month filter**.
      - `routes/hrms.js:3277-3330` accepts aliases `'attendance_punctuality'`, `'target_achievement'`, and `'quality_of_work'` and writes them raw into `performance_adjustments.category`, which `services/performance-engine.js:746-755` ignores when recalculating `finalScores`.
      - `public/js/hrms-app.js:2744-2879` (`buildPerfCategoryRows`) looks up `hasAdj('attendance_score')` (with `_score` suffix) while the DB stores `'attendance'` (without `_score`), so adjusted badges never render in the breakdown table.

16. **`[WF-08]` Hardcoded Demo Attendance, Salary & Field Visits (`Rajesh Kumar`) Injected into Live HRMS Portal (`Defective`)**
    - **Evidence:**
      - `public/js/hrms-app.js:4388-4937` (`ATT_MONTH_CONFIGS`, `renderAttendanceSalaryDashboard`, `loadHrmsAttendance`) fabricates `"Present"` rows (`09:10 AM - 06:15 PM`, `+₹1,000`) for missing dates and **actively filters out real DB attendance rows for Oct 1–10** (`line 4927`).
      - `public/js/hrms-app.js:8576-8900` (`fvReferenceVisitsByMonth`, `getCombinedFieldVisitsForMonth`, `loadHrmsFieldVisits`) injects 21 fake `Rajesh Kumar` visits (`FV-0101`..`FV-0086`) into every employee's Field Visits table and adds hardcoded constants (`+8`, `+5`, `+6`, `+2`) to the KPI cards!

17. **`[WF-09]` HRMS Company Portal Bugs: Branch Head Can Edit/Delete Global Announcements & IJP Branch Name SQL Error (`Defective`)**
    - **Evidence:**
      - `routes/hrms.js:7121, 7154`: `(ann.target_branch_id && ann.target_branch_id !== actor.branch_id)` evaluates to `null` (falsy) when `target_branch_id IS NULL`, allowing any `branch_head` to edit or archive company-wide Super Admin announcements.
      - `routes/hrms.js:7500`: `SELECT name FROM branches WHERE id = ?` fails (`no such column: name`, actual column is `branch_name`), causing job postings to always fall back to `'All Branches'`.

---

### Priority Tier 3: Reporting, Daily Tracker & Usability Gaps (P2)

18. **`[UX-01]` Sales Engineer Sidebar Hides `#navExpenses` (`Defective`)**
    - **Evidence:** `public/js/app.js:920-924` includes `'expenses'` in `SALES_ENGINEER_HIDDEN_VIEWS` and line 948 hides `navExpenses` for `sales_engineer`, even though the App Launcher (`line 2119`) exposes the Expense Claims tile to Sales Engineers.

19. **`[UX-02]` Missing Unified "Daily Sales Tracker / Daily Work Log (DSR)" Screen & Excel Export (`Missing`)**
    - **Evidence:** While call logs (`lead_actions`), timeline events (`lead_activity_events`), follow-ups (`tasks`), attendance (`attendance`), route plans (`route_plans`), quotations (`quotations`), and expenses (`field_expenses`) are recorded in separate modules, there is no consolidated **Daily Tracker / Daily Sales Report (DSR)** view or 1-click Excel export showing an executive's complete daily activity row-by-row (`Check-in -> Calls -> Visits -> TIDS -> Quotes -> Orders -> Expenses -> Check-out`).

20. **`[UX-03]` Missing `management_viewer` Role & `sales_director` Omitted from `ROLE_CATALOG` (`Partial`)**
    - **Evidence:** Read-Only Management Viewer (`management_viewer` from Section 2.16 of the Word spec) is not in `middleware/auth.js:10-16` (`TIERS`) or `services/rbac-discount-engine.js:15-35` (`ROLE_CATALOG`). `sales_director` is in `TIERS` (`middleware/auth.js:11`) but missing from `ROLE_CATALOG` and `DEFAULT_PERMISSION_MATRIX` (`services/rbac-discount-engine.js`).

21. **`[UX-04]` HRMS Missing Branch Geofence Configuration UI & Create Employee Modal (`Partial`)**
    - **Evidence:** `GET /api/hrms/geofences` and `PUT /api/hrms/geofences/:branchId` exist (`routes/hrms.js:4500-4539`), but `public/hrms.html` has no Geofence configuration UI. Similarly, `#hrmsPane-employees` can edit existing employees (`PUT /api/hrms/employees/:id`) but has no `+ Add Employee` modal (`POST /api/hrms/employees`) and cannot change `tier`, `branch_id`, `manager_id`, or `is_active` from the HRMS dossier modal.

22. **`[UX-05]` Field Route Optimization, DA/Fuel Policy Master & Expense Budget vs. Actual Report (`Missing / Partial`)**
    - **Evidence:** Blueprint Module 16 specifies **Auto Route Suggestion (Route Optimization)**, **Weekly Route Plan**, **Travel/Fuel & Daily Allowance (DA) policy rates**, and **Budget vs. Actual Expense Report**. Currently, only single-day manual route entry (`GET/POST /api/expenses/route-plan`) and manual expense claims exist.

23. **`[UX-06]` Digital Marketers Work Plan, Content Calendar, Top-of-Funnel Ad Metrics & Creative Approvals (`Partial`)**
    - **Evidence:** Blueprint Modules 17 & 18 specify **Content Calendar**, **Daily Marketing Task Entry** (`Content Creation`, `Keyword Research`, `SEO/Website Updates`), **Impressions / Reach / Clicks / Website Traffic**, **Content / Ad Creative Approvals**, and **Team Chat / Task Comments**. Currently, `routes/marketing.js` only implements campaign-level budget requests, spend logs, file attachments, and CRM lead/order ROI attribution.

---

## 3. Complete Requirement-by-Requirement Verification Audit (All 8 Dimensions)

For full tabular traceability across all 45 requirements (each documented with **1. Requirement & Module**, **2. Responsible User Role**, **3. UI Page & Functional Status**, **4. API Route, Service & DB Evidence**, **5. Permission & Data-Scope Enforcement**, **6. Automated Tests & Actual Results**, **7. Status**, and **8. Priority, Acceptance Criteria & Recommended Next Action**), see [requirement_traceability_matrix.csv](file:///c:/Users/91944/tp_crm/tp_crm/requirement_traceability_matrix.csv).

---

## 4. Concise Summary of Confirmed Critical Gaps, Dependencies & Effort Estimates

### 4.1 Confirmed Critical Gaps (Must Fix Before Production)
1. **Package Hygiene & Static Upload Exposure (`P0`):** Live `.env`, `.db` files, hot backups, and private uploads exist in the project tree; `server.js:96` `express.static('/uploads')` exposes `/uploads/banners`, `/uploads/quotations`, `/uploads/orders`, `/uploads/lead-documents`, and `/uploads/technical-data` to any logged-in user without record-level RBAC.
2. **Unenforced RBAC Matrix & Role Lockouts (`P0`):** `checkModulePermission` is only called on 1 endpoint (`POST /api/quotations`); hardcoded `requireTier` arrays lock out `hr_admin`, `service_manager`, `amc_coordinator`, `marketing_manager`, `inside_sales`, `accounts`, `purchase_stores`, `sales_head`, and `crm_admin` across 13 route files; `team_wise` scope is missing in 90% of scope helpers; Section 5 user flags (`export_allowed`, `mobile_access`, `mfa_required`, `financial_approval_limit`, `dealer_id`) are unenforced.
3. **Quotation PDF, Public Portal & Order Conversion Commercial Mismatch (`P0`):** `services/pdf-generator.js:152-161` divides ex-GST `q.amount` by `1.18` (understating PDF totals by 18%) and omits discount/qty columns; `/q/:token` and `POST /api/quotations/:id/win` ignore discount/GST fields; `high_value_threshold` (₹25L) and `min_selling_price` are not enforced.
4. **HRMS Self-Approvals, Dummy PII & Hardcoded `Rajesh Kumar` Demo Data (`P0/P1`):** Self-approval is open in Targets, Performance Scorecards, Reward Redemptions, and Payroll Structures/Adjustments; dummy PAN/UAN/Bank strings are written to DB/PDFs; `performance-engine.js` uses an unscoped global feedback query and ignores category aliases; `public/js/hrms-app.js` injects fake `Rajesh Kumar` attendance/salary rows and 21 fake field visits into live views; `db/index.js:669-684` seeds 3 demo staff accounts with `'staff123'` on every boot.
5. **Workflow & Feature Completions (`P1/P2`):** Unhide `#navExpenses` for `sales_engineer`; build unified **Daily Sales Tracker (DSR)** screen & export; add Service Engineer Repair/Spare Estimate workflow; fix unlinked service complaint feedback & public feedback link; add HRMS Geofence UI & Create Employee modal; add Route Optimization/DA rate master and Digital Marketing Content Calendar/Daily Tasks/Ad Metrics.

### 4.2 External Dependencies (Required from Technopac Management for Live Cutover)
* **Meta WhatsApp Cloud API:** `WA_PHONE_NUMBER_ID`, `WA_ACCESS_TOKEN`, `WA_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, and approved template names.
* **IndiaMART & B2B Portals:** IndiaMART Pull API `glusr_crm_key` (and JustDial/Alibaba/LinkedIn webhook tokens).
* **Cloud Telephony (Exotel / Knowlarity):** `TELEPHONY_ACCOUNT_SID`, `TELEPHONY_API_KEY`, `TELEPHONY_API_TOKEN`, `TELEPHONY_VIRTUAL_NUMBER`, `TELEPHONY_WEBHOOK_SECRET`, and agent mobile mapping.
* **Corporate Email (SMTP & IMAP):** `SMTP_HOST/PORT/USER/PASS` for outbound quotation/payslip emails and IMAP credentials for `services/email-poller.js`.
* **Production Secrets & Master Policy Data:** Strong 64-byte `JWT_SECRET` & `IMAP_ENCRYPTION_KEY`, official Product Price List (`purchase_cost`, `min_margin_pct`), Branch GPS Geofence coordinates, and Travel/DA rate slabs.

### 4.3 Realistic Effort Estimates to Complete Remaining Work

| Remediation Phase | Scope of Work | Estimated Effort (Hours) | Calendar Duration (1 Senior Full-Stack Eng) |
| :--- | :--- | :---: | :---: |
| **Sprint 1 (P0 — Security, Hygiene & RBAC/Scope Enforcement)** | Lock down `/uploads` static fallback, gate demo seeding in `db/index.js`, wire `checkModulePermission` + update tier arrays across all 13 route files, propagate `team_wise` scope, and enforce `export_allowed`, `mobile_access`, `mfa_required`, `financial_approval_limit`, `dealer_id`. | **18 hrs** | **2.5 Working Days** |
| **Sprint 2 (P0/P1 — Commercial Accuracy & HRMS Data Integrity)** | Fix `services/pdf-generator.js`, `routes/quote-portal.js`, and `POST /api/quotations/:id/win` GST/discount breakdown; enforce `high_value_threshold` & `min_selling_price`; fix HRMS self-approvals, dummy PAN/UAN, `performance-engine.js` feedback/alias bugs, Company Hub bugs, and strip `Rajesh Kumar` demo data from `public/js/hrms-app.js`. | **16 hrs** | **2.0 Working Days** |
| **Sprint 3 (P1 — DSR Daily Tracker, Service Estimates, Feedback & HRMS Admin UI)** | Unhide `#navExpenses` for Sales Engineer; build unified **Daily Sales Tracker (DSR)** screen + Excel export; add Service Repair Estimate workflow; add public tokenized customer feedback page; add HRMS Branch Geofence UI & Create Employee modal. | **20 hrs** | **2.5 Working Days** |
| **Sprint 4 (P2 — Route Optimization, Marketing Work Plan & Full Browser UAT)** | Add Weekly Route Plan, multi-stop Haversine route suggestion, DA/Fuel rate master, Budget vs Actual expense report; add Digital Marketing Content Calendar, Daily Task Tracker, Impressions/Clicks metrics, Creative Approvals; run full 20-role Playwright Browser UAT. | **22 hrs** | **3.0 Working Days** |
| **TOTAL REMAINING ENGINEERING EFFORT** | **All Confirmed Security, RBAC, Commercial, HRMS & Feature Gaps** | **76 Hours** | **~9.5 – 10 Working Days** |

