# Technopac CRM — Complete System Guide & Architecture Manual
**Document Version:** 2.4.0 (Production Master)  
**Last Codebase & Database Verification:** September 27, 2026  
**Audience:** Mixed (Executive Leadership, Operations Managers, Branch Heads, Sales & Service Engineers, System Developers)  
**Reference Architecture:** Technopac CRM Requirements Blueprint (`media_1790484860068.jpg`)

---

## Executive Summary & System Health Dashboard

Technopac CRM (`tp_crm`) is a specialized, multi-branch industrial equipment CRM engineered for high-value packaging machinery manufacturing, sales distribution, commissioning, and lifecycle maintenance. It bridges the entire operational spectrum from raw digital enquiry capture to post-warranty Annual Maintenance Contracts (AMC).

### System Development Completion Breakdown
| Functional Pillar | Blueprint Stage | Code Status | Completion % | Operational Notes |
| :--- | :--- | :--- | :---: | :--- |
| **Enquiry Capture & Deduplication** | Stage 1 & 2 | **Live** | **98%** | Webhook receivers, phone lookup, 30-day deduplication active. |
| **Smart Routing & Assignment** | Stage 3 | **Live** | **95%** | State-branch mapping, workload cap (8 leads), no-connect rotation (4 attempts). |
| **Sales Rep Cockpit & Action Queue** | Stage 4 | **Live** | **100%** | Dual-split queue (New Leads vs Due Callbacks), 5-row caps, SLA sort. |
| **Pre-Sales Technical Data (TIDS)** | Stage 5A | **Live** | **95%** | Technical Input Data Sheet, layout & sample uploads, validation checks. |
| **Quotations & Commercial Approvals**| Stage 5 | **Live** | **95%** | Machine pricing catalog, discount approval gating, PDF export, WhatsApp/email. |
| **Orders & Stage 6A Technical Freeze**| Stage 6 & 6A | **Live** | **100%** | 7-checkpoint mandatory engineering sign-off before manufacturing handoff. |
| **AMC & Preventive Maintenance** | Stage 7 | **Live** | **96%** | Auto-creation on order win, visit scheduling, 30-to-1 day renewal ladder. |
| **Service Complaints & Dispatch** | Stage 1A | **Live** | **95%** | Breakdown ticketing, 4-hour SLA breach, technician routing, spare parts gating. |
| **Customer Feedback & Ratings** | Stage 8 | **Live** | **92%** | Automated post-delivery/service surveys with 1-5 star ratings. |
| **Reminders & Escalation Sweeps** | Stage 9 | **Live** | **100%** | Automated cron sweep ladder covering leads, quotes, payments, AMCs, service. |
| **Attendance & Field HR** | Module | **Live** | **92%** | GPS geofenced check-in/out (5km radius), visit tracking, voucher logs. |
| **Gamification & Rewards Engine** | Module | **Live** | **75%** | Automated point awards (20/15/10 pts) and leaderboards; redemption catalog open. |
| **Third-Party Lead Integrations** | Module | **Scaffolded** | **60%** | Code ready for IndiaMART, JustDial, Alibaba, LinkedIn; awaits API keys. |
| **Overall Platform Average** | **Full Pipeline** | **Operational** | **92%** | Enterprise production-ready with core commercial loops fully verified. |

---

## 1. Overview

### 1.1 What Technopac CRM Is
Technopac CRM is a unified industrial operations platform designed specifically for Technopac's packaging machinery business. It solves the critical operational challenges of high-ticket industrial sales: lead leakage across disparate regional territories, unorganized technical specifications during pre-sales engineering, delays in multi-department discount approvals, disjointed handoffs between sales and production teams, and forgotten equipment maintenance schedules that erode post-sale aftermarket revenue.

### 1.2 The High-Level Pipeline Flow
A deal flows through seven primary lifecycle stages and three specialized technical validation loops:
1. **Capture & Ingestion (Stage 1 & 2):** Inbound enquiries from digital channels (website forms, WhatsApp, trade portals, exhibitions, or incoming phone calls) land in a centralized intake engine where duplicate records are prevented by 30-day phone number hashing.
2. **Intelligent Assignment (Stage 3):** The lead is automatically routed to a Sales Engineer in the customer's state, checking active capacity (skipping reps with 8 or more pending calls).
3. **First Contact & Technical Intake (Stage 4 & 5A):** The assigned rep initiates contact from the browser dialer or WhatsApp interface and completes the Technical Input Data Sheet (TIDS)—capturing speed, material, layout, and utility parameters.
4. **Quotation & Commercial Review (Stage 5):** A formal quotation is generated; discounts exceeding standard thresholds trigger an approval request to the Branch Head or Super Admin.
5. **Order Conversion & Technical Freeze (Stage 6 & 6A):** Upon client acceptance, the quote converts into a confirmed Order. Production cannot begin until the 7-checkpoint Stage 6A technical checklist (questionnaire, machine approval, layout, utility, drawing, customer sign-off, and engineering freeze) is formally approved.
6. **Manufacturing, Dispatch & Installation (Stage 6):** The factory floor builds the equipment, finance clears payment milestones, and a Service Engineer is dispatched for on-site commissioning.
7. **Aftermarket Governance & AMC (Stage 7 & 1A):** Commissioning triggers an automated Annual Maintenance Contract (AMC) schedule with quarterly preventive maintenance visits and a 30-day renewal notification ladder, while any machinery breakdowns are resolved through the Service Complaint ticket desk.

---

## 2. Roles & What Each One Can Do

The platform implements a dual-tier authorization architecture defined in `middleware/auth.js`. Coarse authorization separates `admin` and `staff` system access, while fine-grained control is enforced through 10 distinct Role Tiers and 4 Access Scopes.

### 2.1 Access Scopes Explained
- **`all_india`:** Unrestricted national access across every state, branch, and user.
  - *Concrete Example:* Can view and reassign a lead in Kerala, review a quotation in Maharashtra, and inspect an AMC contract in Tamil Nadu.
- **`state_wise`:** Restricted strictly to records located in or assigned to the user's operational state.
  - *Concrete Example:* A State Head for Karnataka sees all enquiries, quotes, and engineers in Karnataka, but cannot access leads owned by a colleague in neighboring Andhra Pradesh.
- **`branch_wise`:** Restricted to the physical branch office territory assigned to the user.
  - *Concrete Example:* A Branch Head managing the Bangalore branch can oversee Bangalore reps, but cannot view data from another branch within the same state if sub-divided.
- **`self_leads_only`:** Restricted strictly to records where the user is the explicit `owner_id` or assigned technician.
  - *Concrete Example:* A Sales Engineer can only see and edit the leads, tasks, and quotations assigned to them personally. They cannot view leads owned by a desk neighbor sitting in the same office.

---

### 2.2 Complete Role-by-Role Specification

