# IT Administrator / CRM Administrator Panel — Gap Analysis

**Date:** 2026-10-23  
**Target Role:** `crm_admin` ("CRM / IT Administrator")  
**System:** Technopac CRM & HRMS (`C:\Users\91944\tp_crm\tp_crm`)  

---

## 1. Executive Summary

The Technopac CRM contains a sophisticated RBAC and security model. The `crm_admin` tier already exists in the system catalogue (`services/rbac-discount-engine.js`), defined as the "CRM / IT Administrator" with `all_india` default scope, 0% max discount, and strict denial of confidential purchase costs/margins and financial approval capabilities.

However, prior to this implementation, there was **no dedicated technical administration panel** for the CRM / IT Administrator. While the Super Admin had an executive control tower (`/api/admin`), the IT Administrator had to navigate standard sales/service views without an operational cockpit to monitor system health, inspect integration connectivity, review duplicate records, audit technical logs, or review backup archives.

This gap analysis documents existing capabilities to reuse, architectural boundaries to respect, and exact deliverables for the IT Administrator Panel.

---

## 2. Assessment of Existing Capabilities (Reuse vs Build)

| Functional Area | Existing Implementation in Codebase | Reusability & Approach | Gaps / Action Needed |
|---|---|---|---|
| **Role & Tier** | `services/rbac-discount-engine.js`: `ROLE_CATALOG` defines `crm_admin` ("CRM / IT Administrator", department 'IT & Systems', `can_view_margins: false`, `can_approve_discounts: false`). | **100% Reuse**: Do NOT create a new tier or role. Use `crm_admin`. | None. Tier is already established. |
| **Authentication & Middleware** | `middleware/auth.js`: `requireAuth`, `requireTier`, `requireModulePermission(module, actions)`, `requirePasswordChanged`. `GET /api/settings/my-permissions` returns user modules/panels. | **100% Reuse**: Mount IT Admin route under `/api/it-admin` with `requireTier('crm_admin', 'super_admin')`. | Ensure defence-in-depth on sub-routes. |
| **User & Role Provisioning** | `routes/auth.js`: `GET /api/auth/users`, `POST /api/auth/users`, `PATCH /api/auth/users/:id`. Gated by `user_role_management`. Server already enforces that `crm_admin` cannot provision/modify Super Admin accounts, cannot set `role: 'admin'`, and cannot remove the last Super Admin. | **100% Reuse**: Frontend user management calls existing `/api/auth/users` endpoints. Do NOT create duplicate user routes. | Build UI to list, filter, activate/deactivate, and assign non-privileged role templates. |
| **System Health & Workers** | `services/system-status.js`: `getWorkerStatuses()` tracks 15 background workers (intervals, last runs, health). `getDatabaseDiagnostics(db)` checks SQLite integrity, file size, table counts. `getSystemHealthPayload(db)` returns safe diagnostics with zero secrets. | **100% Reuse Backend Service**: Expose via `GET /api/it-admin/health` and `GET /api/it-admin/workers`. `/api/admin/system-health` is Super Admin only and remains untouched. | Create dedicated IT Admin health view rendering worker states and DB diagnostics. |
| **Integration Management** | `routes/settings.js`: `app_settings` stores `integration_credentials`. Secrets are encrypted with `services/secret-crypto.js`. Inbound webhook, WhatsApp, SMTP, Telephony, IndiaMART, Justdial, Alibaba. | **Partial Reuse**: `PATCH /api/settings/integrations` is Super Admin only (encrypts secrets). For IT Admin: provide read-only status and health check summary. | Build `GET /api/it-admin/integrations` providing status, completeness, error summary, and masking secrets as "set" / "not set". Do not expose plaintext secrets or keys. |
| **Technical & Security Logs** | `routes/audit-log.js` (`audit()` logs to `audit_logs`). `GET /api/admin/audit-logs` is Super Admin only and exposes all business events. | **Build Sanitized Endpoint**: `GET /api/it-admin/logs` queries `audit_logs` filtering for technical, configuration, authentication, and integration events, redacting sensitive commercial/HR fields. | IT Admin cannot see confidential payroll, bank, or margin records. Redact payloads. |
| **Backups** | `routes/export.js`: `POST /backup` and `GET /backups` are Super Admin only. `scripts/daily-backup.js` writes to `db/backups`. | **Build Read-Only Endpoint**: `GET /api/it-admin/backups` reads backup file metadata (`filename`, `size`, `created_at`, formatted size) without restore capability. | Provide read-only view. Restore is deferred with required safeguards. |
| **Duplicate Records** | `services/lead-duplicates.js`: `listFlags(user, isLeadVisible)` and `canReview(user)` already include `crm_admin` in `REVIEWER_TIERS`. | **100% Reuse Backend Service**: Expose candidate duplicates via `GET /api/it-admin/duplicates`. | Build review UI (candidate inspection only; NO merge or delete per prompt instructions). |
| **UI Container** | `public/index.html`: Views are `<section class="view">` elements switched by navigation. | **Add Container & Scripts**: Add `<link rel="stylesheet" href="css/it-admin.css">`, `<script src="/js/it-admin.js">`, and `<div id="itAdminRoot" class="view" hidden></div>`. | Nav button switch in `app.js` is delegated to Claude via `INTEGRATION_REQUESTS.md`. Standalone launcher / URL hash `#itadmin` supported in `it-admin.js`. |

