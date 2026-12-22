# Technopac CRM — Functional & Technical Documentation

**Version**: 1.0 (Production Architecture)  
**Target Audience**: Systems Administrators, Technical Leads, Integration Engineers, Compliance Auditors, Executive Management.

---

## 1. Master Module Inventory

The Technopac CRM platform comprises 24 user-facing modules and system panels operating across 10 role tiers and 4 access scopes:

| # | Module Name | Primary Purpose | Who Can Access | Main Actions | Related Modules | Implementation Status |
|---|:---|:---|:---|:---|:---|:---:|
| 1 | **Dashboard** | Daily glance at operational KPIs, priority work, calls, reminders & source mix. | All Roles | View stats, drill into priority leads, initiate enquiry. | Enquiries, Tasks, Reports | **IMPLEMENTED** |
| 2 | **Enquiries** | Multi-channel lead ingestion, category routing, call disposition & qualification. | Sales, Support, Marketing, Management | Capture, assign, filter, log call outcomes, schedule callbacks. | Tasks, Quotations, Dealers | **IMPLEMENTED** |
| 3 | **Employee Actions** | Task management for scheduled follow-up calls, meetings, and on-site visits. | Sales, Support, Marketing, Management | Add tasks, filter by date, mark complete, review history. | Enquiries, Quotations | **IMPLEMENTED** |
| 4 | **Quotations** | Commercial proposal drafting, tiered approvals, WhatsApp/Email sending, outcome tracking. | Sales, Management | Draft quote, request approval, approve/reject, dispatch, mark won. | Enquiries, Orders, Accounts | **IMPLEMENTED** |
| 5 | **Orders** | Machinery order lifecycle, 5 sequential stages, technical approvals & handover. | Production, Accounts, Management, Service | Confirm order, approve 7 technical stages, dispatch, commission. | Quotations, Production, Accounts | **IMPLEMENTED** |
| 6 | **AMC System** | Annual Maintenance Contract lifecycle, PM visit generation, and renewal tracking. | Service, Support, Management | Create contract, schedule renewal calls, monitor expirations. | Orders, Reminders, Spares | **IMPLEMENTED** |
| 7 | **Service Reminders** | Preventative maintenance (PM) visit schedule tracking and visit rescheduling. | Service Engineers, Support, Management | View scheduled visits, reschedule dates with reason audit. | AMC System, Service Complaints | **IMPLEMENTED** |
| 8 | **Service Complaints** | Breakdown tickets, emergency triage, SLA response, and repair tracking. | Support, Service Engineers, Management | Log complaint, schedule visit, GPS check-in, diagnosis, resolve. | Spares, Feedback, Portal | **IMPLEMENTED** |
| 9 | **Customer Feedback** | CSAT rating capture (1-5 stars) and automated staff reward point incentives. | Support, Management, Sales | Submit rating/comments, analyze NPS distribution and reviews. | Rewards, Service, Enquiries | **IMPLEMENTED** |
| 10 | **Notifications** | Unified inbox for routing alerts, pre-expiry reminders, and SLA escalations. | All Roles | View alerts, mark read, reply, one-click deep link to entity. | All Modules | **IMPLEMENTED** |
| 11 | **State Panel** | Regional oversight command center for State Heads, Branch Heads, and Sales Managers. | State Head, Branch Head, Sales Manager | Reassign unassigned leads, monitor rep capacity, review regional KPIs. | Enquiries, My Team, Reports | **IMPLEMENTED** |
| 12 | **My Team** | Operational team roster for Branch Heads & Sales Managers tracking rep workloads. | Branch Head, Sales Manager | Review calls, tasks completed, pipeline conversion per rep. | State Panel, Enquiries | **IMPLEMENTED** |
| 13 | **Dealers** | Channel partner onboarding, territory product linking, commission ledger, Dealer 360. | Management | Add dealer, upload KYC/agreements, track attributed revenue. | Enquiries, Orders, Reports | **IMPLEMENTED** |
| 14 | **Digital Marketing** | Campaign work plans, ad spend logging, UTM attribution, and ROAS analytics. | Sub Marketers, Management | Request campaign, approve budget, log invoices, view ROI. | Enquiries, Reports | **IMPLEMENTED** |
| 15 | **Rewards** | Gamified performance recognition and staff incentive points leaderboard. | All Roles | View personal points, leaderboard rankings, spot awards. | Feedback, Orders, Service | **IMPLEMENTED** |
| 16 | **Spare Parts** | Warehouse parts inventory, SKU stock levels, reorder alerts, and field requisitions. | Production (Inventory), Service/Support (Requests) | Add parts, restock, request parts, warehouse dispatch. | Service Complaints, AMC | **IMPLEMENTED** |
| 17 | **Attendance** | HR check-in/out, break logging, and branch geofence boundary verification. | All Staff | Check-in, break start/end, check-out, geofence audit. | Dashboard, Super Admin | **IMPLEMENTED** |
| 18 | **Reports & BI** | Multidimensional management analytics across 7 tabs, plus CSV exports. | Management, Accounts, Marketing, Service | Filter by date/state/product/rep, analyze funnel, export CSV. | All Lifecycle Modules | **IMPLEMENTED** |
| 19 | **User Access** | Provisioning staff, role tier assignment, access scoping, and audit logs. | Super Admin | Add users, edit scopes, force password resets, search audit trail. | Super Admin, Auth | **IMPLEMENTED** |
| 20 | **Super Admin** | Platform configuration: branches, SLA hours, reward values, rules, and backups. | Super Admin | Edit SLA hours, manage branches, set geofence, run hot backup. | User Access, Settings | **IMPLEMENTED** |
| 21 | **Regional Oversight** | Super Admin executive glance across all operating state queues and health alerts. | Super Admin | Monitor queue health, drill down into State Panels. | State Panel, Reports | **IMPLEMENTED** |
| 22 | **My Service Portal** | Dedicated mobile-friendly field workstation for Service Engineers. | Service Engineer | View assigned breakdown tickets, today's visits, spare requests. | Service Complaints, Reminders | **IMPLEMENTED** |
| 23 | **Production Queue** | Engineering workstation for post-order technical reviews and freeze checklist. | Production, Management | Review layout/drawing/specs, freeze order, authorize dispatch. | Orders, Spare Parts | **IMPLEMENTED** |
| 24 | **Accounts / Finance** | Commercial ledger for order payment terms, multi-tranche payments, and balances. | Accounts, Management | Record advance/dispatch/balance payments, reconcile ledgers. | Orders, Reports | **IMPLEMENTED** |