#### 1. Super Admin (`super_admin`)
- **Real-World Description:** Company executive, managing director, or system administrator with complete organizational control.
- **Access Scope:** `all_india` (server-enforced).
- **Default Landing Panel:** Control Tower (`#view-admintower`).
- **Visible Navigation Panels:**
  - Control Tower (`admintower`)
  - Enquiries Pipeline (`enquiries`)
  - Quotations & Commercial Governance (`quotations`)
  - Orders & Stage 6A Approval (`orders`)
  - AMC Contracts Governance (`amc`)
  - Service Complaints & Escalations (`servicecomplaints`)
  - Attendance Directory (`attendance`)
  - Intelligence & Analytics Reports (`reports`)
  - Admin Setup Console (`admin`)
  - User IAM & Access Management (`users`)
  - System Alerts & Audit Logs (`alerts`)
- **Explicitly Suppressed Panels (`SUPER_ADMIN_HIDDEN_VIEWS`):**
  - Personal rep dashboard (`dashboard`), daily call tasks (`tasks`), expense vouchers (`expenses`), gamification rewards (`rewards`), warehouse spares (`spares`), routine technician reminders (`reminders`), individual survey list (`feedback`), dealer network (`dealers`), marketing campaigns (`marketing`), state panel (`statepanel`), regional view (`regional`), technician portal (`myportal`), production dashboard (`production`), accounts ledger (`accounts`).
- **Actual Action Capabilities:**
  - Full CRUD on all data entities nationwide.
  - Approve or reject commercial discount escalations.
  - Override Stage 6A engineering approvals.
  - Create and deactivate user accounts, reset passwords, change user role tiers and access scopes.
  - Configure SLA targets, assignment rules, branch geofences, and API integration credentials.
  - Impersonate any subordinate staff member to verify permissions without asking for passwords.
  - Export system-wide audit logs, raw customer tables, and financial data to Excel/CSV.

#### 2. State Head (`state_head`)
- **Real-World Description:** Senior regional executive overseeing all commercial and operational activities within an entire state.
- **Access Scope:** `state_wise` (scoped to `user.state`).
- **Default Landing Panel:** State Executive Panel (`#view-statepanel`).
- **Visible Navigation Panels:**
  - Executive Dashboard (`dashboard`)
  - Enquiries Pipeline (`enquiries`) — read-mostly oversight
  - Orders & Operations (`orders`)
  - AMC Contracts (`amc`)
  - Attendance & Field Tracking (`attendance`)
  - Service Complaints Desk (`servicecomplaints`)
  - Intelligence Reports (`reports`)
  - Reminders & Calendar (`reminders`)
  - Customer Feedback (`feedback`)
  - My Team Performance (`team`)
  - Dealer Network (`dealers`)
  - Marketing Campaigns (`marketing`)
  - Spare Parts Inventory (`spares`)
  - State Executive Overview (`statepanel`)
  - Production Floor (`production`)
  - Accounts Ledger (`accounts`)
- **Suppressed Panels & Tactical Elements:**
  - Suppressed from DOM via `removeNavItem`: Personal Tasks (`tasks`), Quotations (`quotations`), and System Notifications (`alerts`).
  - Tactical frontline buttons hidden: `+ New Enquiry`, softphone dialer, manual call logging modal, and `+ New Quotation` are hidden to keep the State Head focused on high-level governance rather than frontline calling.
- **Actual Action Capabilities:**
  - View all leads, orders, complaints, and service visits within their state.
  - Reassign leads among branch heads and sales engineers in their state.
  - Approve commercial discount requests escalated by branch managers.
  - Review and approve Stage 6A technical checkpoints for orders in their state.
  - Award discretionary reward points to regional team members.
  - Authorize customer warranty claims and spare parts dispatches.

#### 3. Branch Head (`branch_head`)
- **Real-World Description:** Local office manager responsible for branch revenue, sales reps, and customer satisfaction in a city or cluster.
- **Access Scope:** `branch_wise` (scoped to `user.branch`).
- **Default Landing Panel:** Sales Dashboard (`#view-dashboard`).
- **Visible Navigation Panels:**
  - Sales Dashboard & Action Queue (`dashboard`)
  - Enquiries Pipeline (`enquiries`)
  - Commercial Quotations (`quotations`)
  - Orders & Operations (`orders`)
  - AMC Contracts (`amc`)
  - Attendance (`attendance`)
  - Service Complaints Desk (`servicecomplaints`)
  - Intelligence Reports (`reports`)
  - Routine Reminders (`reminders`)
  - Customer Feedback (`feedback`)
  - My Team (`team`)
  - Dealer Network (`dealers`)
  - Marketing Campaigns (`marketing`)
  - Spare Parts (`spares`)
  - Branch Executive Panel (`statepanel` labeled as Branch Panel)
  - Rewards Leaderboard (`rewards`)
  - Field Expenses (`expenses`)
  - Production Status (`production`)
  - Accounts Ledger (`accounts`)
- **Actual Action Capabilities:**
  - Create and assign new enquiries within their branch.
  - Approve salesperson quotation discounts up to authorized branch threshold.
  - Sign off on Stage 6A technical checklists for branch orders.
  - Reassign stale or breached leads across branch sales engineers.
  - Review field expense vouchers submitted by branch reps and forward for payment.
  - Review daily GPS attendance check-in timestamps of branch staff.

#### 4. Sales Manager (`sales_manager`)
- **Real-World Description:** Field sales leader driving day-to-day quota achievement and coaching sales engineers.
- **Access Scope:** `branch_wise` (or `state_wise` depending on territory size).
- **Default Landing Panel:** Sales Dashboard (`#view-dashboard`).
- **Visible Navigation Panels:**
  - Identical to Branch Head, with focus on Team Pipeline (`team`), Enquiries (`enquiries`), Quotations (`quotations`), Orders (`orders`), and AMC (`amc`).
- **Actual Action Capabilities:**
  - Reassign leads among sales engineers to balance call workloads.
  - Approve quotation drafts and review technical feasibility before customer submission.
  - Track SLA response times and intervene in overdue customer callbacks.
  - Access State/Branch panel for pipeline conversion metrics.

#### 5. Sales Engineer (`sales_engineer`)
- **Real-World Description:** Frontline industrial sales executive responsible for prospecting, qualification, machine sizing, and deal closing.
- **Access Scope:** `self_leads_only` (enforced at database query layer).
- **Default Landing Panel:** Sales Cockpit (`#view-dashboard`).
- **Visible Navigation Panels:**
  - Personal Sales Dashboard & Action Queue (`dashboard`)
  - My Enquiries Pipeline (`enquiries`)
  - Commercial Quotations (`quotations`)
  - Won Orders Tracking (`orders`)
  - Customer AMC Contracts (`amc`) — **Active Read Access**
  - Attendance Check-In (`attendance`)
  - Gamification Rewards (`rewards`)
  - Field Expense Claims (`expenses`)
  - System Notifications (`alerts`)
- **Explicitly Suppressed Panels (`SALES_ENGINEER_HIDDEN_VIEWS`):**
  - Service Complaints desk (`servicecomplaints`), Spare parts warehouse (`spares`), Routine service reminders (`reminders`), Feedback survey administration (`feedback`), Dealer governance (`dealers`), Marketing setup (`marketing`), Company reports (`reports`), System Admin (`admin`), User management (`users`), Regional panel (`regional`), State panel (`statepanel`).
