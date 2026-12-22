# TECHNOPAC CRM — END-TO-END BUSINESS WORKFLOW & LIFECYCLE AUDIT
**Document Reference:** `TECHNOPAC_CRM_END_TO_END_WORKFLOW_AUDIT_2026-10-07.md`  
**Audit Baseline Date:** October 7, 2026  
**Auditor Roles:** Senior Product Architect, Business Analyst, QA Lead, CRM Functional Auditor  
**Scope:** Exhaustive Audit of 12 Core Business Journeys vs. Live Application Implementation  
**Classification:** Master Functional & Architectural Traceability

---

## 1. Executive Summary

This document presents a comprehensive, empirical audit of the twelve primary end-to-end business workflows governing Technopac CRM. The audit contrasts the operational lifecycle specified in the **TECHNOPAC CRM Requirement Diagram** against the current, live Node.js/Express/SQLite build.

Each workflow is evaluated for **continuity**, **data integrity**, **role participation**, **state progression**, and **breakages or manual gaps**.

### Summary of Journey Continuity:
- **Journeys 1 to 5 (Pre-Sales & Commercial):** **SEAMLESS & VERIFIED COMPLETE**
- **Journey 6 (Order Handoff & Stage 6A Freeze):** **SEAMLESS & VERIFIED COMPLETE**
- **Journey 7 (Order $\to$ Installation $\to$ Machine Asset):** **DECOUPLED / GAP IDENTIFIED (P1)** (Installation completes successfully, but automatic insertion into the `machines` table is not triggered; machine creation requires a separate API call or manual asset onboarding).
- **Journeys 8 & 9 (AMC, Breakdown, Spares & Feedback):** **SEAMLESS & VERIFIED COMPLETE**
- **Journeys 10 & 11 (Customer Reminders & Field Expenses):** **SEAMLESS & VERIFIED COMPLETE**
- **Journey 12 (Marketing Campaigns & Attribution):** **PARTIAL (P2)** (In-app tracking, budget, spend, and CPL are functional; direct live OAuth sync with Meta Ads Manager and Google Ads API is not implemented; ingested via webhooks/manual upload).

---

## 2. Exhaustive Audit of 12 Core Business Journeys

```mermaid
flowchart TD
    J1["Journey 1: Ingestion & Deduplication"] --> J2["Journey 2: Assignment & SLA"]
    J2 --> J3["Journey 3: Frontline Lead Engagement"]
    J3 --> J4["Journey 4: Technical Discovery (TIDS)"]
    J4 --> J5["Journey 5: Quotation & Approvals"]
    J5 --> J6["Journey 6: Order Won & Stage 6A Freeze"]
    J6 --> J7["Journey 7: Dispatch, Commissioning & Machine Asset"]
    J7 --> J8["Journey 8: Warranty & AMC Lifecycle"]
    J7 --> J9["Journey 9: Breakdown Complaints & Spares"]
    J5 -.->|Reminders| J10["Journey 10: Omnichannel Reminders"]
    J3 -.->|Field Travel| J11["Journey 11: Route Plan & Expenses"]
    J12["Journey 12: Marketing Attribution"] -.->|Leads| J1
```

---

### Journey 1: Lead Ingestion $\rightarrow$ Deduplication $\rightarrow$ Central Capture $\rightarrow$ Source Attribution
- **Diagram Stage Reference:** 1. ENQUIRY SOURCES $\rightarrow$ 2. CAPTURE
- **Participating Roles:** System / Webhook, `super_admin`, `branch_head`
- **Workflow Description:**
  1. Incoming enquiries arrive via external webhooks (`POST /api/leads/webhook`), IMAP email poller (`services/email-poller.js`), telephony integration, or manual entry (`POST /api/leads`).
  2. Webhook payload verification checks HMAC signatures (e.g. Meta Lead Ads sha256).
  3. Deduplication check (`findRecentDuplicateByPhone` / `findRecentDuplicateByEmail` in `routes/leads.js`): Queries existing leads created within the past 30 days. If duplicate found, links activity or returns existing lead ID with idempotency.
  4. Lead record inserted into `leads` table with normalized `source` (e.g. `website`, `indiamart`, `google_ads`, `walkin`) and UTM parameters (`utm_source`, `utm_campaign`, `utm_medium`).