---

## 3. Strict Separation of Duties (Section 12 & 13)

The CRM / IT Administrator must maintain strict separation from commercial and financial authority:

1. **Price List & Margins:**
   - Server enforces 403 on `GET /api/settings/price-list` and strips `purchase_cost` and `margin` for `crm_admin`.
   - IT Admin panel contains no pricing or margin views.
2. **Discount & Commercial Approvals:**
   - `services/rbac-discount-engine.js` sets `crm_admin` `default_max_discount_pct: 0` and `can_approve_discounts: false`.
   - IT Admin cannot approve quotations, discount exceptions, orders, or payments.
3. **Accounts & Payroll:**
   - Server returns 403 on `/api/accounts/*` and `/api/hrms/payroll/*` for `crm_admin`.
   - Technical log outputs strip salary, bank account numbers, IFSC codes, and pricing numbers.
4. **Administrative Escalation Guard:**
   - `routes/auth.js` explicitly blocks `crm_admin` from provisioning or modifying `super_admin` or assigning `role: 'admin'`.
   - Self-escalation in the RBAC matrix (`PUT /api/settings/rbac-matrix`) ignores changes to `super_admin` or `crm_admin` cells.

---

## 4. Scope Deliverables for this Session

1. **Backend Route:** `routes/it-admin.js` mounted at `/api/it-admin` with endpoints:
   - `GET /api/it-admin/overview`: Consolidated counts (active/inactive users, integration health, background worker status, latest backup, technical error summary).
   - `GET /api/it-admin/health`: System diagnostic info (runtime, memory, database integrity, table counts, gateway status).
   - `GET /api/it-admin/workers`: Detailed status of all 15 background sweepers/cron workers.
   - `GET /api/it-admin/integrations`: Connection and configuration status for SMTP, WhatsApp, Telephony, Inbound Webhook, IndiaMART, Justdial, Alibaba, LinkedIn (sanitized, zero plaintext secrets).
   - `GET /api/it-admin/logs`: Filterable, paginated technical & audit log with sensitive data redaction.
   - `GET /api/it-admin/backups`: Read-only backup history with timestamps, file sizes, and retention counts.
   - `GET /api/it-admin/duplicates`: Open duplicate record candidates from `services/lead-duplicates.js`.
2. **Frontend UI:**
   - `public/css/it-admin.css`: Clean, professional Salesforce Lightning / Technopac CRM styled CSS.
   - `public/js/it-admin.js`: Modular UI with 7 primary tabs (Overview, Users & Access, Integrations, Health & Workers, Technical Logs, Backup History, Duplicate Review) featuring loading, empty, error, and permission-denied states.
3. **Safe Additive Insertions:**
   - `server.js`: Mount `/api/it-admin` router.
   - `public/index.html`: Reference `css/it-admin.css`, `js/it-admin.js`, and inject `<div id="itAdminRoot" class="view" hidden></div>`.
4. **Integration Requests:**
   - `docs/it-admin/INTEGRATION_REQUESTS.md`: Request Claude to wire the navigation rail button in `public/js/app.js` when ready.
5. **Automated Verification:**
   - `test/it-admin-panel-verification.js`: Isolated test suite verifying endpoint access, RBAC separation, privilege escalation guards, secret redaction, and XSS safety.
   - Regression verification across `super-admin-requirements-verification.js`, `rbac-discount-verification.js`, etc.