---

## 2. Administrative Architecture & Security

### 2.1 User Management & 10 Role Tiers
The CRM strictly separates organizational duties into 10 structured tiers defined in [`routes/auth.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/auth.js) and [`routes/leads.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/leads.js):

```mermaid
graph TD
    SA[Super Admin - Global] --> SH[State Head - State-wise]
    SH --> BH[Branch Head - Branch-wise]
    BH --> SM[Sales Manager - Branch-wise]
    SM --> SE[Sales Engineer - Self Leads]
    
    SA --> PROD[Production Lead - All India Fulfillment]
    SA --> ACCT[Accounts Lead - All India Finance]
    SA --> SUPP[Support Lead - Customer Service]
    SUPP --> SVE[Service Engineer - Territory Field Tickets]
    SA --> MKT[Sub Marketer - Marketing Campaigns]
```

1. `super_admin`: Global executive access. Unrestricted across all states, branches, system settings, and audit logs.
2. `state_head`: Regional authority. Oversight of all sales, quotations, orders, service, and dealers in an assigned state.
3. `branch_head`: Branch executive. Oversight of branch leads, local team performance, and reassignments.
4. `sales_manager`: Sales supervisor. Monitors direct sales engineers, quotation reviews, and workload balancing.
5. `sales_engineer`: Frontline sales representative. Works assigned leads, logs call dispositions, and drafts quotes.
6. `service_engineer`: Field technical engineer. Handles installation visits, breakdown complaints, and spare parts.
7. `production`: Manufacturing and engineering operations. Validates technical checklists, freezes specs, and dispatches.
8. `accounts`: Financial officer. Manages payment terms, reconciles ledgers, and records bank transfers.
9. `support`: Customer service coordinator. Logs incoming complaint tickets, triages issues, and assigns engineers.
10. `sub_marketer`: Digital marketer. Requests campaigns, monitors ad spend, and analyzes campaign conversion.

