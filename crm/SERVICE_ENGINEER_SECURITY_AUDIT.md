# TECHNOPAC CRM — SERVICE ENGINEER MASTER AUDIT
## COMPREHENSIVE SECURITY & RBAC AUDIT REPORT

**Document Version:** 1.0 (Master Audit Edition)  
**Date:** 2026-10-05  
**Auditor:** Principal Security & RBAC Auditor  
**Target Role:** Service Engineer (`tier: 'service_engineer'`, `role: 'staff'`, `access_scope: 'self_leads_only'`)  
**Audit Protocol:** EMPIRICAL STATIC & DYNAMIC TESTING (ZERO CODE/DB MODIFICATIONS)

---

### 1. Security Architecture & Role Definition

In Technopac CRM, authentication and access governance are implemented via a dual-layer model:
1. **Coarse Role (`users.role`):** `'admin'` vs. `'staff'`.
2. **Fine-Grained Role Tier (`users.tier`):** Defines operational authority across the 5 core tiers (`super_admin`, `branch_head`, `sales_engineer`, `service_engineer`, `accounts`) plus legacy tiers preserved in middleware.
3. **Territorial Access Scope (`users.access_scope`):** `'all_india'`, `'state_wise'`, `'branch_wise'`, or `'self_leads_only'`.

#### Service Engineer Profile in Audit:
- **Test User ID:** 20 (`svc.eng@technopac.com`)
- **Name:** Test Service Eng
- **Coarse Role:** `staff`
- **Tier:** `service_engineer`
- **Scope:** `self_leads_only`
- **State / Branch:** `Karnataka` (Branch ID: 3)
- **Password Status:** `must_change_password = 0` (bcrypt hashed)

---

### 2. Empirical Route Authorization & RBAC Test Matrix

Dynamic automated testing was executed against the running Technopac CRM server using active session tokens for user ID 20. The results are summarized below:

| Endpoint Tested | Method | Expected Privilege | Actual HTTP Status | Empirical Finding / Defense Mechanism | Security Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/admin/users` | `GET` | Super Admin Only | **403 Forbidden** | Blocked by `requireTier('super_admin')`. Returns error: *"Your role tier is not permitted to perform this action"*. | **SECURE** |
| `/api/settings` | `GET` | Admin Only | **403 Forbidden** | Blocked by `requireAuth` + role check. Returns error: *"Your role tier is not permitted to perform this action"*. | **SECURE** |
| `/api/admin/system-status` | `GET` | Super Admin Only | **403 Forbidden** | Blocked by governance middleware. Returns 403 JSON. | **SECURE** |
| `/api/accounts/payments` | `GET` / `POST` | Accounts & Management | **403 Forbidden** | Blocked by `ACCOUNTS_TIERS` guard. Service Engineer cannot inspect or record financial transactions. | **SECURE** |
| `/api/accounts/ledger` | `GET` | Accounts & Management | **403 Forbidden** | Blocked by `ACCOUNTS_TIERS` guard. Ledger and invoice data inaccessible. | **SECURE** |
| `/api/spares/requests/:id` | `PATCH` | Inventory / Branch Head | **403 Forbidden** | Blocked by `INVENTORY_TIERS`. Frontline engineers **cannot self-approve** their own spare part requests. | **SECURE** |
| `/api/spares/parts` | `GET` | All Authenticated Staff | **200 OK** | Read-only inventory catalog accessible. Returns part names, SKUs, and stock quantities. | **APPROPRIATE** |
| `/api/spares/requests` | `POST` | Field Staff | **200 OK** | Engineers can submit spare parts requests for approval. | **APPROPRIATE** |
| `/api/portal/service-engineer/summary` | `GET` | Service Engineer / Support | **200 OK** | Aggregates work queue strictly scoped to `owner_id = req.user.id`. | **APPROPRIATE** |
| `/api/service-complaints` | `GET` | Service Staff / Management | **200 OK** | Returns complaints filtered by user territory and ownership. | **APPROPRIATE** |
| `/api/amc/visits?mine=1` | `GET` | Service Staff | **200 OK** | Returns service visits where `owner_id = req.user.id`. | **APPROPRIATE** |
| `/api/attendance/live-roster` | `GET` | Management Tiers | **403 Forbidden** | Blocked by `WORKFORCE_HUB_TIERS`. Service Engineer cannot inspect company-wide attendance rosters. | **SECURE** |
| `/api/attendance/check-in` | `POST` | All Staff | **200 OK** | Engineer can record their daily attendance check-in with GPS coordinates. | **APPROPRIATE** |

---

### 3. Deep-Dive IDOR (Insecure Direct Object Reference) Inspection

#### 3.1 Customer Machine History IDOR Assessment
- **Endpoint:** `GET /api/portal/service-engineer/customer-history/:leadId`
- **Code Inspection ([`routes/portal.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/portal.js#L87-L123)):**
  ```javascript
  const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  const ownsAVisit = !!db.prepare('SELECT 1 FROM service_visits WHERE lead_id = ? AND owner_id = ?').get(req.params.leadId, req.user.id);
  const ownsAComplaint = !!db.prepare('SELECT 1 FROM service_complaints WHERE lead_id = ? AND owner_id = ?').get(req.params.leadId, req.user.id);
  const visible = (isManagement && visibleLeadsFilter([lead], req.user).length > 0) || ownsAVisit || ownsAComplaint;
  if (!visible) return res.status(403).json({ error: 'This customer is outside your access scope' });
  ```