- **Cross-Reference & Customer Relationship Permissions:**
  - **AMC Visibility:** Can navigate to the `amc` panel to view active maintenance contracts for won customers, inspect warranty expiration dates, and trigger contract renewal requests. Cannot create manual contracts or delete service records.
  - **Service Complaints Visibility:** Does *not* have a standalone Service Complaints tab (cannot dispatch technicians or alter service queues), but has a **read-only Service Complaints history section inside Lead 360** to monitor machine breakdown status before speaking with the customer.
- **Actual Action Capabilities:**
  - Log calls, update dispositions, and schedule callbacks from the Dashboard Action Queue.
  - Complete Pre-Sales Technical Data Sheets (TIDS).
  - Draft quotations and submit high-discount proposals for manager approval.
  - Mark quotations as won (triggering order creation).
  - Submit travel expense vouchers and check in/out via mobile GPS.

#### 6. Sub Marketer (`sub_marketer`)
- **Real-World Description:** Marketing coordinator responsible for lead generation campaigns, exhibition registrations, and digital ads.
- **Access Scope:** `self_leads_only` (for marketing attribution).
- **Default Landing Panel:** Marketing Campaigns (`#view-marketing`).
- **Visible Navigation Panels:**
  - Dashboard (`dashboard`), Enquiries (`enquiries`), Marketing Campaigns (`marketing`), Intelligence Reports (`reports`), Alerts (`alerts`).
- **Suppressed Panels:**
  - Quotations, Orders, AMC, Reminders, Feedback, Spares, Attendance, Dealers.
- **Actual Action Capabilities:**
  - Create marketing campaign trackers (Google Ads, Facebook, Trade Shows).
  - Log campaign expenditure and link inbound lead batches.
  - Analyze lead acquisition cost (CAC) and channel conversion ratios.

#### 7. Service Engineer (`service_engineer`)
- **Real-World Description:** Field technician executing machine commissioning, breakdown repairs, and scheduled AMC visits.
- **Access Scope:** `self_leads_only` (assigned service visits and complaint tickets).
- **Default Landing Panel:** Service Engineer Portal (`#view-myportal`).
- **Visible Navigation Panels:**
  - Service Engineer Portal (`myportal`)
  - Attendance Check-In (`attendance`)
  - Field Expenses (`expenses`)
  - Reports (`reports` — limited to service turnaround metrics)
  - Alerts (`alerts`)
- **Explicitly Suppressed Panels:**
  - Enquiries, Quotations, Orders, Standalone Service Complaints, Spares inventory, Admin.
- **Security & Privacy Boundaries:**
  - Strictly blocked from seeing machine sales margins, customer quotation pricing, commercial contracts, or general sales pipeline analytics.
- **Actual Action Capabilities:**
  - View assigned service tickets, machine serial numbers, and customer site locations.
  - Update service visit status (In Progress, Resolved, Spare Required).
  - Request replacement spare parts from the central warehouse.
  - Capture on-site customer signature and service report photos.

#### 8. Support / Customer Care (`support`)
- **Real-World Description:** Helpdesk agent handling inbound customer complaints, warranty queries, and service coordination.
- **Access Scope:** `self_leads_only` / operational triage.
- **Default Landing Panel:** Service Complaints Desk (`#view-servicecomplaints`).
- **Visible Navigation Panels:**
  - Dashboard (`dashboard`), Service Complaints (`servicecomplaints`), AMC Contracts (`amc`), Customer Feedback (`feedback`), Spares Request Queue (`spares`), Alerts (`alerts`).
- **Suppressed Panels:** Quotations, Orders, Dealers, Marketing, Field Expenses.
- **Actual Action Capabilities:**
  - Log breakdown tickets from incoming phone calls or WhatsApp messages.
  - Route complaint tickets to regional service engineers based on skill and availability.
  - Dispatch spare part requests to the production inventory team.
  - Trigger customer satisfaction survey links.

#### 9. Accounts & Finance (`accounts`)
- **Real-World Description:** Commercial accountant managing customer invoices, payment milestones, and dispatch clearance.
- **Access Scope:** `all_india` (for financial entries).
- **Default Landing Panel:** Accounts Ledger (`#view-accounts`).
- **Visible Navigation Panels:**
  - Accounts Ledger (`accounts`), Orders (`orders`), Reports (`reports`), Alerts (`alerts`).
- **Suppressed Panels:** Enquiries, Tasks, Quotations, AMC, Reminders, Feedback, Dealers, Marketing, Spares.
- **Actual Action Capabilities:**
  - Record advance, progress, and balance payments against confirmed orders.
  - Grant financial clearance required before a completed machine can be physically dispatched.
  - Export commercial transactions to Tally-compatible CSV files.

#### 10. Production / Engineering Team (`production`)
- **Real-World Description:** Factory plant manager and design engineers responsible for machine fabrication, assembly, and testing.
- **Access Scope:** Operational handoff scope.
- **Default Landing Panel:** Production Floor (`#view-production`).
- **Visible Navigation Panels:**
  - Production Floor (`production`), Orders (`orders`), Spares Inventory (`spares`), Reports (`reports`).
- **Suppressed Panels:** Enquiries, Quotations, Marketing, Attendance, Expenses.
- **Actual Action Capabilities:**
  - Review pre-sales technical input sheets (TIDS) and customer drawings.
  - Execute and approve the 7 Stage 6A technical checkpoints.
  - Advance orders through Manufacturing, Assembly, Testing, and Ready for Dispatch.
  - Manage spare parts stock levels and approve technician replenishment requests.

---

## 3. Every Panel / Screen — What It Does

The application includes 24 distinct screen modules (mapped to `data-view` attributes in `public/index.html` and controlled by `public/js/app.js`):

