# TECHNOPAC CRM — MASTER ROLE MAPPING & RBAC ARCHITECTURE SPECIFICATION
**Document Reference:** `TECHNOPAC_CRM_ROLE_MAPPING_2026-10-07.md`  
**Audit Baseline Date:** October 7, 2026  
**Auditor Roles:** Senior Product Architect, Business Analyst, Security & RBAC Auditor  
**Scope:** Architecture Diagram Baseline vs. Verified Live Build Role Hierarchy  
**Classification:** Product Architecture & Security Baseline

---

## 1. Executive Summary & Architectural Context

The official **TECHNOPAC CRM Requirement Architecture Diagram** (source baseline: `media_1791287178782_079d7a92.jpg`) defines a ten-role operational hierarchy reflecting a multi-tiered industrial enterprise structure. Across actual development, operational scaling, and verified freezing of the core panels (Super Admin, Branch Head, Sales Engineer, Service Engineer), Technopac CRM has consolidated these operational tiers into a **5-Core Role Architecture**.

The purpose of this document is to establish an exhaustive, empirical mapping between every role depicted in the requirement diagram and the live CRM build. This specification details:
1. Exact mapping of each diagram role into the current 5 core roles.
2. Responsibilities retained, responsibilities consolidated, and responsibilities deprecated.
3. Code-level evidence across middleware (`middleware/auth.js`), route guards, UI navigation filters, and database user tiers.
4. Recommendations for RBAC hygiene and schema alignment.

---

## 2. Core 5-Role Target Architecture Overview

In the live Technopac CRM build (`tp_crm/public/js/app.js` lines 42–64, `db/index.js`, and `routes/users.js`), the primary operational model is strictly bounded by five core role presets:

```mermaid
graph TD
    SA["1. Super Admin<br/><code>super_admin</code> / <code>all_india</code><br/>Full Cross-Branch & Corporate Governance"]
    BH["2. Branch Head<br/><code>branch_head</code> / <code>branch_wise</code><br/>Territory Leadership, Approvals & Routing"]
    SE["3. Sales Engineer<br/><code>sales_engineer</code> / <code>self_leads_only</code><br/>Frontline Presales, TIDS, Quotes & Orders"]
    SVE["4. Service Engineer<br/><code>service_engineer</code> / <code>self_leads_only</code><br/>Commissioning, AMC & Breakdowns"]
    ACC["5. Accounts & Finance<br/><code>accounts</code> / <code>all_india</code><br/>Payments, Dispatches & Financial Clearance"]

    SA --> BH
    BH --> SE
    BH --> SVE
    SA --> ACC
    ACC -.->|Commercial Clearance| SE
    ACC -.->|Dispatch Clearance| SVE
```

### Core Role Definitions:
1. **`super_admin`** (System Administrator & Executive Management):
   - Scope: `all_india`
   - Authority: Unrestricted visibility across all branches, users, configurations, audit trails, and financial metrics.
2. **`branch_head`** (Territory / Regional Operations Head):
   - Scope: `branch_wise` (or multi-state territory)
   - Authority: Full management of branch team, manual & automatic lead distribution, quotation approvals (up to 15% discount), route plan/expense approvals, and territory reporting.
3. **`sales_engineer`** (Frontline Technical Sales & Account Executive):
   - Scope: `self_leads_only`
   - Authority: Direct customer engagement, call/visit logging with GPS, technical data collection (TIDS), standard quotation generation, and order booking.
4. **`service_engineer`** (Field Service, Installation & After-Sales):
   - Scope: `self_leads_only`
   - Authority: Machine commissioning sign-off, warranty servicing, breakdown complaint resolution, AMC scheduled visits, and spare parts requests.
5. **`accounts`** (Finance & Commercial Operations):
   - Scope: `all_india`
   - Authority: Payment milestone verification, commercial credit approval, dispatch gate pass authorization, and Tally accounting exports.

---

## 3. Requirement Diagram vs. Live Build Mapping Matrix

The table below contrasts the 10 roles specified in the architectural lifecycle diagram against the verified 5-core target architecture.