### 2.2 Access Scopes (Data Isolation)
Data visibility is governed at the query layer via `visibleLeadsFilter` across 4 distinct access scopes:
- `all_india`: Company-wide visibility across all branches and states. Applied to `super_admin`, `production`, `accounts`, and `support`.
- `state_wise`: Filtered strictly by `leads.state = user.state`. Enforces state boundary isolation for `state_head`.
- `branch_wise`: Filtered strictly by `leads.branch = user.branch`. Applied to `branch_head` and `sales_manager`.
- `self_leads_only`: Filtered strictly by `leads.owner_id = user.id` (or assigned installation/service engineer). Applied to `sales_engineer`, `service_engineer`, and `sub_marketer`.

### 2.3 Operating Branches
The system provides out-of-the-box configuration for 5 key operating branches in Southern India:
- **Karnataka**: Bangalore Branch (`lat: 12.9716, lng: 77.5946`)
- **Telangana**: Hyderabad Branch (`lat: 17.3850, lng: 78.4867`)
- **Andhra Pradesh**: Vijayawada Branch (`lat: 16.5062, lng: 80.6480`)
- **Tamil Nadu**: Chennai Branch (`lat: 13.0827, lng: 80.2707`)
- **Kerala**: Kochi Branch (`lat: 9.9312, lng: 76.2673`)