- **Code & Database Endpoints:**
  - Routes: `routes/leads.js` (`POST /api/leads`, `POST /api/leads/webhook`), `services/email-poller.js`.
  - Tables: `leads`, `activities`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.
- **Edge Cases & Failure Points:**
  - Inbound leads lacking phone number or valid email fail validation with HTTP 400.
  - Webhooks from platforms without standard JSON formatting require custom transformation.

---

### Journey 2: Assignment Routing (State $\rightarrow$ Least-Loaded $\rightarrow$ Attendance/Break Aware $\rightarrow$ SLA Escalation)
- **Diagram Stage Reference:** 3. ASSIGNMENT
- **Participating Roles:** System Engine, `branch_head`, `super_admin`, `sales_engineer`
- **Workflow Description:**
  1. On lead capture, system inspects customer state/pincode against `stateSalesStaffIds` mapping.
  2. If state match found, identifies candidate Sales Engineers mapped to that territory.
  3. Evaluates real-time staff status via `attendance` and `agent_status` tables:
     - Disqualifies staff who are "Checked Out", "On Break", or "On Leave".
     - Selects candidate with lowest active lead count (`pickLeastLoadedStaff`).
  4. If candidate list empty, falls back to persistent round-robin across active branch engineers.
  5. Sets SLA assignment timestamp (`sla_deadline = now + 30 mins`).
  6. Background cron (`scheduleSlaSweep`) monitors uncontacted leads. If SLA breaches (no contact within 30 mins), raises priority flag and dispatches notification to Branch Head.
- **Code & Database Endpoints:**
  - Routes: `routes/leads.js` (`pickLeastLoadedStaff`, `assignLeadAutomatically`), `routes/notifications.js`.
  - Tables: `leads`, `users`, `attendance`, `notifications`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 3: Frontline Lead Engagement (Activity Logging $\rightarrow$ Auto-Task Upsert $\rightarrow$ Status Progression)
- **Diagram Stage Reference:** 4. EMPLOYEE ACTIONS
- **Participating Roles:** `sales_engineer`
- **Workflow Description:**
  1. Sales Engineer views assigned leads in Sales Cockpit (`GET /api/leads?assigned_to=self`).
  2. Executes contact action:
     - Phone Call: Click-to-dial or simulation (`POST /api/telephony/call`), logs duration and disposition (`connected`, `rnr`, `busy`, etc.).
     - WhatsApp: Opens WhatsApp web link or sends templated message (`POST /api/leads/:id/activity` with `type='whatsapp'`).
     - Physical Visit: Captures GPS latitude/longitude and photo attachment URL (`type='visit'`).
  3. Background sync calls `upsertFollowUpTask`: automatically synchronizes next follow-up date to `tasks` table with overdue tracking.
  4. Lead status advances from `'new'` $\rightarrow$ `'contacted'` $\rightarrow$ `'qualified'` $\rightarrow$ `'in_discussion'`.
- **Code & Database Endpoints:**
  - Routes: `routes/leads.js` (`POST /api/leads/:id/activity`), `routes/telephony.js`, `routes/tasks.js`.
  - Tables: `activities`, `tasks`, `leads`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 4: Pre-Sales Technical Discovery (TIDS Data Collection $\rightarrow$ Validation)
- **Diagram Stage Reference:** 5A. TECHNICAL DATA COLLECTION / PRE-SALES
- **Participating Roles:** `sales_engineer`, `super_admin` (Management Read-Only: `branch_head`)
- **Workflow Description:**
  1. Sales Engineer opens lead profile and clicks "Technical Data Sheet" (TIDS Modal).
  2. Captured 9 technical parameters:
     - Bag Type (`bag_type`)
     - Filling Speed (`filling_speed`)
     - Accuracy Requirement (`accuracy_requirement`)
     - Bulk Density (`bulk_density`)
     - Operating Environment (`operating_environment`)
     - Compressed Air Availability (`compressed_air_available`)
     - Power Supply Details (`power_supply`)
     - Target Budget Range (`budget_range`)
     - Special Requirements / Material Characteristics (`special_requirements`)
  3. Data submitted to `POST /api/leads/:id/technical-data` (or `PUT`).
  4. Server validates data completeness, stores in `technical_data` table, and sets `tech_data_complete = 1` flag on `leads`.
