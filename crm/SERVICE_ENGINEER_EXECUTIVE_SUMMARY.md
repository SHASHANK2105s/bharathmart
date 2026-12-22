# TECHNOPAC CRM — SERVICE ENGINEER MASTER AUDIT
## EXECUTIVE SUMMARY & ARCHITECTURAL VERDICT

**Document Version:** 1.0 (Master Audit Edition)  
**Date:** 2026-10-05  
**Auditor Roles:** Principal Product Manager · Enterprise UX Architect · CRM Solution Architect · Security/RBAC Auditor  
**Audit Scope:** Technopac CRM Service Engineer Experience (`tier: 'service_engineer'`)  
**Audit Status:** COMPLETE — EMPIRICALLY VERIFIED (AUDIT ONLY — ZERO CODE/DATABASE CHANGES APPLIED)

---

### 1. Executive Verdict: Is the Service Engineer Panel Production-Ready?

**VERDICT: NOT PRODUCTION-READY (CONDITIONAL BLOCKED / SIGNIFICANT ARCHITECTURAL GAPS)**

While the underlying backend API contains sophisticated enterprise capabilities (such as automated round-robin / least-loaded engineer assignment, GPS check-in/out timestamps, digital customer signature capture, and strict branch-scoped authorization), the frontline frontend experience suffers from **severe structural disconnections**, **silent UI button failures**, **dual disjointed service lifecycles**, and **a total absence of a normalized Machine/Asset model**.

A field service engineer deployed today would experience:
1. **Broken Button Handlers on the Primary Portal Landing:** Clicking `"Open Ticket"` or `"View Ticket"` on assigned visits in `My Service Portal` silently fails because `openServiceResolve()` expects `cache.visits` to be pre-populated by an AMC view that was never opened.
2. **Dual Disconnected Ticket Universes:** Field engineers must navigate two fundamentally incompatible lifecycles: **AMC Scheduled Visits** (`SV-0001` via `routes/amc.js`) and **Breakdown Service Complaints** (`SC-0001` via `routes/service-complaints.js`). These two lifecycles have separate ID conventions, separate database tables, separate APIs, and inconsistent resolution workflows.
3. **Fragmented Machine & Warranty Context:** No central `machines` or `warranties` table exists. Machine identity is reduced to unvalidated free-text strings across enquiry leads, order items, AMC lines, and complaint forms. An engineer on site has no single pane of glass to view prior breakdown history, installed parts, or warranty entitlements.
4. **Desktop Navigation Clutter on Mobile:** Despite having an isolated portal, the global rail still exposes administrative/sales links (`amc`, `attendance`, `reports`, `alerts`, `reminders`, `feedback`, `dealers`, `marketing`, `spares`, `statepanel`, `rewards`, `expenses`, `regional`, `accounts`, `navPilotFeedback`) that result in either blank state views or permission confusion.

---

### 2. What Is Already Strong? (Verified Capabilities)

1. **Robust Backend RBAC & Least-Privilege Protection:**
   - Administrative and governance routes (`/api/admin/users`, `/api/settings`, `/api/admin/system-status`) return strict `HTTP 403 Forbidden` (`tier !== 'super_admin'`).
   - Financial data (`/api/accounts/payments`, `/api/accounts/ledger`) and commercial discounts are strictly forbidden to Service Engineers.
   - Spares approval (`PATCH /api/spares/requests/:id`) properly enforces `INVENTORY_TIERS`, preventing frontline engineers from self-approving inventory stock.
2. **Automated Dispatch & Intelligent Workload Balancing:**
   - `routes/service-complaints.js` includes automated engineer dispatch (`assignComplaintByWorkload()`) that evaluates active open complaints, engineer shift presence (`availability_status === 'Active'`), state territory, and round-robin tiebreaking (`last_assigned_at`).
   - When all engineers in a territory are unavailable, the system records explicit diagnostics in `assignment_failure_reason` rather than silently dropping tickets.
3. **Field Evidence Capture Backend:**
   - The `service_complaints` table supports digital customer signature capture (`customer_signature_path`), field photography (`photo_path`), check-in GPS latitude/longitude (`check_in_gps_lat`, `check_in_gps_lng`), and work duration tracking (`visit_started_at` to `check_out_at`).
4. **Portal Aggregation Endpoint (`GET /api/portal/service-engineer/summary`):**
   - The backend aggregates overdue visits, today's visits, upcoming visits, open complaints, spare requests, and pending AMC contracts in a single performant payload filtered strictly to `owner_id = req.user.id`.
5. **Clean Zero Horizontal Overflow Across Mobile Viewports:**
   - Full responsive testing across 7 standard viewports (1440x900 down to 360x800) verified **0px horizontal scrollbar leakage**, ensuring frontline field readiness on mobile devices.

---

### 3. What Are the Biggest Risks?

| Risk Category | Risk Summary | Severity |
| :--- | :--- | :--- |
| **Operational Execution** | Frontline engineers unable to open or resolve scheduled visit tickets from their primary dashboard due to `cache.visits` client-side initialization bug. | **P0 (Critical)** |
| **Data Integrity** | Lack of a normalized `machines` entity means serial numbers (`machine_serial_number`) are entered arbitrarily, preventing tracking of repeat machine failures, lemon machinery, or fleet analytics. | **P0 (Critical)** |
| **Business Warranty Loss** | Without a structured `warranties` table, engineers cannot verify whether replacement parts or labor are under manufacturer warranty or chargeable, risking substantial unrecovered parts costs. | **P0 (Critical)** |
| **Workflow Fragmentation** | Split architecture between AMC Visits (`service_visits`) and Complaints (`service_complaints`) creates conflicting operational SLAs, redundant status definitions, and split field reporting. | **P1 (High)** |
| **Frontline Cognitive Fatigue** | Sidebar rail displays 21 menu items on desktop, 15 of which either lead to blank screens, read-only empty lists, or unauthorized modules, cluttering field engineer focus. | **P1 (High)** |