- **Auditor Evaluation:**
  - In earlier versions of the CRM, this endpoint returned full lead details and AMC records for *any* lead ID supplied in the URL.
  - **Current Implementation Verified:** The route now rigorously verifies whether the requesting engineer owns at least one `service_visit` or `service_complaint` against the customer. If not, it rejects the request with `403 Forbidden`.
  - Furthermore, if not management, returned visits and complaints arrays are strictly filtered:
    `visits = visits.filter(v => v.owner_id === req.user.id);`
  - **Verdict:** **IDOR VULNERABILITY REMEDIATED AND SECURED.**

#### 3.2 Service Complaint Action IDOR Assessment
- **Endpoints:**
  - `POST /api/service-complaints/:id/visit/schedule`
  - `POST /api/service-complaints/:id/visit/reschedule`
  - `POST /api/service-complaints/:id/visit/start`
  - `POST /api/service-complaints/:id/visit/record-work`
  - `POST /api/service-complaints/:id/resolve`
  - `POST /api/service-complaints/:id/close`
- **Code Inspection ([`routes/service-complaints.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/service-complaints.js)):**
  - Every mutation endpoint executes `resolveComplaintForUser(req.params.id, req.user)` before applying state changes.
  - `resolveComplaintForUser` enforces:
    1. If `user.role === 'admin'` or `MANAGEMENT_TIERS.includes(user.tier)`: allowed if complaint matches branch territory.
    2. If `user.tier === 'service_engineer'`: allowed **ONLY IF `complaint.owner_id === user.id`**.
    3. Attempts by Engineer A to resolve, reschedule, or close a ticket assigned to Engineer B yield `403 Forbidden` (`"You are not assigned to this complaint"`).
  - **Verdict:** **STRICT OBJECT-LEVEL AUTHORIZATION ENFORCED.**

---

### 4. Public Webhook & Chatbot Ingestion Security Audit

- **Endpoint:** `POST /api/service-complaints/webhook` ([`routes/service-complaints-webhook.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/service-complaints-webhook.js))
- **Purpose:** Ingests automated service breakdown tickets from the public website chatbot.
- **Findings:**
  1. **Rate Limiting:** Enforces IP-based rate limiting (10 requests per 15-minute window).
  2. **Input Validation:** Enforces mandatory fields: `name`, `phone`, `complaint`, `product`, `state`.
  3. **Idempotency:** Implements an optional `idempotency_key` column to prevent duplicate submissions from network retries.
  4. **Security Risk Identified (GAP-18):** The endpoint does not require an HMAC signature or pre-shared webhook secret (`X-Technopac-Signature`). While acceptable for a public website chatbot form, any external party discovering the URL could script automated complaint submissions.
  - **Recommendation:** Introduce a shared secret header between the chatbot backend and the CRM API.

---

### 5. Legacy Roles & Tier Pollution Audit

Inspection of [`middleware/auth.js`](file:///c:/Users/91944/tp_crm/tp_crm/middleware/auth.js#L10-L25) reveals the following active `TIERS` enum:
```javascript
const TIERS = [
  'super_admin',
  'state_head',       // Legacy Tier
  'branch_head',
  'sales_manager',    // Legacy Tier
  'sales_engineer',
  'sub_marketer',     // Legacy Tier
  'support',          // Legacy Tier
  'production',       // Legacy Tier
  'accounts',
  'service_engineer'
];
```

#### Evaluation:
- **Five-Role Target Architecture:**
  1. `super_admin`
  2. `branch_head`
  3. `sales_engineer`
  4. `service_engineer`
  5. `accounts`
- **Legacy Tiers Present:** `state_head`, `sales_manager`, `sub_marketer`, `support`, `production`.
- **Impact on Service Engineer:**
  - `routes/portal.js` line 9 defines: `PORTAL_TIERS = ['service_engineer', 'support', ...MANAGEMENT_TIERS]`.
  - The presence of `support` in `PORTAL_TIERS` grants the legacy support role access to the service portal.
  - However, it does not elevate or grant unauthorized privileges to `service_engineer`.
  - **Conclusion:** Legacy tiers are harmlessly dormant for Service Engineer operations, but should be formally deprecated during future architectural cleanup.

---

### 6. Security Audit Summary

| Dimension | Evaluation | Status |
| :--- | :--- | :--- |
| **Authentication** | Bcrypt salted hashing, secure session cookies, mandatory initial password change (`must_change_password`). | **STRONG** |
| **Horizontal RBAC** | Strict branch-scoping and ownership validation (`owner_id = user.id`) on all service mutations. | **STRONG** |
| **Vertical RBAC** | Strict 403 Forbidden enforcement on Admin, Financial, Inventory Approval, and System Governance APIs. | **STRONG** |
| **Data Protection** | Customer machine history properly protected against unassigned technician scraping. | **STRONG** |
| **Audit Logging** | State changes, reassignments, and closures are logged to `audit_logs` with actor ID and timestamp. | **STRONG** |

---
*End of Security Audit Report. Refer to [SERVICE_ENGINEER_MASTER_AUDIT.md](file:///c:/Users/91944/tp_crm/tp_crm/SERVICE_ENGINEER_MASTER_AUDIT.md) for master findings.*
