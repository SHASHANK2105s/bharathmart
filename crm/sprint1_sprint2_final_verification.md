# Technopac CRM & HRMS — Final Sprint 1 & Sprint 2 Verification Report

**Date:** 2026-10-13  
**Project Root:** `c:\Users\91944\tp_crm\tp_crm`  
**Audit Scope:** Pre-Sprint 3 Independent Verification of Sprint 1 (Security, RBAC, Access Scopes, Upload Authorization, HRMS Self-Approval Prevention, Production Safeguards) and Sprint 2 (2A Quotations & Commercial Workflows, 2B Salesman Panel & Daily Sales Tracker, 2C HRMS Admin & Performance Improvements).  
**Application Code / Live Database Modified During Audit:** **None (0 files modified; 0 database writes to `db/technopac.db`)**

---

## 1. Executive Summary

An end-to-end verification of the **Technopac CRM & HRMS** codebase (`c:\Users\91944\tp_crm\tp_crm`), runtime configuration, SQLite database integrity, package/secret hygiene, and all 11 automated verification suites was conducted prior to starting Sprint 3.

### Key Highlights
- **Sprint 1 & Sprint 2 Core Implementation:** All reported Sprint 1 security hardening items and Sprint 2 functional modules (**Sprint 2A** multi-product quotations, discount/high-value approvals, floor-price/margin checks, GST calculation, PDF/portal rendering, revision tracking, quote-to-order conversion; **Sprint 2B** Salesman Panel & Daily Sales Tracker with date-wise logs, target-vs-achievement metrics, CRM activity aggregation, role/branch/date filters, CSV/Excel exports, and `export_allowed` enforcement; **Sprint 2C** HRMS employee creation/editing, branch geofence management, Company Hub event/job operations, performance calculation/adjustment fixes, and removal of dummy sensitive/employee fallbacks) are implemented in the codebase and verified by automated API/integration tests.
- **Automated Verification Suites:** All **11 verification suites** were safely executed against isolated temporary SQLite databases in `os.tmpdir()`, yielding **523 / 523 passing assertions (0 failures, 0 skipped)** while keeping the live database (`db/technopac.db`) and existing `*_TEST_REPORT.md` files untouched.
- **Database Integrity & Backup Safety:** Read-only inspection of `c:\Users\91944\tp_crm\tp_crm\db\technopac.db` (`2,416,640` bytes, `mtime: 2026-10-12T11:18:11.455Z`) confirmed `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = 0 violations`, and **100% identical row counts** across all 81 tables before and after running all 11 test suites. All database backups in `db/backups/` and `scratch/sprint1_backup/` remain intact.
- **Bugs & Security Risks Summary:**
  - **P0 (Critical Code Blockers):** **0**
  - **P1 (High Priority Operational / Secret Hygiene Risks):** **2** (Local `.env` contains live-format SMTP/secret values requiring credential rotation before production cutover; parent workspace directory `c:\Users\91944\tp_crm\` outside the inner Git repo contains a legacy `tp_crm.zip` archive and `.playwright-mcp` folder that must not be bundled).
  - **P2 (Medium Priority Functional / Design Edge Cases):** **2** (`quotation_revisions` stores header-level snapshots and summary text rather than per-revision line-item arrays; PO files uploaded via `/api/quotations/:id/win` are stored at a 3-segment path `/uploads/orders/po/<filename>` and served via `/api/orders/:id/po/download`, while direct `/uploads/orders/po/:orderId/:filename` expects 4 segments).
  - **P3 (Low Priority Config & Test Polish):** **2** (`.env.example` omits placeholder keys for `SMTP_*` and `LEAD_WEBHOOK_SECRET`; Stage 5/6 verification scripts have minor env-variable precedence and naming differences).
- **Readiness Recommendation:** Sprint 1 and Sprint 2 backend and frontend modules are verified and stable. Before or alongside Sprint 3, rotate any real credentials present in `.env`, complete the interactive browser UAT checklist (Section 7), and proceed with the prioritized Sprint 3 backlog (Section 8).

---

## 2. Requirement-by-Requirement Status Table

Each requirement is classified using the required five-tier taxonomy:
- **Verified complete** — implementation and relevant automated/code evidence confirm it.
- **Partially verified** — implementation exists and API/automated tests pass, but an edge case or interactive visual verification remains.
- **Pending** — implementation is missing.
- **Failed / Bug found** — a reproducible defect exists.
- **Manual verification required** — automated checks cannot establish correctness (e.g., live third-party credentials or physical device/browser rendering).

### 2.1 Sprint 1 — Security, RBAC, Access Scopes & Hardening Recheck

| ID | Requirement | Status | Evidence (Files, Lines & Tests) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **S1-01** | Production secret enforcement (`JWT_SECRET`, `IMAP_ENCRYPTION_KEY`) & fail-fast startup | **Verified complete** | `server.js:35-40`, `middleware/auth.js:8-22`, `services/crypto.js:9-19`; verified in `test/sprint1-security-rbac-verification.js` (Tests 1–2) | Server exits with code `1` in `NODE_ENV=production` if `JWT_SECRET` is missing/default. |
| **S1-02** | Repository & package hygiene (`.gitignore`, `.npmignore`, `.env.example`) | **Verified complete** | `.gitignore:1-42`, `.npmignore:1-22`, `.env.example:1-16`; `git ls-files` has `0` `.env`, `.db`, `.bak`, or `uploads/*` files | `.env.example` has safe placeholders only. See P1-01/P3-01 for `.env` rotation & placeholder parity. |
| **S1-03** | Authenticated & role/owner-scoped `/uploads` protection (3-segment & 4-segment routes + default deny) | **Verified complete** | `server.js:116-247`; verified in `test/sprint1-security-rbac-verification.js` (Tests 3–13) | Unauthenticated requests return `401`; unauthorized cross-user requests to selfies, bills, resumes, signatures, quotations, and POs return `403`. |
| **S1-04** | Canonical 19-role RBAC catalog, `checkModulePermission`, and `team_wise` recursive CTE scope | **Verified complete** | `middleware/auth.js:24-480`, `routes/users.js:16-225`, `routes/orders.js`, `routes/service-complaints.js`, `routes/amc.js`, `routes/tasks.js`, `routes/expenses.js`, `routes/hrms.js`; `test/sprint1-security-rbac-verification.js` (Tests 14–27) | All 19 tiers and `team_wise` scope enforced across CRM & HRMS routes. |
| **S1-05** | User account controls: `mobile_access`, `export_allowed`, `financial_approval_limit`, `dealer_id` isolation | **Verified complete** | `middleware/auth.js:445-525`, `routes/quotations.js:689-725`, `routes/expenses.js:186-210`, `routes/dealers.js:31-58`; `test/sprint1-security-rbac-verification.js` (Tests 28–33) | `mobile_access=0` blocks mobile clients (`403`), `export_allowed=0` blocks CSV/Excel exports (`403`), `financial_approval_limit` gates high-value approvals, and `dealer_partner` is isolated to `req.user.dealer_id`. |
| **S1-06** | HRMS self-approval prevention across all 8 sensitive workflows | **Verified complete** | `routes/hrms.js` (`leaves/:id/decide`, `expenses/:id/review`, `attendance/correction/:id/decide`, `attendance/:id/review-exception`, `targets`, `adjust`, `submit-review`, `rewards/redemptions/:id/decide`, `payroll/adjustments`, `payroll/structures`); `test/sprint1-security-rbac-verification.js` (Tests 34–38) | Self-approval and self-assignment blocked with `403` across all HRMS approval/modification endpoints. |
| **S1-07** | Webhook secret validation (`/api/webhooks/indiamart`, `/api/webhooks/tradeindia`, `/api/telephony/webhook`) | **Verified complete** | `routes/webhooks.js:14-35`, `routes/telephony.js:334-368`; `test/sprint1-security-rbac-verification.js` (Tests 39–40) | Rejects missing/invalid `x-webhook-secret` when configured or in production. |

### 2.2 Sprint 2A — Quotations & Commercial Workflows

| ID | Requirement | Status | Evidence (Files, Lines & Tests) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **S2A-01** | Multi-product quotation creation and editing (`quotation_items` table & dynamic line-item editor) | **Verified complete** | `db/init.js:555-577`, `routes/quotations.js:35-145, 429-650`, `public/index.html:925-990`, `public/js/app.js:3380-3560`; `test/sprint2-workflows-verification.js` (Tests 1–6) | Supports multi-line items with per-line qty, unit price, discount %, HSN, GST %, specifications, and backward-compatible single-item payload normalization. |
| **S2A-02** | Discount approval and rejection workflow (`pending_approval` -> `approved` / `rejected` / `draft`) | **Verified complete** | `services/rbac-discount-engine.js:68-146`, `routes/quotations.js:666-815`; `test/rbac-discount-verification.js` (7/7), `test/quotation-workflow-verification.js` (25/25) | Role-based auto-approval up to `max_auto_discount_pct`, approval escalation to `branch_head`/`sales_head`/`super_admin`, and audit trail in `quotation_approval_logs`. |
| **S2A-03** | High-value quotation approval (`high_value_threshold` & `financial_approval_limit` enforcement) | **Verified complete** | `services/rbac-discount-engine.js:89-125`, `routes/quotations.js:465-485, 689-725`; `test/sprint2-workflows-verification.js` (Tests 7–11) | Quotations exceeding `high_value_threshold` (`₹15,00,000` for `sales_engineer`) require approval even at `0%` discount; approvers exceeding `financial_approval_limit` are blocked (`403`). |
| **S2A-04** | Minimum selling-price (`min_selling_price` / `floor_price`) and margin (`min_margin_pct`) validation | **Verified complete** | `routes/quotations.js:82-138, 455-490`; `test/sprint2-workflows-verification.js` (Tests 4–6) | Detects floor-price breaches (`floor_price_breached = 1`) and margin breaches (`margin_breached = 1`), forcing `director_approval_required` (`super_admin`). |
| **S2A-05** | GST and commercial total calculations (`subtotal`, `discount_amount`, `taxable_value`, `gst_amount`, `grand_total`) | **Verified complete** | `routes/quotations.js:55-145`; `test/sprint2-workflows-verification.js` (Tests 1–3), `test/quotation-workflow-verification.js` | Computes line-level and header-level gross, discount, net taxable, GST, and grand total values accurately. |
| **S2A-06** | Quotation PDF generation (`services/pdf-generator.js`) and customer portal (`routes/quote-portal.js`) | **Verified complete** | `services/pdf-generator.js:19-165`, `routes/quotations.js:818-885`, `routes/quote-portal.js:18-175`; `test/sprint2-workflows-verification.js` (Tests 12–14), `test/export-and-documents-verification.js` | Both PDF generator and public quote portal render multi-product line items, HSN, discount %, taxable subtotal, GST breakdown, and grand total, blocking unapproved quotes (`403`). |
| **S2A-07** | Quotation revision history (`quotation_revisions` & version increments) | **Partially verified** | `routes/quotations.js:595-625`, `public/js/app.js:3565-3630`; `test/quotation-workflow-verification.js` | Increments `version` and records header-level snapshot (`amount`, `discount_percent`, `taxable_value`, `total_amount`, `item` summary) in `quotation_revisions`. See **P2-01**: per-revision line-item JSON array is not separately stored in `quotation_revisions`. |
| **S2A-08** | Quote-to-order conversion (`POST /api/quotations/:id/win`) with commercial values & multi-item JSON | **Verified complete** | `routes/quotations.js:1158-1315`; `test/sprint2-workflows-verification.js` (Tests 15–17), `test/quotation-response-and-po-verification.js` (21/21) | Blocks unapproved quotes (`400`), requires customer acceptance + PO fields, and copies `subtotal_amount`, `discount_percent`, `discount_amount`, `taxable_amount`, `gst_percent`, `gst_amount`, `grand_total`, and `order_items_json` to `orders`. |

### 2.3 Sprint 2B — Salesman Panel & Daily Sales Tracker

| ID | Requirement | Status | Evidence (Files, Lines & Tests) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **S2B-01** | Date-wise daily sales reporting (`daily_sales_logs` CRUD & auto-aggregation) | **Verified complete** | `db/init.js:1580-1615`, `routes/daily-tracker.js:118-325`, `public/index.html:320-415`, `public/js/app.js:1290-1520`; `test/sprint2-workflows-verification.js` (Tests 18–21) | Salesmen can log and update date-wise daily activity with automatic CRM metric enrichment. |
| **S2B-02** | Target-versus-achievement calculations (Revenue, Orders, Leads, Visits, Calls, Quotations) | **Verified complete** | `routes/daily-tracker.js:328-445`; `test/sprint2-workflows-verification.js` (Tests 22–23) | Computes monthly target vs. actual achievement percentages across revenue, won orders, leads, visits, calls, and quotes using `employee_targets` + live CRM data. |
| **S2B-03** | CRM activity aggregation (Auto-pulling calls, follow-ups, leads created, quotes sent, orders won, visits, attendance, expenses) | **Verified complete** | `routes/daily-tracker.js:38-115, 195-260`; `test/sprint2-workflows-verification.js` (Tests 19–22) | `aggregateCrmActivityForUserDate()` queries `lead_actions`, `leads`, `quotations`, `orders`, `field_visits`, `attendance`, and `expense_claims`. |
| **S2B-04** | User, branch, and date filtering (`from_date`, `to_date`, `month`, `branch`, `user_id`) | **Verified complete** | `routes/daily-tracker.js:122-190, 330-370`, `public/js/app.js:1310-1420`; `test/sprint2-workflows-verification.js` (Tests 20–23) | Supports date range, month, branch, and employee filtering on both log listing and summary endpoints. |
| **S2B-05** | Role-based record visibility (`own`, `team_wise`, `branch_wise`, `all_branches`) | **Verified complete** | `routes/daily-tracker.js:18-36, 130-165`; `test/sprint2-workflows-verification.js` (Tests 21, 24) | `sales_engineer` (`own` scope) only sees own logs and cannot spoof `user_id`; `branch_head` sees branch logs; `super_admin`/`sales_head` see scoped/all branches. |
| **S2B-06** | CSV and Excel (`.xlsx`) exports (`GET /api/daily-tracker/export`) | **Verified complete** | `routes/daily-tracker.js:448-525`; `test/sprint2-workflows-verification.js` (Tests 25–26) | Exports formatted CSV (`text/csv`) and multi-column Excel (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`). |
| **S2B-07** | Export permission enforcement (`requireExportPermission` / `export_allowed`) | **Verified complete** | `routes/daily-tracker.js:448`, `middleware/auth.js:475-490`; `test/sprint2-workflows-verification.js` (Test 27) | Users with `export_allowed = 0` receive `403 Forbidden` when attempting CSV or Excel export. |

### 2.4 Sprint 2C — HRMS Improvements

| ID | Requirement | Status | Evidence (Files, Lines & Tests) | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **S2C-01** | Employee creation and editing in HRMS (`POST /api/hrms/employees`, `PUT /api/hrms/employees/:id`, UI modals) | **Verified complete** | `routes/hrms.js:239-445`, `public/hrms.html:1032-1195`, `public/js/hrms-app.js:1670-1810`; `test/sprint2-workflows-verification.js` (Tests 28–30) | Supports creating new employees and editing role/tier, branch (`branch` + `branch_id` synced), active status (`is_active`), reporting manager, and HR master fields. |
| **S2C-02** | Branch assignment and geofence configuration (`PUT /api/hrms/geofences/:branchId` & Geofence UI modal) | **Verified complete** | `routes/hrms.js:765-805`, `public/hrms.html:1198-1255`, `public/js/hrms-app.js:1815-1895`; `test/sprint2-workflows-verification.js` (Tests 31–32) | Super Admin can view and update branch geofence latitude, longitude, and radius (`radius_meters`) from HRMS Employees/Geofences UI and API. |
| **S2C-03** | Company Hub event (`PUT/DELETE /api/hrms/events/:id`), announcement (`target_branch_id IS NULL` protection), and job-posting (`POST/PUT/DELETE /api/hrms/jobs`) operations | **Verified complete** | `routes/hrms.js:2115-2410`, `public/js/hrms-app.js:3050-3240`; `test/sprint2-workflows-verification.js` (Tests 33–36), `scripts/verify-stage5-company-portal.js` (30/30) | Fixes `branch_name` lookup in `POST /api/hrms/jobs`, adds edit/delete/close handlers for events and jobs, and prevents `branch_head` from mutating company-wide (`target_branch_id IS NULL`) announcements/events. |
| **S2C-04** | Performance calculation and adjustment fixes (branch-scoped CSAT fallback & adjustment category normalization) | **Verified complete** | `services/performance-engine.js:235-258, 305-345`, `routes/hrms.js:1485-1545`; `test/sprint2-workflows-verification.js` (Tests 37–38) | Removes unscoped global `feedback_requests` fallback and normalizes UI adjustment categories (`attendance`, `commercial`, `crm`, `tasks`, `visits`, `manual`) to scorecard buckets. |
| **S2C-05** | Removal of hardcoded dummy employee information (`Rajesh Kumar`) and sensitive-data fallbacks (`ABCDE1234F`, `100999888777`, `HDFC0001234`) | **Verified complete** | `routes/hrms.js:2440-2495`, `public/js/hrms-app.js:820-870`; `test/sprint2-workflows-verification.js` (Test 39), `scripts/verify-stage6-payroll.js` (20/20) | Salary structures persist `null` when PAN/UAN/Bank fields are omitted; frontend displays clean empty state instead of fake employee identity. |

### 2.5 Manual Browser UAT & External Integrations Classification

| ID | Requirement / Capability | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- |
| **UAT-01** | Interactive browser validation of Quotation multi-item modal, live GST recalculation, and PDF visual layout | **Manual verification required** | API, HTML/PDF generation, and DOM scripts are verified (`523/523` tests), but human visual inspection of PDF pagination and interactive modal UX is required before production sign-off. |
| **UAT-02** | Interactive browser validation of Daily Sales Tracker tabs, responsive mobile layout, and file download prompts | **Manual verification required** | Backend endpoints and frontend handlers exist and pass API tests; requires live browser UAT across desktop/mobile viewports. |
| **UAT-03** | Interactive browser validation of HRMS Employee Create/Edit modal, Branch Geofence modal, and Company Hub CRUD buttons | **Manual verification required** | Verified via HTTP/API suites (`sprint2-workflows-verification.js` & `verify-stage5-company-portal.js`); requires visual confirmation in browser. |
| **EXT-01** | Live SMTP email delivery (`services/email-service.js`) | **Manual verification required** | `.env` contains `SMTP_*` settings, but no live external emails were sent during testing to avoid external side effects. |
| **EXT-02** | WhatsApp Business API outbound messaging | **Manual verification required** | WhatsApp deep-links (`wa.me`) and hooks exist, but live WhatsApp Business Cloud API credentials are not configured in `.env`. |
| **EXT-03** | Exotel / Cloud Telephony live call bridge & recording callbacks (`routes/telephony.js`) | **Manual verification required** | `TELEPHONY_MODE=mock` in `.env`; webhook signature/secret enforcement is verified, but live Exotel PSTN bridging requires production Exotel credentials. |
| **EXT-04** | IndiaMART & TradeIndia live webhook ingestion (`routes/webhooks.js`) | **Manual verification required** | Webhook payload parsing, deduplication, and `LEAD_WEBHOOK_SECRET` validation are verified by automated tests; live portal push requires production webhook URLs registered with IndiaMART/TradeIndia. |

---

## 3. Test Commands and Actual Results

Before executing any test script, all 11 verification scripts were inspected for database targets and file-write side effects:
- All `test/*.js` suites construct an isolated temporary database in `os.tmpdir()` and set `process.env.TEST_DB_PATH` before loading `db/database.js` and `server.js`.
- Three test scripts (`test/quotation-workflow-verification.js`, `test/order-workflow-verification.js`, and `test/reports-dashboard-verification.js`) write markdown summary files (`QUOTATION_WORKFLOW_TEST_REPORT.md`, `ORDER_WORKFLOW_TEST_REPORT.md`, `REPORTS_DASHBOARD_TEST_REPORT.md`). To strictly obey Restriction #5 (*"Do not overwrite existing reports or backups without authorization"*), those three suites were executed with a read-only preload wrapper (`-r .../safe_report_redirect.js`) that redirected `fs.writeFileSync` for `*_REPORT.md` to `os.tmpdir()`.
- `scripts/verify-stage5-company-portal.js` and `scripts/verify-stage6-payroll.js` were executed with explicit isolated temporary SQLite databases (`DATABASE_PATH` and `TEST_DB_PATH` pointing to `os.tmpdir()`). Note: the prompt listed `scripts/verify-stage6-payroll-reports.js`; the actual file in the repository is `scripts/verify-stage6-payroll.js` (which verifies Stage 6 Payroll & Phase 2 Reports).

### Summary of Executed Test Suites

| # | Command Executed | Target Database | Passed | Failed | Skipped | Exit Code |
| :- | :--- | :--- | :---: | :---: | :---: | :---: |
| 1 | `node test/sprint1-security-rbac-verification.js` | Isolated temp DB (`os.tmpdir()`) | **40** | 0 | 0 | `0` |
| 2 | `node test/sprint2-workflows-verification.js` | Isolated temp DB (`os.tmpdir()`) | **39** | 0 | 0 | `0` |
| 3 | `node test/e2e-complete-lifecycle.js` | Isolated temp DB (`os.tmpdir()`) | **54** | 0 | 0 | `0` |
| 4 | `node test/rbac-discount-verification.js` | Isolated temp DB (`os.tmpdir()`) | **7** | 0 | 0 | `0` |
| 5 | `node -r <safe_redirect> test/quotation-workflow-verification.js` | Isolated temp DB (`os.tmpdir()`) | **25** | 0 | 0 | `0` |
| 6 | `node test/quotation-response-and-po-verification.js` | Isolated temp DB (`os.tmpdir()`) | **21** | 0 | 0 | `0` |
| 7 | `node -r <safe_redirect> test/order-workflow-verification.js` | Isolated temp DB (`os.tmpdir()`) | **27** | 0 | 0 | `0` |
| 8 | `node -r <safe_redirect> test/reports-dashboard-verification.js` | Isolated temp DB (`os.tmpdir()`) | **95** | 0 | 0 | `0` |
| 9 | `node test/export-and-documents-verification.js` | Isolated temp DB (`os.tmpdir()`) | **165** | 0 | 0 | `0` |
| 10 | `node scripts/verify-stage5-company-portal.js` *(with isolated `DATABASE_PATH` & `TEST_DB_PATH`)* | Isolated temp DB (`os.tmpdir()`) | **30** | 0 | 0 | `0` |
| 11 | `node scripts/verify-stage6-payroll.js` | Isolated temp DB (`os.tmpdir()`) | **20** | 0 | 0 | `0` |
| **Total** | **11 Verification Suites** | **100% Isolated Temp Databases** | **523** | **0** | **0** | **All `0`** |

---

## 4. Bugs and Security Risks Ranked P0, P1, P2, and P3

### P0 — Critical Blockers (Data Loss, Auth Bypass, Unauthenticated RCE/SQLi)
- **None (0 found).** All authentication, RBAC, scope filtering, self-approval guards, and upload authorization checks are active and passing.

---

### P1 — High Priority (Operational Security & Secret Hygiene Risks)

#### P1-01: Local `.env` File Contains Populated Live-Format Credentials (`SMTP_PASS`, `JWT_SECRET`, `LEAD_WEBHOOK_SECRET`, `IMAP_ENCRYPTION_KEY`)
- **Severity:** **P1 (Operational / Credential Hygiene)**
- **Affected File:** `c:\Users\91944\tp_crm\tp_crm\.env`
- **Evidence:** Inspection of variable names and value lengths (without printing or exposing any values) showed 19 populated keys in `.env`: `NODE_ENV`, `PORT`, `ADMIN_EMAIL`, `ADMIN_PHONE`, `JWT_SECRET` (64 chars), `LEAD_WEBHOOK_SECRET` (29 chars), `TELEPHONY_MODE`, `TELEPHONY_PROVIDER`, `TELEPHONY_SALES_NUMBER`, `TELEPHONY_SERVICE_NUMBER`, `TELEPHONY_FALLBACK_AGENT_ID`, `TELEPHONY_RECORDING_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` (16 chars, Gmail App Password format), `SMTP_FROM`, and `IMAP_ENCRYPTION_KEY` (44 chars).
- **Mitigating Controls Confirmed:** `.env` is properly excluded in `.gitignore` and `.npmignore`, and `git ls-files` confirmed `.env` is **not** tracked in Git.
- **Impact:** If the workspace directory is copied or archived without excluding `.env`, or if `.env` existed in earlier zip snapshots, those credentials (`SMTP_PASS`, `JWT_SECRET`, `LEAD_WEBHOOK_SECRET`, `IMAP_ENCRYPTION_KEY`) could be compromised.
- **Proposed Fix / Action:**
  1. Rotate the Gmail App Password (`SMTP_PASS`) in the Google Account security console before production launch.
  2. Generate fresh random values for `JWT_SECRET`, `LEAD_WEBHOOK_SECRET`, and `IMAP_ENCRYPTION_KEY` in the target production environment secret manager (never copying development `.env` values to production).

#### P1-02: Legacy Archive (`tp_crm.zip`) and `.playwright-mcp` Exist in Parent Directory (`c:\Users\91944\tp_crm\`)
- **Severity:** **P1 (Distribution Hygiene)**
- **Affected Path:** `c:\Users\91944\tp_crm\tp_crm.zip` (`105,307,780` bytes, last modified `2026-10-08T10:31:57Z`) and `c:\Users\91944\tp_crm\.playwright-mcp`
- **Evidence:** Inside the Git repository (`c:\Users\91944\tp_crm\tp_crm`), there are `0` `.zip` files and `0` browser profile directories. However, one directory level above the repo (`c:\Users\91944\tp_crm\`), a legacy `tp_crm.zip` (~105 MB) and `.playwright-mcp` directory exist.
- **Impact:** Packaging the outer parent directory `c:\Users\91944\tp_crm` instead of `c:\Users\91944\tp_crm\tp_crm` (or `git archive`) would bundle the 105 MB legacy archive and browser automation artifacts.
- **Proposed Fix / Action:** Always build deployment artifacts from `c:\Users\91944\tp_crm\tp_crm` using `git archive` or `npm pack` (which respects `.gitignore` and `.npmignore`), and archive/remove the outer `tp_crm.zip` once authorized by the project owner.

---

### P2 — Medium Priority (Functional & Architectural Edge Cases)

#### P2-01: `quotation_revisions` Stores Header Totals and Item Summary Text Rather Than Full Per-Revision Line-Item JSON
- **Severity:** **P2 (Audit Granularity)**
- **Affected Module:** `routes/quotations.js` (lines 598–611) & `db/init.js` (`quotation_revisions` schema)
- **Evidence:** When a quotation is edited via `PUT /api/quotations/:id`, `routes/quotations.js` snapshots the previous version into `quotation_revisions` (`version`, `amount`, `discount_percent`, `taxable_value`, `total_amount`, `item`, `specifications`, `change_notes`, `revised_by`, `revised_at`) and then calls `saveQuotationItems(id, itemResult.items)`, which deletes and re-inserts rows in `quotation_items` for the current quotation.
- **Reproduction Steps:**
  1. Create a 2-item quotation (`v1`) and get it revised (`PUT /api/quotations/:id`) with 3 items (`v2`).
  2. Query `GET /api/quotations/:id/revisions` — the revision row for `v1` contains the accurate `v1` header totals (`taxable_value`, `total_amount`, `discount_percent`) and summary `item` string, while `quotation_items` holds the `v2` line items.
- **Impact:** Historical revision comparison shows header financial totals and summary item strings per version, but cannot reconstruct individual line-by-line HSN/unit-price arrays for older superseded versions (note: converted orders **do** preserve full line-item JSON in `orders.order_items_json`).
- **Proposed Fix (Sprint 3):** Add an `items_json TEXT` column to `quotation_revisions` and serialize the prior version's `quotation_items` array before calling `saveQuotationItems()`.

#### P2-02: PO Files Uploaded via `POST /api/quotations/:id/win` Use 3-Segment Path (`/uploads/orders/po/<filename>`) Instead of 4-Segment `/uploads/orders/po/:orderId/:filename`
- **Severity:** **P2 (Route Path Consistency)**
- **Affected Module:** `routes/quotations.js` (lines 1168–1177, 1301) and `server.js` (line 180)
- **Evidence:** `multer` in `routes/quotations.js` saves PO files flat inside `uploads/orders/po/<timestamp>-<filename>` and sets `po_file_path = '/uploads/orders/po/' + req.file.filename` (3 path segments after `/uploads`). Meanwhile, `server.js` line 180 defines `app.get('/uploads/orders/po/:orderId/:filename', ...)` (4 segments) and `server.js` line 218 defines `app.get('/uploads/:subfolder/:filename', ...)` (2 segments).
- **Reproduction Steps:**
  1. Convert a quote to an order with a PO PDF via `POST /api/quotations/:id/win`.
  2. Request `GET /api/orders/:id/po/download` -> returns `200 OK` with the PDF file (verified in `test/quotation-response-and-po-verification.js` and `test/export-and-documents-verification.js`).
  3. Request `GET /uploads/orders/po/<filename>` directly -> hits the `server.js:244` catch-all `app.use('/uploads', ...)` and returns `403 Forbidden`.
- **Impact:** The dedicated download endpoint `GET /api/orders/:id/po/download` works properly, and files remain protected (`403` on direct path), but any UI link pointing directly to `order.po_file_path` (`/uploads/orders/po/<filename>`) instead of `/api/orders/:id/po/download` will receive `403`.
- **Proposed Fix (Sprint 3):** Add a 3-segment route handler `app.get('/uploads/orders/po/:filename', requireAuth, ...)` in `server.js` that looks up the order by `po_file_path` and applies `canAccessScopedRecord(req.user, order, 'orders')`.

---

### P3 — Low Priority (Configuration & Test Script Polish)

#### P3-01: `.env.example` Omits Placeholder Keys for `SMTP_*`, `LEAD_WEBHOOK_SECRET`, and `ADMIN_*`
- **Severity:** **P3 (Documentation / Onboarding)**
- **Affected File:** `c:\Users\91944\tp_crm\tp_crm\.env.example`
- **Evidence:** `.env.example` defines 15 keys (`PORT`, `NODE_ENV`, `DATABASE_PATH`, `JWT_SECRET`, `IMAP_ENCRYPTION_KEY`, `TELEPHONY_*`, `COMPANY_*`), whereas `.env` uses 19 keys including `LEAD_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ADMIN_EMAIL`, and `ADMIN_PHONE`.
- **Proposed Fix:** Append empty placeholder keys for `LEAD_WEBHOOK_SECRET` and `SMTP_*` to `.env.example`.

#### P3-02: `scripts/verify-stage5-company-portal.js` Spawns Child Server With `DATABASE_PATH` Only
- **Severity:** **P3 (Test Harness Hygiene)**
- **Affected File:** `c:\Users\91944\tp_crm\tp_crm\scripts\verify-stage5-company-portal.js` (line 36)
- **Evidence:** `db/database.js` checks `process.env.TEST_DB_PATH || process.env.DATABASE_PATH`. `verify-stage5-company-portal.js` sets `DATABASE_PATH: TEMP_DB_PATH` when spawning its child server. If `TEST_DB_PATH` is not also set, or if someone runs the script without knowing `TEMP_DB_PATH` lifecycle, environment variable precedence should explicitly set both `TEST_DB_PATH: TEMP_DB_PATH` and `DATABASE_PATH: TEMP_DB_PATH`. (Also note: `scripts/verify-stage6-payroll.js` is the actual filename on disk for the prompt's `scripts/verify-stage6-payroll-reports.js`).

---

## 5. Database and Backup Safety Findings

### 5.1 Runtime Database Configuration
- Configured in `c:\Users\91944\tp_crm\tp_crm\db\database.js` (line 6):
  - Default runtime path: `c:\Users\91944\tp_crm\tp_crm\db\technopac.db`
  - Test override variables: `process.env.TEST_DB_PATH || process.env.DATABASE_PATH`

### 5.2 Live Database Integrity & Pre/Post Audit Comparison
Read-only checks were run against `c:\Users\91944\tp_crm\tp_crm\db\technopac.db` before and after executing all 11 verification suites:

| Metric / Check | Pre-Test Baseline | Post-Test Verification | Status |
| :--- | :--- | :--- | :--- |
| **File Path** | `c:\Users\91944\tp_crm\tp_crm\db\technopac.db` | `c:\Users\91944\tp_crm\tp_crm\db\technopac.db` | Identical |
| **File Size (Bytes)** | `2,416,640` | `2,416,640` | Identical (0 bytes changed) |
| **Last Modified (`mtime`)** | `2026-10-12T11:18:11.455Z` | `2026-10-12T11:18:11.455Z` | Untouched |
| **`PRAGMA integrity_check`** | `ok` | `ok` | Healthy |
| **`PRAGMA foreign_key_check`** | `0` violations | `0` violations | Healthy |
| **Total Tables** | `81` | `81` | Identical |

### 5.3 Key Table Row Counts in `db/technopac.db` (Read-Only Snapshot)

| Table Name | Pre-Test Count | Post-Test Count | Baseline Match |
| :--- | :---: | :---: | :---: |
| `users` | 33 | 33 | 100% Match |
| `branches` | 6 | 6 | 100% Match |
| `leads` | 151 | 151 | 100% Match |
| `lead_actions` | 105 | 105 | 100% Match |
| `quotations` | 7 | 7 | 100% Match |
| `quotation_items` | 0 *(legacy quotes pre-migration)* | 0 | 100% Match |
| `quotation_revisions` | 2 | 2 | 100% Match |
| `discount_approval_policies` | 8 | 8 | 100% Match |
| `product_price_list` | 9 | 9 | 100% Match |
| `orders` | 20 | 20 | 100% Match |
| `machines` | 5 | 5 | 100% Match |
| `warranties` | 5 | 5 | 100% Match |
| `service_complaints` | 49 | 49 | 100% Match |
| `service_visits` | 24 | 24 | 100% Match |
| `tasks` | 68 | 68 | 100% Match |
| `attendance` | 30 | 30 | 100% Match |
| `attendance_corrections` | 26 | 26 | 100% Match |
| `leave_requests` | 30 | 30 | 100% Match |
| `expense_claims` | 26 | 26 | 100% Match |
| `employee_targets` | 27 | 27 | 100% Match |
| `performance_scores` | 33 | 33 | 100% Match |
| `performance_adjustments` | 25 | 25 | 100% Match |
| `employee_salary_structures` | 34 | 34 | 100% Match |
| `payroll_runs` | 6 | 6 | 100% Match |
| `payslips` | 6 | 6 | 100% Match |
| `company_announcements` | 4 | 4 | 100% Match |
| `company_events` | 2 | 2 | 100% Match |
| `job_openings` | 2 | 2 | 100% Match |
| `daily_sales_logs` | 0 *(new Sprint 2B table)* | 0 | 100% Match |
| `audit_logs` | 2,436 | 2,436 | 100% Match |

### 5.4 Backups & Uploads Preservation
- **Database Backups Preserved:**
  - `c:\Users\91944\tp_crm\tp_crm\db\backups\technopac-2026-10-12T09-14-54-227Z.sqlite` (`1,150,976` bytes)
  - `c:\Users\91944\tp_crm\tp_crm\db\backups\technopac-2026-10-12T09-15-48-591Z.sqlite` (`1,150,976` bytes)
  - `C:\Users\91944\.gemini\antigravity\brain\628e20b7-4aed-4591-ae52-c009c1fc4a83\scratch\sprint1_backup\technopac.db.bak` (`2,379,776` bytes)
  - `C:\Users\91944\.gemini\antigravity\brain\628e20b7-4aed-4591-ae52-c009c1fc4a83\scratch\sprint1_backup\technopac_pre_sprint2.db.bak` (`2,404,352` bytes)
  - `C:\Users\91944\.gemini\antigravity\brain\628e20b7-4aed-4591-ae52-c009c1fc4a83\scratch\sprint1_backup\quarantined_artifacts\` (All quarantined profiles/logs preserved)
- **Uploaded Documents Preserved:**
  - `c:\Users\91944\tp_crm\tp_crm\uploads\` contains **228 files across 39 subdirectories (`11,923,514` bytes)** (`banners`: 2, `bills`: 46, `dealers`: 41, `feedback`: 20, `lead-actions`: 1, `marketing`: 17, `order-approvals`: 22, `orders`: 19, `quotations`: 1, `selfies`: 26, `signatures`: 10, `technical-data`: 23). Zero files were deleted or modified.

---

## 6. Files Inspected and Files Modified

### 6.1 Files Modified in Project Repository (`c:\Users\91944\tp_crm\tp_crm`)
- **Application / Test / Configuration Files Modified:** **0**
- **New Verification Report Created:** `c:\Users\91944\tp_crm\tp_crm\sprint1_sprint2_final_verification.md` (this report, as instructed in Step 6).

### 6.2 Files Inspected During This Verification
- **Configuration & Package Hygiene:**
  - `c:\Users\91944\tp_crm\tp_crm\server.js`
  - `c:\Users\91944\tp_crm\tp_crm\package.json`
  - `c:\Users\91944\tp_crm\tp_crm\.gitignore`
  - `c:\Users\91944\tp_crm\tp_crm\.npmignore`
  - `c:\Users\91944\tp_crm\tp_crm\.env.example`
  - `c:\Users\91944\tp_crm\tp_crm\.env` *(inspected key names & value lengths only via script; zero secret values printed)*
- **Database & Core Services:**
  - `c:\Users\91944\tp_crm\tp_crm\db\database.js`
  - `c:\Users\91944\tp_crm\tp_crm\db\init.js`
  - `c:\Users\91944\tp_crm\tp_crm\db\technopac.db` *(read-only PRAGMA & row-count inspection)*
  - `c:\Users\91944\tp_crm\tp_crm\middleware\auth.js`
  - `c:\Users\91944\tp_crm\tp_crm\services\crypto.js`
  - `c:\Users\91944\tp_crm\tp_crm\services\rbac-discount-engine.js`
  - `c:\Users\91944\tp_crm\tp_crm\services\pdf-generator.js`
  - `c:\Users\91944\tp_crm\tp_crm\services\performance-engine.js`
  - `c:\Users\91944\tp_crm\tp_crm\services\payroll-engine.js`
- **Backend Routes:**
  - `c:\Users\91944\tp_crm\tp_crm\routes\quotations.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\quote-portal.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\daily-tracker.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\hrms.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\users.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\orders.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\leads.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\webhooks.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\telephony.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\dealers.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\expenses.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\amc.js`
  - `c:\Users\91944\tp_crm\tp_crm\routes\service-complaints.js`
- **Frontend Views & Application Scripts:**
  - `c:\Users\91944\tp_crm\tp_crm\public\index.html`
  - `c:\Users\91944\tp_crm\tp_crm\public\js\app.js`
  - `c:\Users\91944\tp_crm\tp_crm\public\hrms.html`
  - `c:\Users\91944\tp_crm\tp_crm\public\js\hrms-app.js`
- **Test Suites & Existing Reports:**
  - `c:\Users\91944\tp_crm\tp_crm\test\sprint1-security-rbac-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\sprint2-workflows-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\e2e-complete-lifecycle.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\rbac-discount-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\quotation-workflow-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\quotation-response-and-po-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\order-workflow-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\reports-dashboard-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\test\export-and-documents-verification.js`
  - `c:\Users\91944\tp_crm\tp_crm\scripts\verify-stage5-company-portal.js`
  - `c:\Users\91944\tp_crm\tp_crm\scripts\verify-stage6-payroll.js`
  - `c:\Users\91944\tp_crm\tp_crm\sprint1_verification_report.md`
  - `c:\Users\91944\tp_crm\tp_crm\sprint2_verification_report.md`

---

## 7. Manual UAT Checklist (What Automated Tests Cannot Prove)

Because automated Node/HTTP test suites do not render CSS/DOM layouts in a real browser or connect to live third-party production accounts, execute the following checklist in a staging browser environment before production cutover:

### 7.1 Quotations, PDF Output, GST & Order Conversion (`public/index.html`)
- [ ] **Multi-Product Modal Interaction:** Log in as a `sales_engineer`, open **Create Quotation**, add 3+ machine/spare line items using **+ Add Line Item**, change quantities, per-line discounts, and GST rates (`18%`), and confirm the live Commercial Summary footer updates Subtotal, Discount, Taxable Value, GST, and Grand Total without console errors.
- [ ] **Floor Price & High-Value Warning Banner:** Enter a discount that drops net unit price below `min_selling_price` or set total above `₹15,00,000`; verify the UI badge transitions to `pending_approval` and displays the required approver tier (`branch_head` / `sales_head` / `super_admin`).
- [ ] **Quotation PDF Visual Layout:** Open `/api/quotations/:id/pdf` on an approved multi-item quotation and verify table column alignment (Item, HSN, Qty, Unit Price, Disc %, Taxable, GST %, Line Total), company logo/signature rendering, and page breaks on multi-page quotes.
- [ ] **Customer Quote Portal:** Open `/quote/:token` in an incognito window, verify multi-product table rendering, submit Customer Acceptance, and convert the quote to an Order (`Win`) with a sample PDF PO upload.

### 7.2 Salesman Panel & Daily Sales Tracker (`#view-daily-tracker`)
- [ ] **Daily Log Entry & Auto-Aggregation:** Log in as a `sales_engineer`, navigate to **Daily Sales Tracker**, click **+ Log Daily Activity**, verify that today's CRM calls, follow-ups, quotes, orders, and visits are pre-aggregated, add remarks/blockers, and save.
- [ ] **Target vs. Achievement Cards:** Switch months and verify the 6 progress cards (Revenue, Orders, Leads, Visits, Calls, Quotations) render progress bars and percentages accurately.
- [ ] **Role & Branch Filtering:** Log in as `branch_head` and `super_admin`; filter the Daily Sales Tracker by branch, salesperson, and date range (`from_date` / `to_date`).
- [ ] **CSV & Excel Downloads & Mobile Layout:** Click **Export CSV** and **Export Excel** (verify file opens cleanly in Excel), then test with an account having `export_allowed = 0` (verify toast error). Check responsive layout at `390x844` mobile viewport.

### 7.3 HRMS Employee, Geofence, Event & Job-Posting Screens (`public/hrms.html`)
- [ ] **Create & Edit Employee Modal:** Log in to `/hrms` as `super_admin`, open **Employees**, click **+ New Employee** to create a test user on a staging DB, then click **Edit** to change their branch, role, and active status (`is_active`).
- [ ] **Branch Geofence Configuration Modal:** In `/hrms` **Employees** pane, click **Branch Geofences**, update a branch's latitude, longitude, and radius (`meters`), and confirm persistence.
- [ ] **Company Hub Operations:** In `/hrms` **Company Hub**, test creating, editing, and deleting a Company Event, and creating, editing, closing, and deleting a Job Opening. Log in as a `branch_head` and confirm edit/delete buttons are blocked on company-wide (`All Branches`) announcements and events.

### 7.4 Upload Authorization & External Integrations
- [ ] **Direct Upload URL Access Check:** In two separate browser sessions (User A and User B), verify User B receives `403 Forbidden` when pasting User A's `/uploads/hrms/selfies/...` or `/uploads/hrms/bills/...` URL into the address bar.
- [ ] **External Integrations (Staging Credentials Required):**
  - [ ] **SMTP Email:** Trigger a quotation email or password reset using staging SMTP credentials and verify delivery.
  - [ ] **Exotel Telephony:** Test click-to-call and inbound webhook with live Exotel staging credentials (`TELEPHONY_MODE=live`).
  - [ ] **IndiaMART / TradeIndia Webhooks:** Send a live test lead from IndiaMART/TradeIndia webhook configuration with `x-webhook-secret` header and confirm lead creation & auto-assignment.

---

## 8. Remaining Sprint 3 Tasks (Prioritized)

Based on the full product architecture blueprint and the findings of this verification, the remaining **Sprint 3** scope is prioritized below:

| Priority | Task ID | Sprint 3 Module / Task | Description |
| :---: | :---: | :--- | :--- |
| **P1 (Pre-Sprint 3 Hygiene)** | **T3-00** | **Credential Rotation & Distribution Cleanup** | Rotate local `.env` secrets (`SMTP_PASS`, `JWT_SECRET`, `LEAD_WEBHOOK_SECRET`, `IMAP_ENCRYPTION_KEY`), update `.env.example` placeholders (P3-01), and remove/relocate the outer `c:\Users\91944\tp_crm\tp_crm.zip` archive (P1-02). |
| **P1 (Core Sprint 3)** | **T3-01** | **AMC & Warranty Renewal Automation Engine** | Automated 90/60/30/7-day expiry alerts, preventive maintenance (PM) visit scheduling calendar, AMC renewal quotation generation, and `amc_coordinator` workflow dashboard. |
| **P1 (Core Sprint 3)** | **T3-02** | **Service SLA Escalation, Spare Parts Inventory & Engineer Dispatch** | SLA breach timers (`response_due_at`, `resolution_due_at`), automated escalation to `service_manager`/`branch_head`, spare-part consumption stock deduction on service visit closure, and `purchase_stores` low-stock reorder alerts. |
| **P1 (Core Sprint 3)** | **T3-03** | **Order Dispatch, Installation Commissioning & Payment Milestone Tracking** | End-to-end post-order pipeline: Factory readiness -> Dispatch challan/LR upload -> Machine serial creation -> Installation ticket -> Customer sign-off -> Automatic warranty start date activation + Accounts payment milestone reminders. |
| **P2 (Enhancement)** | **T3-04** | **Quotation Revision Line-Item Snapshots & 3-Segment PO Upload Guard** | Resolve P2-01 (store `items_json` in `quotation_revisions` for full line-item diffing across revisions) and P2-02 (add `/uploads/orders/po/:filename` guard in `server.js`). |
| **P2 (Enhancement)** | **T3-05** | **Dealer Portal Self-Service & Commission Settlement** | Dedicated `dealer_partner` view for submitting dealer leads, tracking assigned quotations/orders, downloading technical catalogs, and viewing dealer commission/tier statements. |
| **P2 (Enhancement)** | **T3-06** | **Live External Integration Connectors & Health Diagnostics** | Admin Diagnostics panel for testing live SMTP, WhatsApp Business Cloud API templates, Exotel click-to-call/recording sync, and IndiaMART/TradeIndia pull/webhook logs with retry queues. |

---

## 9. Recommended Next Actions & Acceptance Criteria

### Task T3-00: Pre-Sprint 3 Credential Rotation & Config Polish
- **Recommended Action:** Update `.env.example` with empty placeholders for `LEAD_WEBHOOK_SECRET` and `SMTP_*`; rotate `SMTP_PASS` and secrets before production deployment; keep packaging strictly inside `c:\Users\91944\tp_crm\tp_crm`.
- **Acceptance Criteria:**
  1. `.env.example` contains all 19 configuration keys with safe placeholder values.
  2. Production secrets are injected via environment variables and pass startup validation (`server.js:35-40`).

### Task T3-01: AMC & Warranty Renewal Automation Engine
- **Recommended Action:** Extend `routes/amc.js` and `services/automation-engine.js` to scan expiring warranties/AMCs, auto-create renewal tasks/reminders for `amc_coordinator` and branch sales teams, and generate PM visit schedules.
- **Acceptance Criteria:**
  1. Warranties/AMCs expiring within 90/60/30/7 days automatically generate tracked renewal leads/tasks without duplicates.
  2. `amc_coordinator` can generate a renewal quotation or schedule a PM visit directly from the AMC dashboard.
  3. Automated verification suite confirms role permissions and expiry bucket calculations.

### Task T3-02: Service SLA Escalation & Spare Parts Stock Deduction
- **Recommended Action:** Enhance `routes/service-complaints.js` and `routes/spares.js` so logging spare parts used on a service visit deducts branch/central inventory and triggers reorder alerts when `stock_qty <= reorder_level`.
- **Acceptance Criteria:**
  1. Closing a service visit with consumed spares atomically decrements `spare_parts.stock_qty` and logs a stock movement audit row.
  2. Overdue SLA tickets flag `sla_breached = 1` and surface in the `service_manager` escalation queue.

### Task T3-03: Order-to-Installation & Warranty Activation Lifecycle
- **Recommended Action:** Connect `routes/orders.js` delivery/installation completion to automatic `machines` and `warranties` record provisioning and Accounts receivable milestone tracking.
- **Acceptance Criteria:**
  1. Marking an order `delivered` / `installed` prompts for or auto-registers machine serial numbers and activates standard warranty dates.
  2. Accounts and Sales can track advance, dispatch, and post-installation payment milestones per order.

### Task T3-04: Quotation Revision Line-Item Snapshots & Upload Route Parity
- **Recommended Action:** Add `items_json TEXT` to `quotation_revisions` in `db/init.js` and `routes/quotations.js`, and add `app.get('/uploads/orders/po/:filename', ...)` in `server.js`.
- **Acceptance Criteria:**
  1. `GET /api/quotations/:id/revisions` returns the full historical `items` array for every prior revision (`v1`, `v2`, etc.).
  2. Both `/api/orders/:id/po/download` and `/uploads/orders/po/:filename` enforce `canAccessScopedRecord` and return `200 OK` for authorized users and `403` for unauthorized users.

