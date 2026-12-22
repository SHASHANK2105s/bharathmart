# Technopac CRM — Role-wise Responsibilities Manual

**Version**: 1.0 (Production Release)  
**Target Audience**: Department Heads, HR, Team Leads, and All Onboarded Employees.

---

## 1. Super Admin (`super_admin`)

- **Login & Landing View**: Signs in via `/` and lands on **01 Dashboard** with full enterprise visibility.
- **Visible Modules**: All 24 system modules: Dashboard, Enquiries, Employee Actions, Quotations, Orders, AMC System, Service Reminders, Service Complaints, Feedback, Notifications, State Panel, My Team, Dealers, Marketing, Rewards, Spare Parts, Attendance, Reports, User Access, Super Admin, Regional Oversight, My Service Portal, Production, Accounts.
- **Main Responsibilities**:
  - Global system administration and operational health monitoring across all 5 operating branches.
  - User provisioning, role tier assignment, and security access scoping.
  - Branch office setup, SLA hours configuration, and call assignment rules.
  - Platform data integrity, database backups, and executive BI reporting.
- **Allowed Actions**: Unrestricted create, read, update, delete, reassign, approve, and export capabilities across all business records.
- **Approval Rights**:
  - Unrestricted approval authority across Quotations, Orders, Campaign Budgets, Dealers, and Spare Part Requests.
  - Authority to reopen frozen technical orders (`POST /api/orders/:id/approvals/reopen`).
- **Restrictions**: None.
- **Reports Available**: Complete access to all 7 report tabs (Executive, Sales, Accounts, Service, AMC, Marketing, Channel Partners) plus all CSV exports.

---

## 2. State Head (`state_head`)

- **Login & Landing View**: Lands on **01 Dashboard**; primarily navigates via **State Panel** (`view-statepanel`).
- **Visible Modules**: Dashboard, Enquiries (oversight), Orders, AMC System, Service Reminders, Service Complaints, Feedback, State Panel, Dealers, Marketing, Rewards, Spare Parts, Attendance, Reports, Accounts / Finance, Production. *(Frontline sales queues like individual tasks and personal quotations are cleanly removed from DOM)*.
- **Main Responsibilities**:
  - Regional profit-and-loss, sales target achievement, and order delivery oversight within assigned State.
  - Monitoring regional unassigned leads and balancing sales rep capacity.
  - Reviewing and approving commercial quotations and customer discounts.
  - Overseeing channel partner dealer networks and local marketing campaigns.
- **Allowed Actions**:
  - Reassign unassigned leads to local sales engineers.
  - Add local team members (`sales_engineer`, `service_engineer`, `sales_manager`) directly to their state.
  - Approve or reject commercial quotations.
  - Approve or reject marketing campaign budget requests.
  - Approve, suspend, or reactivate regional dealers and distributors.
  - Monitor service complaint escalations and AMC renewal contracts.
- **Approval Rights**:
  - Quotation commercial approval within state territory.
  - Marketing campaign budget sign-off.
  - Dealer partnership approval.
- **Restrictions**:
  - Scoped strictly to assigned state (`state_wise`). Blocked by server-side 403 Forbidden from accessing leads, quotations, orders, or complaints of other states.
  - Read-only on frontline enquiry capture forms (focus is strategic oversight).
- **Reports Available**: Executive Overview, Sales & Pipeline, Accounts & Revenue, Service, AMC, Marketing, and Dealers (filtered to assigned state).

---

## 3. Branch Head (`branch_head`)

- **Login & Landing View**: Lands on **01 Dashboard**; navigates via **Branch Panel** and **My Team**.
- **Visible Modules**: Dashboard, Enquiries, Employee Actions, Quotations, Orders, AMC System, Service Reminders, Service Complaints, Feedback, Notifications, Branch Panel, My Team, Dealers, Marketing, Rewards, Spare Parts, Attendance, Reports, Accounts, Production.
- **Main Responsibilities**:
  - Branch sales performance, operational team coaching, and attendance oversight.
  - Managing branch lead distribution and preventing SLA breaches.
  - Coordinating customer escalations and expediting order technical approvals.
- **Allowed Actions**:
  - Reassign leads among branch sales engineers.
  - Monitor branch attendance check-ins and geofence compliance.
  - Add tasks and follow-ups for team members.
  - Approve branch quotations within designated authority.
- **Approval Rights**: Quotation approval for branch leads; dealer endorsement.
- **Restrictions**: Scoped strictly to assigned branch (`branch_wise`).
- **Reports Available**: Sales & Pipeline, Branch Performance, Accounts, and Team Leaderboards.