---

### 4. What Are the Biggest UX Problems?

1. **Silent Failure of `"Open Ticket"`:** When viewing overdue or scheduled visits in `My Service Portal`, clicking the primary action button yields no response, no toast, and no modal.
2. **Double Service Ticket Language:** Engineers are presented with "Visits" in one section and "Complaints" in another section, each with different modal designs, different buttons, and different required fields.
3. **Missing Machine History on Field Screen:** When examining a breakdown ticket (`SC-0020`), the engineer cannot see what spares were installed 3 months ago or which technician serviced the machine previously without navigating away or asking support.
4. **Orphaned Installations Queue:** `routes/portal.js` calculates and returns `open_installations` (assigned machinery commissioning jobs), but `public/js/app.js` has no HTML container (`portalInstallations`) and completely drops the data.
5. **No Offline / Poor-Connectivity State Handling:** Field engineers servicing packaging machinery in rural agro-factories or industrial estates lack local persistence or sync indicators for job notes and signatures.

---

### 5. What Are the Biggest Workflow Continuity Problems?

```
Current Fragmented Reality:
[Enquiry / Sale] ───> [Order ORD-0001]
                            │
              ┌─────────────┴─────────────┐
              ▼                           ▼
    [Machine Serial: Free text]     [Installation: Hidden]
              │                           │
    ┌─────────┴─────────┐                 ▼
    ▼                   ▼           (Never shown in Portal)
[AMC Module]   [Service Complaint]
(SV-0001)           (SC-0001)
    │                   │
    ▼                   ▼
(cache.visits)    (portalSummary)
    │                   │
    └──── DISCONNECTED ─┘
```

1. **Sale to Service Handoff Break:** When an order is booked (`orders`), the serial number is free-text. When warranty begins or installation is scheduled (`installation_engineer_id`), the job is invisible in the portal.
2. **Preventive Maintenance vs. Breakdown Disconnection:** AMC contracts generate `service_visits` rows. Unscheduled customer breakdowns generate `service_complaints` rows. If a breakdown occurs during an active AMC, they remain two unrelated records with no cross-linking.
3. **Spares to Job Disconnection:** In `spare_part_requests`, requests link to `part_id` and `requested_by`, but have **no mandatory foreign key to `complaint_id` or `visit_id`**, leaving inventory consumption decoupled from the machinery job.

---

### 6. What Should NOT Be Changed? (Protected Core)

1. **DO NOT change frozen Sales Engineer, Branch Head, or Super Admin workflows.** All changes must be strictly isolated to `service_engineer` tier logic.
2. **DO NOT alter `routes/service-complaints.js` assignment algorithms** (`assignComplaintByWorkload`, round-robin rules, and branch state resolvers); they are well-architected.
3. **DO NOT weaken the existing RBAC boundaries**; strict 403 enforcement on settings, user management, and commercial discounts must remain inviolable.
4. **DO NOT modify the core database schema or existing tables during this audit cycle.**

---

### 7. What Must Be Fixed First? (Immediate Priorities)

1. **Fix `openServiceResolve` Ticket Viewer:** Ensure the portal modal can load visit data directly from `portalSummary.overdue_visits` or fetch `GET /api/amc/visits/:id` instead of crashing on uninitialized `cache.visits`.
2. **Curate Navigation Rail for Service Engineers:** Suppress irrelevant modules (`marketing`, `dealers`, `expenses`, `statepanel`, `rewards`, `regional`, `admintower`, `accounts`) exactly as was successfully done for the Sales Engineer panel.
3. **Surface Machine & Customer History Modal:** Connect the existing backend endpoint `GET /api/portal/service-engineer/customer-history/:leadId` to a prominent button on both AMC visits and service complaints.
4. **Render `open_installations`:** Add the commissioning/installation card to `My Service Portal` so machinery installations are visible to the assigned engineer.

---

### 8. Recommended Implementation Roadmap Summary

- **Phase 1: Frontline Portal Bug Fixes & Navigation Consolidation** (Zero schema changes; eliminate silent button failures and curate navigation).
- **Phase 2: Unified Service Job Queue & Execution Lifecycle** (Harmonize AMC visits and breakdown complaints into a single field execution flow with GPS and signature capture).
- **Phase 3: Normalized Machine & Warranty Repository** (Introduce structured asset registry linking serial numbers, customer accounts, and warranty dates).
- **Phase 4: Spares-to-Job Consumption Continuity** (Mandatory linkage of spare part requests to specific service job tickets).
- **Phase 5: Field Mobile Optimization & Offline Sync** (Touch-first mobile cockpit with local draft caching for low-connectivity factory environments).

---
*End of Executive Summary. Refer to [SERVICE_ENGINEER_MASTER_AUDIT.md](file:///c:/Users/91944/tp_crm/tp_crm/SERVICE_ENGINEER_MASTER_AUDIT.md) for full technical analysis.*