- **Code & Database Endpoints:**
  - Routes: `routes/leads.js` (`POST/PUT /api/leads/:id/technical-data`, lines 180–225).
  - Tables: `technical_data`, `leads`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 5: Quotation Generation $\rightarrow$ Pricing & Discount Control $\rightarrow$ Management Approval $\rightarrow$ Customer Dispatch & Reminders
- **Diagram Stage Reference:** 5. QUOTATION & COMMUNICATION
- **Participating Roles:** `sales_engineer`, `branch_head`, `super_admin`
- **Workflow Description:**
  1. Sales Engineer clicks "Generate Quotation" on a qualified lead.
  2. System inherits customer data and TIDS technical parameters into quotation line items (SE-GAP-01 verified).
  3. Quotation builder calculates subtotal, GST (18%), discount percentage, and total amount.
  4. **Commercial Discount Guard:**
     - If discount $\le 10\%$: Sales Engineer can directly finalize and dispatch (`status = 'sent'`).
     - If discount $> 10\%$: System locks dispatch with `HTTP 409 Conflict` (`"Quotation requires Branch Head approval for discount > 10%"`).
     - Status set to `'pending_approval'`.
  5. Branch Head reviews quotation in Approvals Queue and calls `POST /api/quotations/:id/approve` (or rejects with notes).
  6. Once approved, system generates unique tokenized public view URL (`/q/:token`).
  7. Client reminder ladder is initiated (`services/client-reminders.js` on Day 1, 3, 7, 15, 30).
- **Code & Database Endpoints:**
  - Routes: `routes/quotations.js` (`POST /api/quotations`, `POST /:id/approve`, `POST /:id/send`), `services/client-reminders.js`.
  - Tables: `quotations`, `quotation_items`, `leads`, `client_reminders`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 6: Commercial Closure $\rightarrow$ Order Booking $\rightarrow$ Stage 6A Engineering Review & Freeze $\rightarrow$ Production Handoff
- **Diagram Stage Reference:** 6. OUTCOMES $\rightarrow$ 6A. POST-ORDER TECHNICAL APPROVAL
- **Participating Roles:** `sales_engineer`, `branch_head`, `super_admin`
- **Workflow Description:**
  1. Customer issues Purchase Order (PO). Sales Engineer calls `POST /api/quotations/:id/win`.
  2. System transitions lead to `'won'`, marks quotation as `'won'`, and creates an `orders` record.
  3. **Stage 6A Copy-on-Write Immutability:** Technical specifications and PO line items are cloned into order snapshot fields; subsequent edits to original quote do not alter order specs.
  4. Order enters Stage `'Post-Order Review'`.
  5. Production / Branch Head conducts 7-point engineering review:
     - 1. General machine specs confirmed (`p1_review_status`)
     - 2. Bill of Materials (BOM) generated (`p2_bom_generated`)
     - 3. Operating environment confirmed (`p3_specs_confirmed`)
     - 4. Special customization approved (`p4_customization_ok`)
     - 5. Electrical/pneumatic utilities verified (`p5_utilities_ok`)
     - 6. Delivery timeline commitment verified (`p6_delivery_ok`)
     - 7. Customer sign-off document verified (`p7_signoff_ok`)
  6. Upon completion of all 7 items, user submits `POST /api/orders/:id/technical-approval`.
  7. System sets `engineering_freeze = 1` and advances stage to `'In Production'`.
- **Code & Database Endpoints:**
  - Routes: `routes/orders.js` (lines 140–280), `routes/quotations.js`.
  - Tables: `orders`, `quotations`, `leads`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 7: Dispatch $\rightarrow$ Delivery $\rightarrow$ Commissioning $\rightarrow$ Machine Asset Creation & Warranty Start