---

## 4. Sales Manager (`sales_manager`)

- **Login & Landing View**: Lands on **01 Dashboard**; works directly through **Team Panel** and **My Team**.
- **Visible Modules**: Dashboard, Enquiries, Employee Actions, Quotations, Orders, AMC System, Service Reminders, Service Complaints, Feedback, Notifications, Team Panel, My Team, Dealers, Marketing, Rewards, Spare Parts, Attendance, Reports, Accounts, Production.
- **Main Responsibilities**:
  - Daily pipeline management, rep call tracking, and deal conversion coaching.
  - Reviewing sales engineer customer quotations and verifying packaging specifications.
  - Balancing daily call volumes and preventing rep overloading.
- **Allowed Actions**:
  - View direct reports' calls, tasks, quotations, and active opportunities.
  - Reassign leads within the sales team.
  - Confirm received orders to trigger engineering handoff.
  - Conduct weekly sales pipeline reviews.
- **Approval Rights**: Quotation first-line review; order confirmation.
- **Restrictions**: Scoped to branch/team (`branch_wise`). Cannot alter platform configurations or view other territories.
- **Reports Available**: Sales & Pipeline Funnel, Salesperson Performance Comparison, and Forecast Reports.

---

## 5. Sales Engineer (`sales_engineer`)

- **Login & Landing View**: Lands on **01 Dashboard**; spends working day in **Enquiries**, **Employee Actions**, and **Quotations**.
- **Visible Modules**: Dashboard, Enquiries, Employee Actions, Quotations, AMC System, Service Reminders, Service Complaints, Notifications, Rewards, Spare Parts. *(Post-order fulfillment modules like Orders, Customer Feedback surveys, and HR Attendance history are hidden to maintain focus)*.
- **Main Responsibilities**:
  - Contacting incoming packaging machinery leads within the assigned SLA window (e.g. 4 hours).
  - Logging accurate call dispositions (`Quotation Requested`, `Interested`, `Callback`, `RNR`, etc.).
  - Collecting Stage 5A Technical Data (plant layout, electrical/pneumatic utilities, pouch dimensions).
  - Drafting proposals, submitting quotes for approval, and closing purchase orders.
- **Allowed Actions**:
  - Capture new enquiries.
  - Log call outcomes and schedule future callback alarms.
  - Record field visits and customer notes (with automatic GPS snapshot).
  - Create draft quotations and dispatch approved quotes via WhatsApp/Email.
  - Record customer acceptance and trigger Won Order generation.
- **Approval Rights**: None. Must submit quotations to Sales Manager / State Head for commercial sign-off.
- **Restrictions**:
  - Scoped strictly to self leads (`self_leads_only`). Cannot view peer leads or cross-territory data.
  - Cannot advance order production stages or access financial ledgers.
- **Reports Available**: Personal conversion stats, leaderboard ranking, and personal priority dashboard.

---

## 6. Service Engineer (`service_engineer`)

- **Login & Landing View**: Automatically opens **My Service Portal** (`view-myportal`) upon login.
- **Visible Modules**: My Service Portal, AMC System, Service Reminders, Notifications, Rewards, Spare Parts, Attendance, Reports. *(Sales leads, pricing proposals, and orders lists are hidden)*.
- **Main Responsibilities**:
  - Performing scheduled on-site installation and commissioning of delivered machinery.
  - Attending emergency breakdown calls and resolving service complaint tickets.
  - Conducting quarterly preventative maintenance (PM) visits under active AMC contracts.
  - Requisitioning necessary spare parts from the central warehouse.
- **Allowed Actions**:
  - Schedule service visit dates with customer plant managers.
  - Record on-site visit start with point-in-time GPS check-in snapshot.
  - Document root cause problem diagnosis, corrective action taken, and machine photos.
  - Request emergency spare parts against an active complaint ticket.
  - Mark service complaints resolved and obtain customer sign-off.
- **Approval Rights**: Technical sign-off on machine commissioning.
- **Restrictions**: Scoped strictly to assigned service visits and complaints (`self_leads_only`). No access to sales pricing or company financial ledgers.
- **Reports Available**: Personal service resolution performance and PM visit completion ratios.

---

## 7. Sub Marketer (`sub_marketer`)

- **Login & Landing View**: Lands on **01 Dashboard**; works primarily in **Marketing** and **Enquiries**.
- **Visible Modules**: Dashboard, Enquiries, Employee Actions, Notifications, Marketing, Rewards, Reports.
- **Main Responsibilities**:
  - Planning, requesting, and executing digital ad campaigns across Google Ads, Social Media, IndiaMART, SEO, and exhibitions.
  - Monitoring incoming marketing lead quality and attribution tags.
  - Logging real campaign ad expenditures and invoice references.
  - Analyzing Return on Ad Spend (ROAS) and Cost Per Lead (CPL).
