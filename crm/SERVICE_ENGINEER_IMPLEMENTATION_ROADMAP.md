# TECHNOPAC CRM — SERVICE ENGINEER MASTER AUDIT
## FUTURE IMPLEMENTATION ROADMAP & ENGINEERING BLUEPRINT

**Document Version:** 1.0 (Master Audit Edition)  
**Date:** 2026-10-05  
**Author:** Principal Product Manager & CRM Solution Architect  
**Policy Reminder:** AUDIT & PLANNING BLUEPRINT ONLY — ZERO CODE/DATABASE CHANGES APPLIED DURING THIS AUDIT

---

### Roadmap Executive Summary

To elevate the Technopac CRM Service Engineer experience to full enterprise / MNC production readiness without disrupting existing frozen roles (Sales Engineer, Branch Head, Super Admin), a disciplined **5-phase sequential implementation roadmap** is recommended.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ PHASE 1: Frontline Portal Bug Fixes & Navigation Consolidation              │
│ (Zero Schema Changes · Immediate Relief · Eliminate Broken Clicks)          │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ PHASE 2: Unified Field Service Job Lifecycle                                │
│ (Harmonize AMC Visits & Breakdown Complaints · Unified Execution Flow)      │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ PHASE 3: Normalized Machine & Warranty Repository                           │
│ (Asset Registry · Serial Number Master · Warranty Entitlement Engine)       │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ PHASE 4: Job-Linked Spares Consumption & Inventory Traceability             │
│ (Link Part Requests to Work Tickets · Machine Maintenance Costing)          │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ PHASE 5: Field Mobile Ergonomics & Offline Caching                          │
│ (Industrial Touch Targets · Offline Field Notes · PWA Sync Resilience)      │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

### Detailed Phase Specifications

---

#### Phase 1: Frontline Portal Bug Fixes & Navigation Consolidation

- **Objective:** Eliminate silent UI button failures and strip away misleading navigation rail clutter for Service Engineers without any database schema migrations.
- **Exact Scope:**
  1. **Fix `openServiceResolve` Initialization Defect (GAP-01):** Update `openServiceResolve(id)` in `public/js/app.js` to inspect `window.portalSummary` first before falling back to `cache.visits`, or fetch `GET /api/amc/visits/:id` on demand.
  2. **Render Machine Commissioning Queue (GAP-06):** Add an "Assigned Installations" card to `#view-myportal` so `open_installations` returned by `/api/portal/service-engineer/summary` are visible to the technician.
  3. **Curate Navigation Rail (GAP-05):** Suppress administrative, financial, and management rail icons (`admintower`, `admin`, `users`, `accounts`, `marketing`, `dealers`, `expenses`, `statepanel`, `regional`, `rewards`, `reports`) for `currentUser.tier === 'service_engineer'`, leaving a clean 5-item rail:
     - 🔧 My Portal (`myportal` — Active Default)
     - 📑 AMC Contracts (`amc` — Read-only reference)
     - 🔩 Spare Parts (`spares` — Requisition & Catalog)
     - 📍 Workforce Attendance (`attendance` — Shift Check-in)
     - 🔔 Alerts & Notifications (`alerts`)
  4. **Promote Urgent Breakdowns:** Reorder timeline buckets on `#view-myportal` to place Emergency Breakdown Complaints at the top above routine AMC visits.
- **Dependencies:** None (Purely frontend JavaScript and DOM cleanup).
- **Risks:** Accidental suppression of shared rail buttons if not properly guarded by `currentUser.tier === 'service_engineer'`.
- **Acceptance Criteria:**
  - Clicking `"Open Ticket"` on an overdue or scheduled visit immediately opens `modalResolveService` with full customer and machine details.
  - Sidebar rail displays exactly 5 curated, fully functional icons for Service Engineers.
  - Zero 403 Forbidden errors triggered from inadvertent rail clicks.
  - Assigned machinery installations appear with customer name, phone, and scheduled commissioning date.
- **Regression Tests:**
  - Verify Super Admin, Branch Head, and Sales Engineer navigation rails remain 100% unchanged.
  - Verify Sales Engineer workspace (`tasks`, `enquiries`, `quotations`, `orders`) functions identically.
- **Browser UAT Requirements:**
  - Verify across 1440x900 and 390x844 viewports with 0 console errors.

---

#### Phase 2: Unified Field Service Job Lifecycle

- **Objective:** Harmonize the two disconnected service lifecycles (AMC Scheduled Visits and Breakdown Complaints) into a single unified job execution workflow.
- **Exact Scope:**
  1. **Harmonized Ticket State Machine:** Standardize status progression across both job types:
     `Assigned → Visit Scheduled → En Route / Checked In (GPS) → In Progress → Work Recorded → Resolved (Customer Signature) → Closed`.
  2. **Standardized Field Execution Modal:** Merge `modalResolveService` and `modalRecordServiceWork` into a single, high-performance Field Work Record modal that captures:
     - Problem Root Cause
     - Action Taken / Technical Diagnosis
     - Replaced Components (Spares)
     - Machine Operational Status (Optimal / Needs Follow-up / Breakdown)
     - On-site Field Photo
     - Customer Digital Sign-off Canvas (`canvas#scSigCanvas`)
  3. **Unified GPS Check-in & Check-out:** Standardize geolocation timestamp capture on both AMC and Breakdown visits.