- **Diagram Stage Reference:** 6A / 15. SERVICE ENGINEER PORTAL
- **Participating Roles:** `accounts`, `branch_head`, `service_engineer`
- **Workflow Description:**
  1. Machine completes production. Accounts logs advance payment receipt and approves financial clearance (`POST /api/orders/:id/clear-dispatch`).
  2. Order stage advances to `'Dispatched'`, then `'Delivered'`.
  3. Commissioning task appears in Service Engineer Portal queue (`GET /api/portal/summary`).
  4. Service Engineer conducts on-site commissioning:
     - Logs installation milestones (`POST /api/orders/:id/installation/progress`).
     - Conducts trial run and captures customer sign-off with OTP / signature (`POST /api/orders/:id/installation/signoff`).
     - Completes commissioning (`POST /api/orders/:id/installation/complete`).
  5. Order status updates to `'completed'` and stage advances to `'After Sales Service'`.
- **Continuity Audit & Gap Analysis (GAP-001):**
  - **Identified Gap:** The endpoint `POST /api/orders/:id/installation/complete` (in `routes/orders.js` line 520) updates the order record, but **DOES NOT automatically execute an `INSERT INTO machines` query**.
  - **Consequence:** Creating a row in the `machines` table currently requires a separate manual API call (`POST /api/machines`) or manual asset registration by Service Engineer / Branch Head.
  - **Warranty Record Linkage:** The `warranties` record is tied to `machines.id` (via `routes/machines.js` line 260), meaning warranty start is also dependent on the separate machine creation step rather than being automatically spawned on commissioning completion.
- **Code & Database Endpoints:**
  - Routes: `routes/orders.js` (`installation/complete`), `routes/machines.js` (`POST /api/machines`).
  - Tables: `orders`, `machines`, `warranties`.
- **Continuity Status:** **DECOUPLED / GAP IDENTIFIED (P1)**.

---

### Journey 8: Post-Sales Warranty Servicing $\rightarrow$ Preventive Maintenance $\rightarrow$ AMC Contract Lifecycle & Auto-Visits
- **Diagram Stage Reference:** 7. AMC SYSTEM
- **Participating Roles:** `service_engineer`, `branch_head`, `super_admin`
- **Workflow Description:**
  1. Machine asset is enrolled into AMC upon warranty expiration or direct contract signing (`POST /api/amc`).
  2. AMC details captured: `contract_code`, `machine_id`, `start_date`, `end_date`, `total_amount`, `visits_per_year` (e.g. 4 quarterly visits).
  3. System triggers `generateVisits(contractId)`:
     - Automatically creates scheduled preventive maintenance visit records in `amc_visits` with calculated due dates evenly spaced across the year.
  4. Due visits appear in the assigned Service Engineer's schedule.
  5. Service Engineer completes visit, logs checklist findings, captures customer signature, and uploads service sheet.
  6. Expiry Sweep Engine (`services/amc-sweep.js`): Daily job scans AMC contracts expiring within 30 days and alerts Branch Head for renewal quotation.
- **Code & Database Endpoints:**
  - Routes: `routes/amc.js` (`POST /api/amc`, `POST /:id/generate-visits`, `POST /visits/:id/complete`), `services/amc-sweep.js`.
  - Tables: `amc_contracts`, `amc_visits`, `machines`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 9: Customer Breakdown Complaint $\rightarrow$ Allocation $\rightarrow$ Field Service $\rightarrow$ Spares Consumption $\rightarrow$ Sign-off & 5-Star Feedback
- **Diagram Stage Reference:** 8. FEEDBACK SYSTEM & SERVICE ENGINEER PORTAL
- **Participating Roles:** Customer, `branch_head`, `service_engineer`
- **Workflow Description:**
  1. Breakdown complaint registered via portal, WhatsApp, or phone (`POST /api/complaints`). Ticket created with priority (`critical`, `high`, `normal`).
  2. Intelligent dispatch matches machine serial number, location, and assigns available Service Engineer.
  3. Service Engineer receives mobile push / notification, accepts ticket, and updates status to `'in_progress'`.
  4. On-site diagnosis:
     - If spare part required, Service Engineer opens linked Spares Request Modal (`POST /api/spares/request` with `machine_id` and complaint reference).
     - Branch Head approves spare dispatch.
  5. Service Engineer replaces part, performs trial run, and closes ticket (`POST /api/complaints/:id/resolve`) with resolution notes and digital customer sign-off.
  6. **Automated Feedback Trigger:** System automatically generates a feedback request token in `feedback_requests` table with 5-star rating link dispatched to customer via SMS/WhatsApp (`POST /api/feedback/submit`).