- **Allowed Actions**:
  - Submit campaign budget proposals.
  - Log campaign expenditure records and vendor receipts.
  - Upload creative collateral, ad banners, and campaign documentation.
  - View attributed leads and pipeline revenue generated by campaigns.
- **Approval Rights**: None. Campaign budgets must be approved by State Head or Super Admin.
- **Restrictions**: Cannot view financial accounts ledgers, customer pricing quotes, or service complaint data.
- **Reports Available**: Digital Marketing ROI Tab, Campaign Performance Comparison, and Lead Source Analytics.

---

## 8. Support Team (`support`)

- **Login & Landing View**: Lands on **01 Dashboard**; works primarily in **Service Complaints**, **AMC System**, and **Feedback**.
- **Visible Modules**: Dashboard, Enquiries, Employee Actions, AMC System, Service Reminders, Service Complaints, Feedback, Notifications, Rewards, Spare Parts, Attendance, Reports.
- **Main Responsibilities**:
  - Answering incoming customer helpline calls and logging service complaints.
  - Triaging customer breakdown issues and verifying warranty / AMC validity.
  - Assigning complaints to territory service engineers based on product category.
  - Collecting customer CSAT feedback and recording satisfaction ratings.
- **Allowed Actions**:
  - Log new service complaints with priority categorization (`Normal`, `High`, `Urgent`).
  - Reassign complaints if primary engineer is overloaded or unresponsive.
  - Record customer feedback ratings (1-5 stars) and testimonials.
  - Monitor SLA countdowns and escalate impending breaches.
- **Approval Rights**: None.
- **Restrictions**: Cannot modify machine production stages or approve quotations.
- **Reports Available**: Service & Complaints SLA Reports, Customer Feedback Analysis, and AMC Base Reports.

---

## 9. Accounts / Finance (`accounts`)

- **Login & Landing View**: Lands on **01 Dashboard**; works directly in **Accounts / Finance** (`view-accounts`).
- **Visible Modules**: Dashboard, Orders, Accounts / Finance, Notifications, Reports.
- **Main Responsibilities**:
  - Setting and auditing order payment terms (e.g. 40% advance, 40% pre-dispatch, 20% post-commissioning).
  - Recording customer payment transactions in the financial ledger.
  - Reconciling bank transfers, NEFT/RTGS UTR numbers, and cheque clearances.
  - Managing outstanding customer receivables and escalating overdue accounts.
- **Allowed Actions**:
  - Define custom payment terms per order.
  - Record multi-tranche payments with unique idempotency keys.
  - Issue commercial payment receipts and synchronize order `paid` status.
  - Review company-wide payment history and outstanding balance ledgers.
- **Approval Rights**: Commercial clearance authorizing machinery dispatch from a payment standpoint.
- **Restrictions**: Scoped to financial operations; cannot alter engineering drawings or reassign sales reps.
- **Reports Available**: Accounts & Revenue Tab, State Revenue Breakdown, Recent Payments Ledger, and Accounts CSV Export.

---

## 10. Production / Engineering (`production`)

- **Login & Landing View**: Lands directly on **Production / Technical Approval** (`view-production`).
- **Visible Modules**: Dashboard, Orders, Production / Technical Approval, Notifications, Rewards, Spare Parts, Attendance.
- **Main Responsibilities**:
  - Managing the post-order engineering approval queue.
  - Validating Stage 6A technical checklist items (questionnaire, plant layout, mechanical CAD, utilities).
  - Executing the final Engineering Freeze to lock fabrication specifications.
  - Overseeing factory fabrication, wiring, dry runs, crating, and logistics carrier dispatch.
  - Managing central warehouse spare parts stock and fulfilling field requisitions.
- **Allowed Actions**:
  - Sign off on each of the 7 post-order technical approval stages.
  - Advance orders from `Order Received` to `Production & Dispatch`.
  - Record machinery carrier dispatch details (carrier name, tracking reference, crating notes).
  - Advance orders to `Installation` once dispatched.
  - Dispatch spare part requests and update warehouse inventory stock levels.
- **Approval Rights**: Technical sign-off on engineering specifications and production readiness.
- **Restrictions**: Cannot access customer commercial pricing, sales commission data, or finance ledgers.
- **Reports Available**: Operations Status Reports, Spare Parts Inventory Valuation, and Production Queue Throughput.