### 2.4 SLA Response Settings
Default SLA response countdown hours configured in [`routes/settings.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/settings.js):
- `Website / Forms`: 4 Hours
- `Website Chatbot`: 4 Hours
- `WhatsApp`: 4 Hours
- `Phone Call`: 4 Hours
- `Existing Customer`: 6 Hours
- `JustDial`: 8 Hours
- `IndiaMART`: 8 Hours
- `Alibaba`: 8 Hours
- `Export Leads`: 8 Hours
- `Dealer / Distributor`: 12 Hours
- `Referrals`: 24 Hours
- `Trade Shows & Exhibitions`: 24 Hours
- `Social Media & Google Ads`: 24 Hours
- `Service Complaint Response SLA`: 4.0 Hours (urgent breakdown escalation).

### 2.5 Audit Trail & Hot Database Backup
- **Audit Logging**: Every state change, assignment, quotation approval, stage transition, payment recording, and password change is stored in `audit_logs` with actor ID, action name, entity type, entity ID, metadata payload, and timestamp.
- **Hot Database Backup**: Available via `POST /api/export/backup` and the Super Admin UI using `better-sqlite3`'s online non-blocking `db.backup()` API. Stores compressed SQLite database archives in `backups/`.

---

## 3. Business Intelligence & Reports Engine

The reporting subsystem [`routes/reports.js`](file:///c:/Users/91944/tp_crm/tp_crm/routes/reports.js) aggregates cross-functional metrics across 7 specialized analytical dimensions:

### 3.1 Executive Overview
- High-level enterprise scorecard: Total Leads, Overall Win Rate %, Invoiced Revenue, Collections, Balance Dues, Open Service Tickets, and Active AMC Contracts.

### 3.2 Sales & Pipeline Funnel
- Funnel stage conversion drops (`New` $\rightarrow$ `Assigned` $\rightarrow$ `Contacted` $\rightarrow$ `Quoted` $\rightarrow$ `Won`).
- Probability-weighted revenue forecasting based on deal stage.
- State-wise, branch-wise, product-wise, and rep-wise win rate percentages.

### 3.3 Accounts & Revenue
- Revenue realized by state and branch.
- Invoiced order amounts vs collected payments vs outstanding customer balances.
- Real-time recent payments ledger with UTR numbers and payment methods.

### 3.4 Service & Complaints
- Service complaint volume by operating state.
- SLA breach percentages and resolution times.
- Machine failure clustering across packaging machinery categories.
- Service engineer ticket completion efficiency.

### 3.5 AMC Lifecycle
- Total active contract valuation.
- Expiring contracts in next 30 days.
- Preventative maintenance visit completion ratios (Scheduled vs Completed vs Overdue).

### 3.6 Digital Marketing ROI
- Comparative metrics across advertising channels (Google Ads, Social Media, Email, SEO, Exhibitions).
- Real ad spend vs attributed closed revenue.
- Calculated Cost Per Lead (CPL) and Return on Ad Spend (ROAS).

### 3.7 Channel Partners (Dealers & Distributors)
- Partner performance ranking by leads attributed and won orders.
- Commission earned versus paid versus balance payable.

### 3.8 One-Click CSV Data Exports
Direct CSV generation available for:
- `leads.csv`
- `orders.csv`
- `amc.csv`
- `quotations.csv`
- `dealers.csv`
- `marketing.csv`
- `payments.csv`
- `service_complaints.csv`

---

## 4. Notifications & Escalation Reference Table

| Event / Notification Type | Trigger Condition | Intended Recipient(s) | Expected Operational Action |
|:---|:---|:---|:---|
| `lead_routed` | New enquiry captured and assigned to salesperson. | Assigned Sales Engineer | Dial customer and log call disposition within SLA window. |
| `lead_reminder` (`3d`, `7d`, `14d`) | Lead remains in assigned/contacted state without progress. | Assigned Sales Engineer | Re-engage customer or schedule follow-up task. |
| `lead_escalation` (`7d`, `14d`) | Lead unresponded past 7 or 14 days. | Sales Manager / State Head | Review lead status and reassign if necessary. |
| `lead_sla_exhausted` | Lead breached response SLA and all territory reps are at max capacity. | State Head | Intervene and manually allocate lead to alternative rep. |
| `followup_due` | Scheduled follow-up task is within 1 hour of deadline. | Task Owner (Sales/Support) | Complete the scheduled phone call or customer meeting. |
| `followup_overdue` | Scheduled follow-up task deadline has lapsed. | Task Owner & Manager | Complete task immediately or update rescheduled due date. |
| `quotation_approval_request` | Quotation submitted exceeding rep authority or discount threshold. | State Head / Super Admin | Review proposal terms and click Approve or Reject. |
| `quotation_pre_expiry` (`7d`, `3d`) | Active quotation approaching 30-day expiration date. | Assigned Sales Engineer | Contact customer to close order before validity expires. |
| `quotation_expiry` (`1d` post) | Quotation expired without customer response. | Assigned Sales Engineer | Re-open customer dialogue to submit revised quotation. |
| `order_received` | Quotation marked Won and Order record created. | Production Lead & Sales Manager | Begin Stage 6A technical approval checklist. |
| `order_confirmed` | Sales Management confirms purchase order. | Production Lead & Lead Owner | Proceed with engineering drawings and utility checks. |
| `order_dispatched` | Machinery crated and dispatched via logistics carrier. | Lead Owner & Accounts | Notify customer of consignment and track delivery. |
| `installation_assigned` | Service Engineer assigned to on-site machine commissioning. | Assigned Service Engineer | Contact customer to schedule plant arrival date. |
| `installation_rescheduled` | Installation appointment rescheduled. | Lead Owner & Engineer | Update travel itinerary and notify plant supervisor. |
| `payment_recorded` | Customer payment logged in accounts ledger. | Lead Owner & Accounts | Reconcile balance and issue commercial receipt. |
| `payment_escalation` (`30d`) | Outstanding order balance pending past 30 days. | Accounts Lead & State Head | Initiate commercial payment follow-up with customer. |
| `service_complaint_assigned` | Emergency breakdown ticket logged. | Assigned Service Engineer | Contact customer within SLA window and schedule visit. |
| `service_complaint_due` (`1d`) | Scheduled complaint visit date is tomorrow. | Assigned Service Engineer | Prepare spare parts and tools for on-site visit. |
| `service_complaint_sla_exhausted` | Complaint resolution breached SLA and local engineers unavailable. | Support Lead & State Head | Dispatch emergency backup engineer from neighboring state. |
| `amc_renewal` (`30d`, `15d`) | AMC contract approaching expiration date. | Lead Owner & State Head | Present renewal contract proposal to plant head. |
| `service_visit_overdue_escalation`| Scheduled PM maintenance visit overdue past deadline. | State Head | Reassign visit to backup technician. |
| `dealer_activated` | Pending channel partner approved. | Relationship Sales Rep | Coordinate territory sales strategy with partner. |
| `marketing_campaign_requested` | Sub Marketer submits campaign proposal and budget. | State Head / Super Admin | Evaluate ROI projections and approve/reject budget. |

---

## 5. External Integrations Audit

| Integration Service | Architectural Status | Implementation Details | Production Readiness |
|:---|:---:|:---|:---:|
| **Website Webhook** | **IMPLEMENTED** | Endpoint `/api/leads/webhook` receives JSON payloads, performs HMAC-SHA256 secret verification, detects 30-day phone duplicates, and captures UTM marketing tags. | **Fully Operational** (`WEBHOOK_SECRET` optional) |
| **WhatsApp API** | **READY FOR CREDENTIALS** | Service [`services/notify.js`](file:///c:/Users/91944/tp_crm/tp_crm/services/notify.js) implements Meta Cloud API client (`v18.0`). Automatically falls back to console logging when unconfigured. | **Plug & Play** (Requires `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID`) |
| **Email (SMTP)** | **READY FOR CREDENTIALS** | Implements standard Nodemailer transport with HTML template rendering for quotes and alerts. Falls back to mock transport when unconfigured. | **Plug & Play** (Requires `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) |
| **Cloud Telephony (Click-to-Call)** | **REQUIRES EXTERNAL PROVIDER** | Dispositions and call logging are fully implemented; direct browser click-to-dial requires external CTI provider bridge (e.g. Exotel / Knowlarity). | **Requires CTI Bridge** |
| **Google Ads / Meta Ads** | **READY FOR CREDENTIALS** | UTM parameter attribution (`utm_source`, `utm_medium`, `utm_campaign`) is fully operational via webhooks and manual tags; direct Google Ads API reporting requires OAuth client. | **UTM Attribution Operational** |
| **IndiaMART / JustDial / Alibaba**| **READY FOR CREDENTIALS** | Direct webhook ingestion handles incoming aggregator leads; scraping/polling APIs require provider webhooks pointed to `/api/leads/webhook`. | **Webhook Ready** |
| **Enterprise ERP** | **NOT CURRENTLY CONNECTED** | Internal accounts ledger handles multi-tranche payments; external SAP/Tally sync would operate via export APIs (`GET /api/export/payments.csv`). | **CSV Export Bridge Available** |

---

## 6. Architectural & Design Limitations

To ensure absolute operational transparency, the following technical characteristics and design boundaries are documented:

1. **GPS Tracking Architecture**:
   - **One-Time Location Snapshot**: GPS coordinates (`latitude`, `longitude`) are captured strictly as an instantaneous point-in-time snapshot when a service engineer clicks **Start Visit** or **Resolve Ticket** on a mobile browser.
   - **No Live Tracking**: The system does **NOT** perform continuous background tracking, real-time vehicle breadcrumbs, or continuous route telemetry.
2. **Database Engine**:
   - Built on embedded SQLite with Write-Ahead Logging (WAL) enabled. Highly performant for single-server vertical scaling up to 100+ concurrent users. Horizontal clustering across multiple servers requires migrating to PostgreSQL.
3. **External Message Delivery**:
   - While internal in-app notifications are 100% durable and immediate, outgoing WhatsApp and Email delivery depends entirely on external provider uptime and valid API tokens.