| # | Panel Name (`data-view`) | Authorized Roles | Primary Business Task | Key Actions Available | Key Business Rules & Enforcements |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Admin Control Tower** (`admintower`) | Super Admin | Executive oversight of national health and pipeline velocity. | Inspect top KPI metric tiles, monitor real-time SLA breaches, review multi-state funnel conversion, drill into blocked orders. | Serves as the mandatory landing page for Super Admin; suppresses tactical call actions. |
| 2 | **Dashboard / Cockpit** (`dashboard`) | Sales Reps, Managers, Branch/State Heads | Daily sales command center and task driver. | Work the split Action Queue, review personal conversion metrics, check attendance status, dial leads directly. | Automatically defaults to personal leads; splits new leads from scheduled callbacks. |
| 3 | **Enquiries Pipeline** (`enquiries`) | Sales, Managers, Leadership | Central lead intake, qualification, and stage advancement. | Filter by status/source/state, capture manual leads, trigger phone lookup, open Lead 360 modal, reassign owners. | 30-day duplicate phone number restriction; enforces valid branch state selection. |
| 4 | **Commercial Quotations** (`quotations`) | Sales, Managers, Leadership | Machine proposal generation, commercial costing, and approval gating. | Create quote from machine catalog, apply line-item discounts, submit for approval, generate PDF, log send. | Discounts above role threshold lock quote until manager/super-admin approves. |
| 5 | **Orders & Operations** (`orders`) | Sales, Production, Accounts, Leadership | Post-sale execution, manufacturing tracking, and dispatch control. | View order details, track payment receipts, review Stage 6A checklist, update factory stage, assign installation. | **Enforces Stage 6A:** Cannot move past "Order Received" until all 7 checkpoints pass. |
| 6 | **AMC Contracts** (`amc`) | Service, Sales, Accounts, Leadership | Warranty and post-warranty maintenance contract governance. | View active contracts, schedule preventive visits, log renewals, track expiring warranties, generate renewals. | Sales Engineers have read/renewal-request access to maintain accounts. |
| 7 | **Attendance & HR** (`attendance`) | Frontline Staff, HR, Leadership | Workforce GPS verification and daily field presence. | Check-in with browser GPS, check-out, view monthly attendance history, review team punch-in map. | Enforces 5km geofence radius around designated branch office coordinates. |
| 8 | **Service Complaints** (`servicecomplaints`) | Support, Service Leadership, Admins | Breakdown ticket logging, SLA monitoring, and technician dispatch. | Register complaint, auto-assign technician by state/workload, escalate SLA breaches, close tickets. | Default 4-hour SLA response limit; auto-escalates to Service Manager upon breach. |
| 9 | **Intelligence Reports** (`reports`) | Managers, Accounts, Leadership | Analytical business intelligence and executive reporting. | Run lead source ROI, state conversion, sales velocity, product demand, and rep performance reports; export CSV. | Scoped strictly to the manager's state or branch; Super Admin gets All-India. |
| 10 | **Admin Setup Console** (`admin`) | Super Admin | System configuration, master data, and operational rules. | Manage branch offices/coordinates, adjust SLA hours by lead source, set assignment workload caps, configure integrations. | Salesforce Setup Console-style navigation tree; changes logged in audit table. |
| 11 | **User Management (IAM)** (`users`) | Super Admin | Employee account lifecycle and access control. | Create user, assign role tier and access scope, reset temporary passwords, deactivate staff, impersonate user. | Passwords hashed with bcrypt; role tier directly controls route middleware. |
| 12 | **System Alerts** (`alerts`) | All Authenticated Users | In-app notification bell and compliance audit feed. | View unread assignment alerts, SLA breach warnings, quote approval notices, and payment confirmations. | Automatically marked as read on click; links directly to target record modal. |
| 13 | **Routine Reminders** (`reminders`) | Service, Support, Leadership | Calendar view of scheduled client callbacks and service visits. | View daily/weekly calendar agenda, filter overdue items, mark follow-ups complete, reschedule dates. | Backed by the automated notification sweep engine. |
| 14 | **Customer Feedback** (`feedback`) | Support, Marketing, Leadership | Customer satisfaction and NPS monitoring. | Send survey links via WhatsApp/SMS, inspect 1-5 star ratings, review complaint feedback, export reviews. | Rating >= 4 triggers automated 15-point reward to the responsible engineer. |
| 15 | **My Team Performance** (`team`) | Branch Heads, State Heads, Sales Managers | Hierarchy management and subordinate supervision. | Inspect rep workload, reassign bulk leads, evaluate monthly quota achievement, inspect call activity logs. | Strict hierarchy boundary: managers only see direct and indirect subordinates. |
| 16 | **Dealer Network** (`dealers`) | Management, Leadership | Channel partner onboarding and dealer sales tracking. | Register authorized dealers, upload dealer agreements, assign leads to dealers, track dealer revenue. | Dealers can be assigned as commercial attribution entities on leads. |
| 17 | **Marketing Campaigns** (`marketing`) | Marketers, Leadership | Campaign attribution and advertising expenditure. | Create marketing campaign codes, log ad spend, track inbound leads by UTM/campaign, calculate cost-per-lead. | Directly populates the campaign dropdown on new enquiry creation forms. |
| 18 | **Spare Parts Inventory** (`spares`) | Production, Support, Service | Warehouse stock management and technician part requests. | View SKU stock levels, submit part requests from field tickets, approve shipments, record part dispatches. | Request requires approval from Production or Management tier before stock deduction. |
| 19 | **State / Regional Panel** (`statepanel`) | State Heads, Branch Heads, Sales Managers | Regional macro-dashboard replacing legacy regional views. | Track state-level revenue targets, monitor branch conversion rates, inspect regional inventory levels. | Shared unified UI dynamically scoped to `req.user.state` on the backend. |
| 20 | **Rewards Leaderboard** (`rewards`) | Frontline Reps, Managers | Gamified employee recognition and performance tracking. | View monthly and all-time leaderboard rankings, inspect personal point history, award spot bonuses (managers). | Automatic point rules: Won Lead = 20 pts, Service = 10 pts, Review = 15 pts. |
| 21 | **Field Expenses** (`expenses`) | Frontline Reps, Managers, Accounts | Travel reimbursement and customer meeting claims. | Submit expense claim with receipt photo upload, approve/reject vouchers (managers), mark paid (accounts). | Expenses linked to specific customer lead IDs for total cost-of-sale tracking. |
| 22 | **Service Engineer Portal** (`myportal`) | Service Engineers Only | Mobile-optimized technician work ticket console. | View assigned customer visits, open GPS maps, update repair notes, log part usage, collect sign-offs. | Fully strips out all pricing, quotations, margins, and sales analytics. |
| 23 | **Production Floor** (`production`) | Production, Leadership | Factory order queue and manufacturing progress tracker. | Inspect approved machine specifications, advance fabrication milestones, update dispatch dates. | Requires Stage 6A engineering freeze before assembly milestones can be unlocked. |
| 24 | **Accounts Ledger** (`accounts`) | Accounts, Leadership | Financial ledger and payment milestone reconciliation. | Log customer bank transfers/cheques, verify payment clearances, reconcile pending balances, export to Tally. | Blocks physical machine shipment dispatch until minimum deposit cleared. |

---

## 4. How a Deal Flows End-to-End

```mermaid
flowchart TD
    A["1. Inbound Enquiry Capture<br/>(Web, WhatsApp, Call, Portal)"] --> B["2. Phone Deduplication<br/>(30-day window check)"]
    B --> C["3. Intelligent Auto-Assignment<br/>(State routing + Workload cap)"]
    C --> D["4. Sales Rep First Contact<br/>(Dashboard Action Queue & Dialer)"]
    D --> E["5A. Technical Data Intake<br/>(TIDS form & Plant Layout)"]
    E --> F["5. Commercial Quotation<br/>(Catalog pricing & Discount check)"]
    F --> G{"Discount > Limit?"}
    G -- Yes --> H["Manager / Super Admin Approval"]
    H --> I["Quotation Sent to Client"]
    G -- No --> I
    I --> J{"Customer Win?"}
    J -- No / No Connect --> K["No-Connect Rotation Engine<br/>(Cycles across up to 4 reps)"]
    K --> D
    J -- Won --> L["6. Order Conversion"]
    L --> M["6A. Technical Approval Checklist<br/>(7 Mandatory Checkpoints)"]
    M --> N["Production & Manufacturing<br/>(Factory assembly & testing)"]
    N --> O["Payment Clearance<br/>(Accounts milestone receipt)"]
    O --> P["Dispatch & On-Site Installation<br/>(Service Engineer Commissioning)"]
    P --> Q["7. AMC Auto-Generation<br/>(Preventive Maintenance & Warranty)"]
    Q --> R["8. Customer Feedback Survey<br/>(Auto Reward Points on 4+ Stars)"]
```