- **Code & Database Endpoints:**
  - Routes: `routes/complaints.js`, `routes/spares.js`, `routes/portal.js`, `routes/feedback.js`.
  - Tables: `complaints`, `spare_requests`, `machine_spares`, `feedback_requests`, `feedback_responses`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 10: Omnichannel Customer Reminders & Lifecycle Notifications
- **Diagram Stage Reference:** 9. NOTIFICATIONS & FOLLOW-UP REMINDERS
- **Participating Roles:** System Engine, `sales_engineer`, `service_engineer`
- **Workflow Description:**
  1. Client Reminder Ladder Engine (`services/client-reminders.js`):
     - Monitors open quotations and pending invoices.
     - Scheduled reminders on Day 1, Day 3, Day 7, Day 15, and Day 30 post-quotation dispatch.
  2. **Smart Safeguards:**
     - **Quiet Hours Check:** No automated messages sent between 20:00 and 09:00 IST.
     - **Stop-on-Response:** If customer calls, messages, or accepts quote, automated reminder ladder halts immediately.
  3. Internal Staff Reminders:
     - Real-time in-app badge notifications and push alerts for upcoming tasks, overdue follow-ups, and quotation approvals (`routes/notifications.js`).
- **Code & Database Endpoints:**
  - Services: `services/client-reminders.js`, `services/reminder-engine.js`.
  - Routes: `routes/notifications.js`.
  - Tables: `client_reminders`, `notifications`, `tasks`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 11: Field Operations & Governance (Daily Route Planning $\rightarrow$ Geo-Tagged Check-in $\rightarrow$ Expense Claim $\rightarrow$ Branch Approval)
- **Diagram Stage Reference:** SALES / SERVICE STAFF ROUTE MAP & EXPENSES
- **Participating Roles:** `sales_engineer`, `service_engineer`, `branch_head`
- **Workflow Description:**
  1. Staff plans day using Route Planner (`GET /api/expenses/route-plan`), organizing client visits in optimal sequence.
  2. Staff arrives at customer site and executes GPS Check-in (`POST /api/leads/:id/activity` or `POST /api/attendance/check-in` with GPS coordinates). Haversine algorithm calculates distance from branch and verifies geofencing.
  3. Staff incurs travel, toll, food, or lodging expenses.
  4. Submits Expense Claim (`POST /api/expenses`): captures expense category, amount, odometer reading, and uploads receipt image.
  5. Expense record linked to client visit / route plan.
  6. Branch Head reviews submitted expenses in Branch Approval Queue (`POST /api/expenses/:id/approve` or `reject`).
- **Code & Database Endpoints:**
  - Routes: `routes/expenses.js`, `routes/attendance.js`.
  - Tables: `expenses`, `expense_receipts`, `attendance`.
- **Continuity Status:** **SEAMLESS (VERIFIED)**.

---

### Journey 12: Marketing Campaign Lifecycle (Budget Allocation $\rightarrow$ Spend Logging $\rightarrow$ Lead Source Attribution $\rightarrow$ CPL Analytics)
- **Diagram Stage Reference:** DIGITAL MARKETERS WORK PLAN & TRACKING
- **Participating Roles:** `super_admin`, `branch_head`, Digital Marketing Agency
- **Workflow Description:**
  1. Marketing campaign initialized in `marketing_campaigns` (`name`, `channel`, `budget`, `start_date`, `end_date`).
  2. Daily / weekly ad spends logged in `campaign_spend_logs` (`POST /api/marketing/spend`).
  3. Incoming leads automatically tagged with `utm_campaign`, `utm_source`, and `utm_medium`.
  4. Real-time CPL and ROI Calculation:
     - Queries total leads generated per campaign.
     - Calculates Cost Per Lead (`CPL = total_spend / total_leads`).
     - Cross-references won orders to calculate Customer Acquisition Cost (CAC) and Campaign Revenue Return.