| Diagram Role | Diagram Description / Function | Target CRM Role | Architecture Status | Responsibilities Retained | Responsibilities Consolidated | Gaps / Missing Items |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Super Admin** | Full CRM system owner, master settings, all-India view, reporting, audits. | `super_admin` | **COMPLETE** | Master controls, RBAC, user management, system audit logs, global analytics, campaign ROI. | Stage 6A Production sign-off fallback, multi-branch override. | None. Fully verified in Super Admin Freeze. |
| **2. State Head** | Regional oversight over one or more states, state-wide team management. | `branch_head` | **CONSOLIDATED** | State routing rules, territory performance tracking, regional approvals. | Merged into `branch_head` role. A Branch Head can manage multi-state territories via assigned branches. | Multi-tier rollup (State Head $\to$ Branch Head) is flattened into Branch Head. |
| **3. Branch Head** | Branch operations, quotation approval, task escalation, branch analytics. | `branch_head` | **COMPLETE** | Lead assignment, quotation commercial approval, expense approval, team attendance, branch KPIs. | Absorbed State Head territory supervision and Sales Manager frontline coaching. | None. Fully verified in Branch Head Freeze. |
| **4. Sales Manager** | Frontline sales supervision, quota tracking, lead distribution, deal approvals. | `branch_head` | **CONSOLIDATED** | Direct sales rep oversight, pipeline review, re-assignment of stalled leads. | Merged into `branch_head`. Single managerial layer per branch prevents duplicate approval chains. | Dedicated frontline sales coach role without branch admin duties does not exist. |
| **5. Sales Engineer** | Calling, visits, requirement collection, quotation, follow-ups, win/loss. | `sales_engineer` | **COMPLETE** | Lead follow-ups, GPS visits, TIDS 9-field capture, quote building, order win, customer handoff. | Frontline role strictly maintained as intended. Fully verified in SE Phases 1–5. | None. Verified and frozen. |
| **6. Sub Marketer / Digital Marketer** | Campaign creation, lead source logging, ad spend tracking, CPL analysis. | `super_admin` / `branch_head` (External Agency) | **CONSOLIDATED / PARTIAL** | Marketing campaigns table (`marketing_campaigns`), spend logs, lead source attribution (`utm_source`). | Managed by Super Admin/Branch Head or external agency via webhook ingestion. | No restricted portal dedicated exclusively to external digital marketers. |
| **7. Service Engineer** | Machine commissioning, breakdown repairs, AMC service visits, spare requests. | `service_engineer` | **COMPLETE** | Commissioning queue, digital customer sign-off, breakdown tickets, spare part requests, AMC logs. | Frontline field engineering strictly maintained. Verified in Service Engineer Phases 1–3. | None. Verified and frozen. |
| **8. Support / Service Team** | Inbound complaint intake, ticket dispatch, customer helpdesk, AMC scheduling. | `branch_head` / `service_engineer` | **CONSOLIDATED** | Automated breakdown intake, automated AMC visit generation, customer feedback triggers. | Automated workflows replace manual helpdesk dispatchers; Branch Head oversees escalations. | Dedicated central call-center support agent interface is omitted. |
| **9. Accounts** | Payment verification, dispatch clearance, invoicing, Tally ledger export. | `accounts` | **COMPLETE** | Payment records (`payments`), financial dispatch approval (`POST /api/orders/:id/clear-dispatch`), Tally export. | Dedicated commercial gatekeeper role actively preserved in RBAC and routes. | None. Code and RBAC active. |
| **10. Production Team** | Stage 6A Post-Order technical approval, BOM check, engineering freeze, factory dispatch. | `super_admin` / `branch_head` | **CONSOLIDATED** | 7-point technical verification checklist, engineering freeze flag, order stage advance to In Production. | Stage 6A is executed by Super Admin or Branch Head with engineering authority. | Standalone production-only panel login is not segregated from management. |

---

## 4. Deep-Dive Role Analysis & Transition Profiles

### 4.1. Super Admin (`super_admin`)
- **Diagram Mandate:** Central authority for overall business performance, security governance, and multi-tier configuration.
- **Current Implementation:**
  - Database Tier: `super_admin` (Coarse Role: `admin`, Scope: `all_india`).
  - Code Guards: `requireAdmin` (`middleware/auth.js` line 35), `requireTier('super_admin')`.
  - Frontend View: Full access to Cockpit, Leads, Quotations, Orders, Machines, AMC, Complaints, Expenses, Marketing, Reports, Audit Logs, and User Administration.
  - Verification Evidence: Frozen Super Admin User Guide & Audit artifacts (`Technopac_Super_Admin_Panel_Complete_User_Guide_2026-10-01.docx`).