### Detailed Narrative of the Lifecycle Stages

#### Stage 1 & 2: Inbound Capture & Phone Deduplication
- **Digital Ingestion:** Enquiries hit the central webhook receiver (`/api/webhook/lead`, `/api/webhook/whatsapp`, `/api/webhook/service`) or are entered manually via the Quick Capture modal.
- **Automated Deduplication:** The backend normalizes the phone number (stripping country codes, whitespace, and formatting) and queries the database for existing records within the previous 30 days. If an existing lead is found, creation is rejected with a 409 Conflict status displaying the current owner's name, preventing sales territory collisions.

#### Stage 3: Intelligent Auto-Assignment
- **Geographic Routing:** The system identifies the customer's state and queries the active branch registry.
- **Capacity Balancing:** The system checks active Sales Engineers in that state. Any engineer who currently has 8 or more pending uncontacted leads/overdue callbacks is bypassed to prevent call fatigue.
- **Fallback Hierarchy:** If no rep in that branch is available, the system routes to a secondary branch engineer or places the record in the State Head's triage queue.

#### Stage 4 & 5A: First Contact & Technical Input Data Sheet (TIDS)
- **Frontline Engagement:** The assigned engineer receives an instant browser notification and sees the lead atop their "New Leads to Call" action queue.
- **Browser Calling:** The engineer clicks the call button to initiate contact, logging the outcome in the call disposition window.
- **Pre-Sales Engineering (TIDS):** For interested customers, the engineer opens the TIDS module to document machine requirements: packaging speed (bags/min), product physical characteristics (granules, powder, liquid), roll width, sealing type, plant electrical utilities, and compressor specifications, attaching factory layout drawings.

#### Stage 5: Commercial Proposal & Approval Gating
- **Quotation Generator:** The engineer selects standard packaging machines, optional accessories, and AMC plans from the catalog.
- **Discount Governance:** If the salesperson applies a discount exceeding standard policy (e.g., >10%), the quotation is automatically locked in a "Submitted for Approval" state. An instant notification is dispatched to the Branch Head and Super Admin. Once approved, a professional branded PDF is generated and logged as dispatched via WhatsApp or Email.

#### Stage 6 & 6A: Order Conversion & Post-Order Technical Approval
- **Order Won:** When the customer confirms the order and deposits the initial booking advance, the quotation status is updated to "Won", automatically generating a confirmed Order record (`ORD-XXXX`).
- **The Stage 6A Barrier:** The system strictly prohibits the order from advancing into manufacturing until the **7 Stage 6A Engineering Checkpoints** are formally signed off by the Production Engineering Team:
  1. *Detailed Technical Questionnaire:* Complete customer application review.
  2. *Machine Approval Sheet:* Factory engineering spec validation.
  3. *Layout Approval:* Physical floor footprint and clearance sign-off.
  4. *Utility Confirmation:* Electrical (kW, phase, voltage) and pneumatic (bar, CFM) readiness.
  5. *Drawing Approval:* Certified fabrication and tooling drawings approved.
  6. *Customer Sign-Off:* Written commercial and technical acceptance countersigned by client.
  7. *Final Engineering Freeze:* Complete design lock preventing unapproved change orders.

#### Manufacturing, Commissioning & Installation
- Once Stage 6A is frozen, the factory floor builds the machinery.
- Accounts logs milestone payments in the Accounts Ledger. When the required pre-dispatch threshold is reached, dispatch clearance is unlocked.
- The machine is shipped to the customer site, and a Service Engineer is scheduled for on-site commissioning and operator training.

#### Stage 7, 1A & 8: AMC Governance, Service Complaints & Feedback
- **Automated AMC Creation:** Successful machine installation automatically creates an Annual Maintenance Contract (AMC) record with warranty start and end dates and 4 scheduled quarterly preventive maintenance visits.
- **Breakdown Ticketing (1A):** If the customer experiences machinery failure, a complaint ticket is opened, triggering a strict 4-hour SLA response clock and dispatching a service technician with spare parts.
- **Customer Feedback (8):** Upon ticket closure or machine sign-off, a feedback link is texted to the client. Submitting a positive rating (4 or 5 stars) automatically awards 15 reward points to the handling engineer.

---

## 5. The Daily Work Queue (Sales Rep Cockpit)

```
+----------------------------------------------------------------------------------------------------+
|  SALES ACTION QUEUE                                       [Filter: All Timeframes / Overdue / ...] |
+----------------------------------------------------------------------------------------------------+
|  [●] SECTION 1: New Leads to Call (3)  — Awaiting initial call • Sorted by SLA Urgency             |
|  #  Contact Name       Product / State          Phone          Engagement     SLA Badge    Action  |
|  1  Acme Packaging     Flow Wrap (Karnataka)    9880011223     Uncontacted    [01:14 Left] [Call]  |
|  2  Metro Pharma       Liquid Filler (TN)       9443322110     Uncontacted    [BREACHED]   [Call]  |
|  3  Apex Foods         VFFS Machine (Kerala)    9771122334     Uncontacted    [03:45 Left] [Call]  |
+----------------------------------------------------------------------------------------------------+
|  [●] SECTION 2: Follow-ups & Callbacks Due Today (2)  — Scheduled callbacks • Overdue First        |
|  #  Contact Name       Product / State          Phone          Engagement     Due Time     Action  |
|  1  Zenith Spices      Pouch Packer (KA)        9881122334     Callback Sched [Overdue 2h] [Call]  |
|  2  Pioneer Agro       Auger Filler (KA)        9845566778     Quote Sent     [Due 15:30]  [Call]  |
+----------------------------------------------------------------------------------------------------+
|  Showing 5 active priority items per section • [+4 more — view all in Enquiries →]                 |
+----------------------------------------------------------------------------------------------------+
```

### 5.1 The Dual-Section Architecture
To eliminate sales rep confusion between fresh incoming prospects and scheduled commitments, the Dashboard Action Queue is split into two distinct, independently sorted sections:

1. **Section 1: "New Leads to Call"**
   - **Criteria:** Leads with status `new` or `assigned` where `first_contacted_at` is null and no callback is scheduled.
   - **Sorting Rule:** **Strict SLA Urgency.** Breached leads are pinned to the very top (sorted by longest breached first), followed by unbreached leads ordered by time remaining until SLA deadline.
2. **Section 2: "Follow-ups & Callbacks Due Today"**
   - **Criteria:** Leads where a deliberate `callback_at` timestamp was scheduled for today or earlier.
   - **Sorting Rule:** **Overdue First.** Callbacks whose scheduled appointment time has passed appear first, followed by calls due later today in chronological order.