- **Continuity Audit & Gap Analysis (GAP-002):**
  - **Live Platform Sync Gap:** Spend numbers and campaign structures must be entered via API/UI or CSV import; direct OAuth 2.0 background synchronization with Meta Ads Manager API and Google Ads API is not implemented.
  - **In-App Team Chat:** Dedicated real-time instant chat module for marketers and sales engineers is not present (communication occurs via activity notes and external WhatsApp).
- **Code & Database Endpoints:**
  - Routes: `routes/marketing.js`, `routes/reports.js`.
  - Tables: `marketing_campaigns`, `campaign_spend_logs`, `leads`, `orders`.
- **Continuity Status:** **PARTIAL (VERIFIED P2 GAP)**.

---

## 3. Workflow Continuity Summary & Risk Assessment

```
+----+----------------------------------------------+--------------------+-----------+----------------------------------------------+
| #  | Business Journey                             | Continuity Status  | Risk Tier | Primary Risk / Operational Dependency        |
+----+----------------------------------------------+--------------------+-----------+----------------------------------------------+
| 01 | Ingestion -> Deduplication -> Source Track   | SEAMLESS           | Low       | Webhook payload schema drift from providers  |
| 02 | Assignment -> Balancing -> SLA Escalation    | SEAMLESS           | Low       | Unassigned lead accumulation during holidays |
| 03 | Frontline Engagement -> Task Auto-Upsert     | SEAMLESS           | Low       | Staff failing to log disposition accurately  |
| 04 | Technical Discovery (TIDS) 9 Fields          | SEAMLESS           | Low       | Incomplete field inputs by frontline reps    |
| 05 | Quotation -> Discount Lock -> Reminders      | SEAMLESS           | Low       | Managerial approval bottlenecks (>10% disc)  |
| 06 | Order Booking -> Stage 6A Freeze -> Handoff  | SEAMLESS           | Low       | Engineering checklist sign-off delays        |
| 07 | Commissioning -> Machine Asset Auto-Creation | DECOUPLED / GAP    | HIGH (P1) | Manual machine creation creates asset gap    |
| 08 | AMC Contract -> Auto-Visit Generation        | SEAMLESS           | Low       | Expired contract renewal follow-up delays    |
| 09 | Breakdown Ticket -> Spares -> 5-Star Feedback| SEAMLESS           | Low       | Spare part stock discrepancy in warehouse    |
| 10 | Customer Reminders Ladder (Day 1/3/7/15/30)  | SEAMLESS           | Low       | Over-messaging if customer responds offline  |
| 11 | Route Planning -> GPS Visits -> Expenses     | SEAMLESS           | Low       | GPS spoofing or missing receipt photos       |
| 12 | Marketing Spend -> CPL & Lead Attribution    | PARTIAL / GAP      | MED (P2)  | Manual spend entry creates reporting lag     |
+----+----------------------------------------------+--------------------+-----------+----------------------------------------------+
```

---

## 4. Key Architectural Findings & Recommendations

1. **High Priority: Implement Order-to-Machine Asset Automation (P1 Gap):**
   - *Finding:* In `routes/orders.js`, completing an installation sets the order status to `'completed'` but does not automatically insert a record into the `machines` table or link the initial warranty.
   - *Recommendation:* Introduce an automated hook in `POST /api/orders/:id/installation/complete` that creates the corresponding machine and warranty records automatically, eliminating manual asset registration.
2. **Medium Priority: Ad Platform Automated Spend Puller (P2 Gap):**
   - *Finding:* Marketing campaigns rely on manual spend logging.
   - *Recommendation:* Schedule a nightly cron job to pull spend metrics directly from Meta Graph API and Google Ads API.
3. **Preserve Frozen Modules:**
   - All pre-sales, sales cockpit, TIDS discovery, quotation discount governance, and service commissioning queues are operating with verified architectural integrity.