- **Dependencies:** Phase 1 complete.
- **Risks:** Data synchronization between `service_visits` and `service_complaints` tables.
- **Acceptance Criteria:**
  - An engineer can complete an AMC preventive visit and a breakdown repair using the exact same intuitive 3-step field closeout dialog.
  - Both ticket types require client digital signature sign-off before closing.
  - Supervisors can view verified GPS check-in/out coordinates for all field visits.
- **Regression Tests:**
  - Customer chatbot webhook ticket generation (`POST /api/service-complaints/webhook`) remains fully operational.
  - AMC contract renewal reminders (`routes/amc.js`) continue calculating remaining visit counts accurately.
- **Browser UAT Requirements:**
  - Interactive test of digital signature canvas capture on mobile touchscreen (390x844).

---

#### Phase 3: Normalized Machine & Warranty Repository

- **Objective:** Eliminate free-text machine identity and establish a single pane of glass ("Machine 360") linking serial numbers, customer accounts, service history, and manufacturer warranty.
- **Exact Scope:**
  1. **Database Schema Architecture:**
     - Create `machines` table: `id`, `serial_number UNIQUE`, `product_id`, `customer_lead_id`, `order_id`, `installed_at`, `status`.
     - Create `warranties` table: `id`, `machine_id`, `start_date`, `end_date`, `terms`, `status ('active'|'expired')`.
  2. **Sale-to-Service Commissioning Handshake:** When an order is marked dispatched/delivered, automatically create a provisional machine record and assign the commissioning engineer.
  3. **Machine Dossier View:** Build a modal/drawer showing:
     - Machine Model & Specifications
     - Serial Number
     - Customer & Factory Location
     - Warranty Status (Days Remaining / Expired)
     - Active AMC Contract
     - Complete Historical Service Timeline (Past breakdowns, installed spares, technician notes).
- **Dependencies:** Phase 2 complete.
- **Risks:** Backfilling existing historical text strings (`TP-PK-2025-014`) into the new normalized table.
- **Acceptance Criteria:**
  - Selecting or entering a serial number auto-populates customer name, factory location, warranty validity, and prior service records.
  - Out-of-warranty machines are flagged with an amber warning badge, prompting the engineer to verify chargeable status.
- **Regression Tests:**
  - Verify existing `leads.product` and `orders.item` continue functioning for sales workflows without migration breakages.
- **Browser UAT Requirements:**
  - Test searching a machine serial number across desktop and mobile.

---

#### Phase 4: Job-Linked Spares Consumption & Costing

- **Objective:** Connect spare part requisitions directly to service jobs, eliminating inventory leakage and enabling accurate machine maintenance costing.
- **Exact Scope:**
  1. **Schema Linkage:** Add `job_id` / `complaint_id` foreign key and `machine_id` to `spare_part_requests`.
  2. **In-Job Requisition Quick Action:** Allow the engineer to requisition parts directly from within the Field Work Record modal with 1 click.
  3. **Stock Location Visibility:** Display branch warehouse location alongside stock counts so engineers know if parts are locally available or require dispatch from headquarters.
  4. **Job Cost Rollup:** Aggregate consumed parts cost onto the service resolution summary.
- **Dependencies:** Phase 2 and Phase 3 complete.
- **Risks:** Inventory team approval latency delaying frontline job closures.
- **Acceptance Criteria:**
  - 100% of spare part requests are tied to a valid service job ticket or machine serial number.
  - Field technicians can see current branch stock levels before placing requisitions.
- **Regression Tests:**
  - Existing `routes/spares.js` inventory approvals by Branch Head / Inventory Tiers remain functional.
- **Browser UAT Requirements:**
  - Test submitting a spare request from an active job card on mobile.

---

#### Phase 5: Field Mobile Optimization & Offline PWA Caching

- **Objective:** Provide a ruggedized, touch-first mobile experience capable of operating seamlessly inside industrial manufacturing plants with poor cellular connectivity.
- **Exact Scope:**
  1. **Industrial Touch Targets:** Increase button heights to a minimum of 44px × 44px across all mobile card templates.
  2. **Offline Draft Caching:** Leverage Service Worker and IndexedDB to cache active ticket details, work notes, and signatures locally on device.
  3. **Sync Indicator & Auto-Retry:** Display an offline banner when network drops; automatically sync draft resolutions once cellular connection resumes.
  4. **Direct Telephony Integration:** Provide a 1-tap `tel:` dialer button next to customer contact numbers, bypassing complex outbound call-center dialers.
- **Dependencies:** Phases 1–4 complete.
- **Risks:** Conflict resolution if an admin reassigns a ticket while an engineer is working offline.
- **Acceptance Criteria:**
  - An engineer can complete work notes and capture a signature while in airplane mode; the ticket syncs automatically when network reconnects.
  - Zero lost field reports due to poor factory connectivity.
- **Regression Tests:**
  - Verify offline Service Worker caching does not interfere with real-time sales lead alerts for Sales Engineers.
- **Browser UAT Requirements:**
  - Chrome DevTools offline network simulation test verifying draft preservation and reconnection sync.

---
*End of Implementation Roadmap. Refer to [SERVICE_ENGINEER_MASTER_AUDIT.md](file:///c:/Users/91944/tp_crm/tp_crm/SERVICE_ENGINEER_MASTER_AUDIT.md) for master findings.*