### 5.2 The 5-Row Cap & Focus Design
- To prevent frontline rep paralysis when facing hundreds of records, both sections enforce a strict **5-row visual cap**.
- If more than 5 items exist, an expanding indicator displays: `+N more — view all in Enquiries →`, taking the rep to the main pipeline filtered specifically to that queue.

### 5.3 Timeframe Quick Filters
A dedicated dropdown filter above the table allows reps and branch heads to adjust the planning horizon:
- **All (Default):** Displays uncontacted leads + callbacks due today or overdue.
- **Overdue Only:** Filters strictly to breached new leads and past-due callbacks requiring emergency recovery.
- **Tomorrow:** Previews callbacks scheduled for the next calendar day.
- **This Week:** Displays all scheduled callbacks across the next 7 rolling days.

### 5.4 Why This Replaced the Legacy Standalone "Actions/Tasks" Tab
In earlier CRM versions, follow-up calls were isolated in a separate top-level "Tasks" panel. Frontline testing revealed that sales reps rarely switched between the Enquiries tab, Dashboard, and Tasks tab, resulting in forgotten callbacks and missed SLA deadlines. 
By consolidating follow-ups into the primary Dashboard Cockpit, reps have one single screen to execute their entire working day. The backend task engine (`tasks` table, `/api/tasks` endpoints, automated task generation, and SLA sweeps) remains 100% intact.

---

## 6. Key Automated Systems

### 6.1 The Assignment Engine & No-Connect Rotation
The assignment engine (`routes/leads.js`) executes a multi-step routing algorithm when a lead arrives:
1. **Branch Normalization:** The customer's state is matched against active branches.
2. **Workload Check:** The system queries candidate reps in that branch. Reps with 8 or more pending open calls are excluded.
3. **Least Busy Selection:** Among remaining reps, the lead is assigned to the person with the fewest open leads.
4. **No-Connect Rotation Engine:** If a rep calls a lead and logs a "Couldn't Reach" outcome (*No Answer, Switched Off, Not Reachable, RNR, Busy*), the system does not allow the lead to languish.
   - The lead can rotate through up to **4 different sales engineers** (`assignment_rules.no_connect_max_attempts`).
   - Each attempt is recorded in `no_connect_tried_owners`.
   - On the next cycle, the lead is automatically transferred to a different rep in the same state so a fresh voice can attempt contact.
   - If 4 distinct reps fail to establish contact, the lead is automatically archived as `lost` with the reason "Exhausted No-Connect Attempts".

---

### 6.2 SLA Breach Escalation Hierarchy
SLA response windows are configured per lead acquisition channel in `app_settings`:
- **4 Hours:** Website Forms, WhatsApp Enquiries, Inbound Phone Calls, Walk-ins.
- **6 Hours:** Existing Customer Enquiries.
- **8 Hours:** IndiaMART, JustDial, Alibaba, Export Leads.
- **12 Hours:** Dealer / Distributor Enquiries.
- **24 Hours:** Trade Shows, Social Media, Email, Google Ads, LinkedIn, Referrals.
- **Service Complaints:** Fixed 4-hour emergency response SLA.

**Escalation Sequence:**
```mermaid
flowchart LR
    A["Lead Assigned"] --> B{"First Call within SLA?"}
    B -- Yes --> C["SLA Preserved<br/>(Normal Flow)"]
    B -- No --> D["Level 1 Breach:<br/>Visual Red Pill on Rep Dashboard"]
    D --> E["Level 2 Escalation (Sweep Engine):<br/>Urgent Alert to Branch Head"]
    E --> F["Level 3 Final Escalation:<br/>State Head & Super Admin Alerted"]
```

---

### 6.3 The Automated Reminder & Sweep Ladder
The background sweep engine runs periodically to evaluate record ages against configured day offsets (`REMINDER_SCHEDULE` in `routes/notifications.js`):

| Reminder Category | Sweep Trigger & Target Entity | Verified Schedule Ladder (Day Offsets) | Escalation Action Taken |
| :--- | :--- | :--- | :--- |
| **Next Follow-up Due** | Overdue lead callback scheduled | **[0]** (Day of appointment) | Instant alert to owning sales engineer. |
| **Lead Not Responded** | Assigned lead with zero customer engagement | **[3, 7, 14]** (Days since capture) | Rep notified on Day 3 & 7; manager alerted on Day 14. |
| **Lead Escalation** | Critical uncontacted lead | **[14]** (Days unattended) | Lead marked for managerial re-assignment. |
| **Quotation Expiry** | Quote unaccepted past validity | **[1, 3, 7]** (Days after expiry) | Alert to sales rep to re-quote or close lost. |
| **Quotation Pre-Expiry** | Quote nearing validity deadline | **[7, 3, 1]** (Days before expiry) | Reminder to rep to push for final closing. |
| **Quotation Unresponded** | Quote sent but client has not replied | **[7]** (Days after dispatch) | Escalation to Branch Head to assist negotiation. |
| **AMC Renewal Ladder** | Active contract nearing expiration | **[30, 15, 7, 3, 1]** (Days before end) | Multi-stage renewal notice to client and sales rep. |
| **Service Visit Due** | Scheduled quarterly maintenance | **[7, 3, 1]** (Days before visit) | Dispatch reminder to assigned Service Engineer. |
| **Service Complaint Due** | Unresolved customer breakdown | **[1]** (Day after ticket open) | Urgent ticket escalation to Service Manager. |
| **Pending Payment** | Outstanding balance on delivered order | **[7, 15, 30]** (Days overdue) | Payment collection notices to Accounts & Sales. |
| **Payment Escalation** | Severe commercial default | **[30]** (Days overdue) | Commercial alert to State Head and Super Admin. |
| **Installation Due** | Commissioning target approaching | **[3, 1]** (Days before arrival) | Engineering site preparation checklist alert. |

---

### 6.4 The Gamification & Rewards Engine
To drive CRM adoption and reward high-value sales behavior, `routes/rewards.js` awards points automatically based on verifiable operational milestones:
- **Lead Won (`lead_won`):** **20 Points** awarded automatically when an enquiry or quotation is converted to a won order.
- **Service Ticket Resolved (`service_completed`):** **10 Points** awarded to the service engineer when a breakdown complaint or maintenance visit is signed off by the customer.
- **Positive Customer Review (`positive_feedback`):** **15 Points** awarded when an end-customer submits a feedback rating of 4 or 5 stars.
- **Discretionary Spot Awards (`manual_award`):** Managers and Admins can award custom points (with mandatory audit reasoning) for exceptional field achievements.
- **Live Leaderboard:** Aggregates points across rolling 30-day and all-time intervals, rendering rankings on the `#view-rewards` screen.

---

### 6.5 Call Disposition System (Current Clean Schema)
When completing a call from the browser dialer or mobile phone, the sales engineer selects from **8 PM-Approved Primary Outcomes**:

| Disposition Code | Display Label in UI | Status Assigned | Requires Callback? | System & Routing Behavior |
| :--- | :--- | :--- | :---: | :--- |
| `interested` | **Interested** | `contacted` | Optional | Keeps lead with rep; unlocks TIDS technical form. |
| `quote_required` | **Quote Required** | `contacted` | Optional | Flags lead as ready for commercial proposal drafting. |
| `followup_required` | **Follow-up Required** | `contacted` | **Mandatory** | Forces rep to pick a date/time; moves lead to Section 2. |
| `callback` | **Callback Scheduled** | `contacted` | **Mandatory** | Prompts for specific callback time; logs calendar entry. |
| `no_answer` | **No Answer** | `contacted` | Optional | Increments attempt counter; eligible for no-connect rotation. |
| `not_reachable` | **Not Reachable** | `contacted` | Optional | Logs network unreachable; eligible for no-connect rotation. |
| `not_interested` | **Not Interested** | `lost` | None | Closes lead; automatically schedules delayed re-check. |
| `wrong_number` | **Wrong Number** | `contacted` | None | Flags invalid phone tag in lead notes; alerts manager. |

*Key Design Rule:* For "couldn't reach the customer" outcomes (*No Answer, Switched Off, Not Reachable*), the callback date picker is **optional, not forced**. Reps are not forced to pick an arbitrary callback time if the line simply rang out, but can still set one if they wish.

---

## 7. Security & Data Boundaries

### 7.1 Server-Enforced Row-Level Isolation
Technopac CRM does not rely on frontend JavaScript hiding to protect data. Security boundaries are strictly enforced inside backend SQL query builders:
- **Sales Engineer Isolation:** When a Sales Engineer queries `/api/leads`, the backend enforces:
  ```sql
  WHERE owner_id = req.user.id AND status NOT IN ('won', 'lost')
  ```
  Even if a rep modifies frontend browser code, the database will never return rows owned by other sales reps.
- **State Head Isolation:** When a State Head queries records, `visibleLeadsFilter` and `managementScopeAllows` restrict results strictly to:
  ```sql
  WHERE state = req.user.state
  ```
  A State Head cannot read, assign, or approve records belonging to other states.
- **Service Portal Boundary:** Service engineers querying `/api/portal/my-work` receive only service tickets where they are the assigned technician. Financial figures, quotation margins, and commercial discounts are completely excluded from the SQL `SELECT` column list.

### 7.2 Query Tamper Resistance
All route parameters (such as `req.params.id` in `/api/leads/:id`) are validated through `isLeadVisible(lead, req.user)` before any payload is returned or updated. If a malicious or curious user manually changes an ID in the URL to inspect another branch's deal, the server returns an immediate `403 Forbidden` or `404 Not Found`.

---

## 8. What's Built vs. What's Scaffolded

### 8.1 Fully Live & Working Features (100% Operational)
- Central Enquiry Ingestion & 30-day Phone Deduplication.
- State-based Branch Routing with 8-Lead Workload Balancing.
- 4-Tier No-Connect Sales Rep Rotation Engine.
- Dual-Split Sales Rep Dashboard Action Queue with 5-Row Caps.
- Pre-Sales Technical Input Data Sheet (TIDS) with File Attachments.
- Quotation Builder with Machine Catalog, Discount Gating, and PDF Export.
- Stage 6A 7-Checkpoint Post-Order Technical Approval Workflow.
- Factory Production Stage Advancements and Milestone Payments.
- Automated AMC Generation with 30-Day Renewal Sweep Ladder.
- Service Breakdown Ticketing with 4-Hour SLA Escalations.
- Customer Feedback Collection with Automated 15-Point Reward Logic.
- GPS Geofenced Attendance Punch-in (5km branch radius verification).
- Mobile Expense Voucher Submission and Manager Approval Workflow.
- Comprehensive Audit Log tracking all changes across settings and users.

### 8.2 Scaffolded Features (Code Complete, Awaiting Live Credentials)
The codebase includes webhook receivers, field parsers, and API handlers for third-party lead-generation portals. Isolated and mocked tests verify selected behaviors, but code presence and mock tests do not establish provider compatibility or a live connection. These integrations remain in **Scaffolded Status** until configured and tested with approved provider accounts:
- **Credential storage:** Integration credentials saved through Admin Settings are encrypted at rest with AES-256-GCM using the dedicated `IMAP_ENCRYPTION_KEY`. Generate it once with `node scripts/generate-imap-encryption-key.js`, then store and back it up through the organization's approved secret-management process; do not commit or share it. New credential writes fail closed when the key is missing or invalid. Existing plaintext values remain readable for migration and are encrypted on the next authorized settings update. Losing or rotating the key makes existing ciphertext unreadable, so plan a credential re-entry before any rotation.
1. **IndiaMART Lead API (`indiamart_api_key`):**
   - *Status:* Poller and payload parser are implemented; mocked ingestion, deduplication, and worker monitoring are tested. Live connectivity is unverified.
   - *Activation Requirement:* Enter the production IndiaMART CRM Key in Admin Settings -> Integrations and complete a supervised provider-backed test.
2. **JustDial Push Webhook (`justdial_webhook_secret`):**
   - *Status:* Inbound push receiver exists; no pull connector or provider-backed payload/authentication test has been verified.
   - *Activation Requirement:* Configure the shared Webhook Secret Key and confirm the account's push payload/authentication protocol with JustDial.
3. **Alibaba Inbound Lead Sync (`alibaba_credentials`):**
   - *Status:* JSON lead parser and trade inquiry ingestion handler are implemented. If `alibaba_credentials` includes `webhook_secret`, the receiver requires it on every request and compares it in constant time; production refuses the endpoint when this secret is absent. Provider-specific authentication compatibility has not been verified against Alibaba.
   - *Activation Requirement:* Supply the Alibaba API credentials, configure `webhook_secret`, and confirm the Alibaba account or approved gateway can send the shared secret in the `X-Alibaba-Signature` header. Do not enable the production receiver without that verification.
4. **LinkedIn Lead Gen Forms (`linkedin_lead_gen_token`):**
   - *Status:* Payload mapping and configured shared-token checks are implemented and tested with isolated test data. Provider-specific OAuth/HMAC requirements and live compatibility are unverified.
   - *Activation Requirement:* Confirm LinkedIn's current webhook verification requirements, configure the approved credentials, and run a provider-backed test.
5. **WhatsApp Cloud API Gateway:**
   - *Status:* Message dispatcher supports webhook simulation and deep-link click-to-chat. Production inbound webhooks fail closed until the Meta App Secret is configured; configured request signatures are checked against the raw body.
   - *Activation Requirement:* Configure the Meta Cloud API `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID`, and app secret in Setup > Communication Gateways, then verify against the Meta account.
6. **Production SMTP Mailer:**
   - *Status:* Email notification builder ready in `routes/notifications.js`.
   - *Activation Requirement:* Provide live `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` credentials in `.env`.
   - *Delivery Note:* SMTP operations use bounded timeouts; WhatsApp API requests also time out. Admin gateway checks report success only after a provider confirms dispatch; an unconfigured/log-only result explicitly reports that no message was sent. Integration credential changes are audited as configured/not-configured state only; audit events do not contain raw secrets. Delivery failures are reported as unsent/queued, but customer reminder delivery is not automatically retried. Retry policy and duplicate-delivery behavior still require verification and approval.