- **Architectural Assessment:** **100% COMPLETE**.

---

### 4.2. State Head $\rightarrow$ Branch Head Consolidation
- **Diagram Mandate:** Oversight of a geographical State (e.g., Maharashtra, Gujarat, Tamil Nadu), directing Branch Heads and coordinating interstate lead transfers.
- **Consolidation Rationale:**
  - Technopac’s operational structure currently assigns Branch Heads to regional operational hubs that cover state-level territories (e.g., Western Region, Southern Region).
  - Introducing a separate `state_head` layer above `branch_head` created duplicate approval overhead for quotations and expense claims without providing functional differentiation in small-to-medium branch structures.
- **Code Footprint:**
  - In `middleware/auth.js` line 11, `'state_head'` remains defined in `TIERS` and is included in `MANAGEMENT_TIERS` (`app.js` line 50).
  - In `routes/leads.js` line 17, `state_head` is permitted managerial actions (lead reassignment, broadcast view).
  - In the live database (`db/technopac.db`), zero active users are assigned the tier `state_head`. All regional leaders operate under `branch_head`.
- **Architectural Assessment:** **CONSOLIDATED INTO `branch_head`**. Clean operational simplification.

---

### 4.3. Branch Head (`branch_head`)
- **Diagram Mandate:** Operational leader of a branch or regional hub. Responsible for lead distribution, sales performance, commercial approvals, and field discipline.
- **Current Implementation:**
  - Database Tier: `branch_head` (Coarse Role: `branch_head` / `staff`, Scope: `branch_wise`).
  - Gated Actions:
    - Reassignment of incoming unassigned or stalled leads (`PUT /api/leads/:id/reassign`).
    - Quotation discount approval up to 15% (`POST /api/quotations/:id/approve`).
    - Route plan inspection and field expense sign-off (`POST /api/expenses/:id/approve`).
    - Live team attendance and break monitoring (`GET /api/attendance/live-roster`).
    - Stage 6A Post-Order technical sign-off and factory handoff.
- **Architectural Assessment:** **100% COMPLETE & FROZEN**.

---

### 4.4. Sales Manager $\rightarrow$ Branch Head Consolidation
- **Diagram Mandate:** Direct supervisor of frontline Sales Engineers, running daily standups, checking follow-up compliance, and intervening in stalled negotiations.
- **Consolidation Rationale:**
  - In Technopac’s branch-centric organization, the Branch Head directly performs daily pipeline reviews, attendance checks, and follow-up coaching via the Branch Cockpit.
  - A separate `sales_manager` role would create redundant reporting lines and split commercial approval authority.
- **Code Footprint:**
  - `'sales_manager'` is listed in `TIERS` (`middleware/auth.js`) and `MANAGEMENT_TIERS` (`app.js`).
  - No active users exist with `tier = 'sales_manager'`.
- **Architectural Assessment:** **CONSOLIDATED INTO `branch_head`**.

---

### 4.5. Sales Engineer (`sales_engineer`)
- **Diagram Mandate:** Frontline technical consultative sales. Owns the customer relationship from initial assignment through qualification, pre-sales technical sizing (TIDS), commercial quotation, negotiations, and booking.
- **Current Implementation:**
  - Database Tier: `sales_engineer` (Coarse Role: `staff`, Scope: `self_leads_only`).
  - Live Users: 30 active Sales Engineers.
  - Verified Functionality:
    - Access strictly restricted to assigned leads (`customer_lead_id` scoping in SQL).
    - Frontline activity logging: Calls (with call duration & outcome), WhatsApp messages, Physical Visits (with geo-tagging and site photos).
    - Technical Discovery (TIDS): Full access to the 9 technical fields (`bag_type`, `filling_speed`, `accuracy_requirement`, `bulk_density`, `operating_environment`, `compressed_air_available`, `power_supply`, `budget_range`, `special_requirements`).
    - Quotations: Builds line-item quotations inheriting TIDS specs. Strictly prevented from dispatching unapproved quotations with $>10\%$ discount (`HTTP 409 Conflict`).
    - Order Booking: Initiates win transitions creating locked order records.
- **Architectural Assessment:** **100% COMPLETE & FROZEN** (Phases 1–5 verified).

---