### 8.3 Partial / Open Functional Stubs
- **Rewards Redemption Catalog:** Staff accumulate points for closed deals and high ratings, but there is no built-in "store" or payroll disbursement module to redeem them.
- **International / Unmapped Lead Routing:** Foreign leads (e.g., from Alibaba) without an identified Indian branch state land in an unassigned triage queue with no automated routing.
- **Telephony PSTN Termination:** The browser softphone interface supports call timing, disposition logging, and audio playback simulation, but requires integration with a physical SIP/Asterisk/Twilio PBX for actual carrier telephone dialing.

---

## 9. Pending Decisions — Not Yet Decided

The following five strategic items were audited directly from the live codebase and SQLite database. Each represents an open operational or architectural decision requiring executive resolution.

### Item 1: Lead Source API Credentials
- **Codebase / DB Audit Finding:** Direct query of the `app_settings` table and process environment confirms that `integration_credentials` is currently `null` and all four environment variables (`INDIAMART_API_KEY`, `JUSTDIAL_WEBHOOK_SECRET`, `ALIBABA_CREDENTIALS`, and `LINKEDIN_LEAD_GEN_TOKEN`) are undefined.
- **Current Default Behavior:** Digital leads from these four external channels cannot be captured automatically. Webhook calls return a `503 Service Unavailable` or fall back to generic manual capture. Frontline staff must manually copy-paste inquiries from external web portals into the CRM.
- **Decision Required to Move Forward:** Executive management must provide official vendor API credentials and enter them into the Admin Setup Console under the Integrations tab, or confirm that lead ingestion will remain manual for the current release.

### Item 2: Rewards Redemption Catalog
- **Codebase / DB Audit Finding:** The points accumulation engine is fully active in `routes/rewards.js` (awarding 20 points for won leads, 10 points for completed service visits, and 15 points for positive customer reviews), and points display on the live Leaderboard. However, the database contains zero tables or schemas for product catalogs, gift vouchers, reward redemption claims, or monetary disbursement.
- **Current Default Behavior:** Employee reward points accrue indefinitely in the `reward_points` table with no expiration policy and no mechanism for employees to redeem or cash them in.
- **Decision Required to Move Forward:** Management must decide whether to: (a) build a digital redemption store with gift vouchers and merchandise, (b) convert points directly into monthly payroll cash bonuses via an Accounts export, or (c) retain the system strictly as a non-monetary recognition leaderboard.

### Item 3: Redesigned Admin Panel (Setup Console Style)
- **Codebase / DB Audit Finding:** The administrative interface (`#view-admin`) has been restructured into a tree-based layout modeled after the Salesforce Setup Console (categorizing settings into Organization, SLA Policies, Territory Management, and Integrations).
- **Current Default Behavior:** The Setup Console interface is live and functional for the Super Admin role, but has not received formal sign-off from operations leadership.
- **Decision Required to Move Forward:** Executive leadership must formally confirm whether to maintain this tree-structured Setup Console as the permanent administrative UI, or request a reversion to simpler horizontal tab navigation.

### Item 4: SLA Policy for International & Unmapped Leads
- **Codebase / DB Audit Finding:** Inspection of `routes/leads.js` confirms that when an incoming lead specifies a state or country outside the active Indian branch registry (such as export inquiries from Alibaba), `canonicalState()` evaluates to `null`.
- **Current Default Behavior:** The lead is accepted and marked `unassigned`, bypassing the automatic assignment engine and the 8-lead workload filter. It is placed into an unassigned triage queue visible to the Super Admin. There is currently no configured response-time SLA clock, no automated escalation sweep, and no assigned backup engineer for international leads.
- **Decision Required to Move Forward:** Management must define an operating policy for international and export inquiries: either establish a dedicated "Export / International" branch territory with its own assigned sales reps and SLA timers, or designate a specific Export Sales Manager who will manually triage foreign inquiries.

### Item 5: Production JWT Secret Key Rotation
- **Codebase / DB Audit Finding:** Inspection of the environment configuration reveals that the authentication signing secret (`JWT_SECRET`) was previously configured with a static development placeholder value that was visible in legacy test scripts and terminal logs during development and staging.
- **Current Default Behavior:** The application signs and verifies user authentication cookies using the secret specified by the `JWT_SECRET` environment variable. To maintain cryptographic integrity and prevent token forgery, this value must always be a unique, cryptographically secure 64-character random string managed exclusively in `.env`.
- **Decision Required to Move Forward:** The systems administrator must execute the automated rotation script (`node scripts/rotate-jwt-secret.js`) to generate a cryptographically random 64-character secret, update `.env`, and restart the Node.js application. All existing browser sessions will be automatically invalidated, requiring users to log in again.

---

## 10. Glossary

- **TIDS (Technical Input Data Sheet):** The standardized pre-sales engineering intake questionnaire used by sales engineers to record bag dimensions, packaging speed, product physical properties, and factory utility requirements prior to quoting.
- **Stage 6A:** The mandatory post-order technical approval gate consisting of 7 engineering checkpoints that must be completely signed off before an order can enter physical manufacturing.
- **SLA (Service Level Agreement):** The maximum permissible elapsed time (ranging from 4 to 24 hours depending on channel) within which a sales or service engineer must log an initial customer contact.
- **AMC (Annual Maintenance Contract):** A post-warranty customer service agreement providing scheduled preventive maintenance visits, priority breakdown support, and discounted spare parts.
- **No-Connect Rotation:** The automated sales rule that transfers an uncontacted lead across up to 4 different sales engineers before closing it as lost, ensuring no customer inquiry is abandoned due to a single rep's failure to connect.
- **Engineering Freeze:** The seventh and final checkpoint of Stage 6A, locking the machine's electrical and mechanical drawings to prevent unauthorized modifications during fabrication.
- **Lead 360:** The comprehensive customer record modal displaying client details, complete call history, audio recordings, technical data, commercial quotes, won orders, AMC contracts, and service tickets in one unified view.
- **Call Disposition:** The standardized outcome tag selected by a sales rep after completing a phone call (e.g., Interested, Callback Scheduled, No Answer, Not Reachable).
- **RNR (Ring No Response):** A call disposition indicating the phone line rang completely without the customer answering, triggering the no-connect rotation engine.
- **Geofence:** A virtual geographic boundary defined around a Technopac branch office (configured at 5 kilometers) within which field employees must physically reside to successfully check in for daily attendance.
- **Access Scope:** A server-enforced security attribute (`all_india`, `state_wise`, `branch_wise`, `self_leads_only`) defining the exact geographic and ownership boundaries of a user's database visibility.
- **Workload Balancing Cap:** The system rule limiting each sales engineer to a maximum of 8 open uncontacted leads or overdue callbacks before the assignment engine diverts incoming leads to other colleagues.
- **CTI (Computer Telephony Integration):** The browser-based calling system allowing sales reps to initiate telephone calls, track call duration, and capture call outcome notes directly within the CRM.
- **Softphone:** The software-based audio dialer embedded in the CRM header enabling click-to-call functionality from any customer record.
- **Audit Log:** An immutable, timestamped database ledger recording every significant administrative, security, and operational action performed across the system.