### 4.6. Sub Marketer / Digital Marketer
- **Diagram Mandate:** Manage digital campaigns across Google Ads, Meta, LinkedIn, IndiaMART; track budget spend; measure Cost Per Lead (CPL); feed verified enquiries into the CRM.
- **Current Implementation & Consolidation:**
  - Marketing tables exist and are functional: `marketing_campaigns`, `campaign_spend_logs`, `marketing_tasks`.
  - Routes in `routes/marketing.js` provide full CRUD for campaigns, daily spend entries, and CPL calculations (`total_spend / total_leads`).
  - Lead attribution is captured dynamically via `utm_source`, `utm_medium`, `utm_campaign`, and `source` columns in `leads`.
  - In practice, Technopac utilizes external marketing agencies or corporate administrators (`super_admin`) to review campaigns. A standalone portal for an internal junior marketer is not actively utilized.
- **Architectural Assessment:** **CONSOLIDATED INTO `super_admin` / EXTERNAL AGENCY**.

---

### 4.7. Service Engineer (`service_engineer`)
- **Diagram Mandate:** Post-sales field technical execution. Performs machine commissioning, customer training, warranty troubleshooting, breakdown maintenance, and scheduled AMC inspections.
- **Current Implementation:**
  - Database Tier: `service_engineer` (Coarse Role: `staff`, Scope: `self_leads_only`).
  - Active Users: Dedicated field service personnel.
  - Verified Functionality:
    - Dedicated Service Engineer Portal (`/api/portal/summary`).
    - Commissioning Queue: Tracks assigned machine installations, site readiness, digital customer sign-off with OTP/signature.
    - Breakdown Complaints: Self-assignment, diagnostic updates, spare parts request modal linked to `machine_id`.
    - AMC Servicing: Scheduled visit checklist execution and service report generation.
- **Architectural Assessment:** **100% COMPLETE & FROZEN** (Phases 1–3 verified).

---

### 4.8. Support / Service Team $\rightarrow$ Automation & Service Engineer Consolidation
- **Diagram Mandate:** Inbound helpdesk taking phone calls from customers with breakdowns, logging complaints, and assigning engineers.
- **Consolidation Rationale:**
  - Replaced by automated intake: Central Customer Portal, WhatsApp breakdown bot / incoming webhook, and direct CRM complaint registration by Branch Head or Sales Engineer.
  - Intelligent least-loaded routing dispatches complaints directly to the territory Service Engineer without requiring manual human dispatcher intervention.
- **Architectural Assessment:** **CONSOLIDATED VIA AUTOMATION & SERVICE MODULE**.

---

### 4.9. Accounts & Finance (`accounts`)
- **Diagram Mandate:** Financial compliance, advance payment verification, customer credit ledger, dispatch gate pass authorization, and ERP/Tally integration.
- **Current Implementation:**
  - Database Tier: `accounts` (Coarse Role: `staff`, Scope: `all_india`).
  - Gated Actions:
    - Route `routes/accounts.js` and `routes/orders.js`:
      - Advance payment logging against orders (`POST /api/orders/:id/payments`).
      - Financial Clearance Authorization: `POST /api/orders/:id/clear-dispatch` (Order cannot advance to Dispatch without Accounts sign-off).
      - Tally XML / Excel ledger export (`GET /api/reports/tally-export`).
- **Architectural Assessment:** **100% COMPLETE & ACTIVE**.

---

### 4.10. Production Team $\rightarrow$ Stage 6A Engineering Review Consolidation
- **Diagram Mandate:** Factory manufacturing team reviewing technical specifications before fabricating machines; placing engineering freezes; ensuring factory QA checklist completion.
- **Current Implementation & Consolidation:**
  - Production workflows are embedded directly in the Post-Order lifecycle (`routes/orders.js`).
  - Stage 6A: 7-point engineering review checklist (`p1_review_status`, `p2_bom_generated`, `p3_specs_confirmed`, etc.).
  - Engineering Freeze: Immutability lock preventing sales changes once production commences.
  - Executed by Super Admin or Branch Head with production authorization. A dedicated isolated production floor portal is not maintained.
- **Architectural Assessment:** **CONSOLIDATED INTO STAGE 6A TECHNICAL HANDOFF**.

---

## 5. Security & RBAC Enforcement Matrix

The following matrix documents the exact code-level authorization rules governing access across the system:

```
+------------------------+-------------+-------------+----------------+------------------+----------+
| Resource / Action      | super_admin | branch_head | sales_engineer | service_engineer | accounts |
+------------------------+-------------+-------------+----------------+------------------+----------+
| System Configuration   |     ALL     |    DENIED   |     DENIED     |      DENIED      |  DENIED  |
| User Account Creation  |     ALL     |    DENIED   |     DENIED     |      DENIED      |  DENIED  |
| Global Lead Visibility |  ALL INDIA  | BRANCH ONLY |   OWN LEADS    |      DENIED      |  DENIED  |
| Lead Reassignment      |     YES     | BRANCH ONLY |     DENIED     |      DENIED      |  DENIED  |
| Technical Data (TIDS)  |  READ/WRITE |  READ ONLY  |   READ/WRITE   |    READ ONLY     |  DENIED  |
| Quotation Creation     |     YES     |     YES     |      YES       |      DENIED      |  DENIED  |
| Quote Discount Approval|     ALL     |  UP TO 15%  |     DENIED     |      DENIED      |  DENIED  |
| Order Stage 6A Freeze  |     YES     |     YES     |     DENIED     |      DENIED      |  DENIED  |
| Payment / Clearance    |     YES     |  READ ONLY  |   READ ONLY    |      DENIED      |   ALL    |
| Commissioning Sign-off |     YES     |     YES     |     DENIED     |     OWN JOBS     |  DENIED  |
| Breakdown Resolution   |     YES     |     YES     |     DENIED     |     OWN JOBS     |  DENIED  |
| Spare Part Approval    |     YES     |     YES     |     DENIED     |   REQUEST ONLY   |  DENIED  |
| Expense Claim Sign-off |     ALL     | BRANCH ONLY |     DENIED     |      DENIED      |  DENIED  |
| Marketing Spend Admin  |     ALL     | BRANCH ONLY |     DENIED     |      DENIED      |  DENIED  |
+------------------------+-------------+-------------+----------------+------------------+----------+
```

---

## 6. Codebase Evidence & Verification References

1. **`middleware/auth.js` (lines 10–23):**
   - Declares legacy `TIERS` array alongside 5 target tiers.
   - Enforces `requireTier()`, `requireAuth()`, and `requireAdmin()`.
2. **`tp_crm/public/js/app.js` (lines 42–64):**
   - Declares active `ROLE_TIERS`: `super_admin`, `branch_head`, `sales_engineer`, `service_engineer`, `accounts`.
   - Declares `ROLE_PRESETS` specifying role, scope, and operational boundary.
   - Declares `MANAGEMENT_TIERS` (`super_admin`, `state_head`, `branch_head`, `sales_manager`).
   - Declares `TECH_DATA_WRITE_TIERS` (`super_admin`, `sales_engineer`, `service_engineer`).
3. **`routes/leads.js` (lines 15–35, 120–160):**
   - Enforces territorial and ownership filtering:
     - `all_india`: unrestricted query.
     - `branch_wise`: `WHERE branch_id = ?`.
     - `self_leads_only`: `WHERE assigned_to = req.user.id`.
4. **`routes/quotations.js` (lines 80–125):**
   - Prevents frontline dispatch if discount $>10\%$ without management approval (`HTTP 409`).
   - Restricts approval endpoint to `MANAGEMENT_TIERS` (`HTTP 403`).
5. **`routes/orders.js` (lines 210–260, 410–445):**
   - Enforces Stage 6A technical checklist completion before transitioning to `'In Production'`.
   - Restricts financial dispatch clearance to `accounts` and `super_admin`.

---

## 7. Strategic Recommendations & Role Deprecation Policy

1. **Retain 5 Core Roles as the Official System Standard:**
   - Formally document the 5-role model (`super_admin`, `branch_head`, `sales_engineer`, `service_engineer`, `accounts`) as the final production architecture.
2. **Preserve Legacy Enum Compatibility in Code:**
   - In `middleware/auth.js`, retain legacy tier strings (`state_head`, `sales_manager`, `sub_marketer`, `support`, `production`) to prevent runtime breaking changes if historical records or third-party webhooks reference them.
3. **UI Pristineness:**
   - Continue strictly offering the 5 core presets in all user creation forms, role pickers, and documentation to maintain a streamlined UX.
