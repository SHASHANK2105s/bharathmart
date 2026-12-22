# Technopac CRM — User Manual

**Version**: 1.0 (Production Release)  
**System**: Technopac CRM (Enquiry to AMC Pipeline)  
**Target Audience**: Sales Engineers, Service Engineers, Sales Managers, Branch Heads, State Heads, Accounts/Finance, Production/Engineering, Support, Sub Marketers, Super Administrators, Executive Management.

---

## 1. Introduction & Navigation Fundamentals

Technopac CRM is a unified enterprise customer relationship and machinery lifecycle management system tailored for Technopac's industrial packaging machinery operations across India.

### 1.1 Logging In
1. Navigate to the CRM URL in your web browser.
2. Enter your corporate **Email** (e.g., `you@technopac.com`).
3. Enter your **Password**.
4. Click the amber **Log In** button.
5. If logging in for the first time with a temporary password, you will be redirected to the **Set a new password** screen. Enter your current temporary password, specify a strong new password (minimum 12 characters), confirm it, and click **Set Password & Continue**.

### 1.2 User Sidebar & Presence Status
Once logged in, the left sidebar displays:
- **Brand Identity**: Technopac CRM (`Enquiry → AMC`).
- **Navigation Menu**: Sequentially numbered modules matching your assigned role tier.
- **User Information Box**: User avatar initials, full name, and role badge.
- **Presence Status Dropdown**:
  - `Active`: Default working state. Enables outbound calls, form submissions, and visit recordings.
  - `On Break`: Pauses active lead routing and indicates unavailable state.
  - `Offline`: End of work shift.
  > [!IMPORTANT]
  > All data-modifying actions (logging call outcomes, creating quotes, recording payments, saving visits) require your status to be set to **Active**. If set to *On Break* or *Offline*, the CRM prevents changes with an alert prompt.
- **Log out** Button: Terminates your secure session.

---

## 2. Module 01: Dashboard

### Purpose
Provides a role-tailored operational cockpit summarizing daily key performance indicators, priority tasks, urgent reminders, lead source breakdowns, and team activity.

### Who Can Use It
All role tiers (`super_admin`, `state_head`, `branch_head`, `sales_manager`, `sales_engineer`, `service_engineer`, `sub_marketer`, `support`, `accounts`, `production`).

### How to Open It
1. Click **01 Dashboard** in the left sidebar navigation.

### Screen Layout & Key Elements
- **Header Topbar**: Current date greeting and the primary action button `+ New Enquiry` (visible to sales and management).
- **KPI Stat Cards**:
  - `New Leads Today`: Enquiries captured in your scope during today's calendar date. Click to drill into today's leads.
  - `Calls Made Today`: Count of customer call dispositions logged today (team aggregate for managers; individual count for reps).
  - `Reminders Due Today`: Callbacks and scheduled reminders scheduled for today.
  - `Overdue Calls`: Follow-up calls whose scheduled callback time has lapsed.
  - `Follow-ups Due`: Active tasks requiring action today.
  - `Quotations Pending`: Open quotations currently awaiting customer or management action.
- **My Priority Work Panel**: Dynamically displays high-priority leads, overdue callbacks, and urgent pending approvals requiring immediate action.
- **Enquiry Source Mix**: Interactive doughnut chart breaking down enquiry sources (Website, WhatsApp, IndiaMART, JustDial, Referrals, etc.).
- **Employee Performance / Needs Attention Panel**:
  - For Managers: Team leaderboard showing call counts, task completions, and conversion ratios.
  - For Reps: Personalized alert cards highlighting overdue inquiries and critical SLA thresholds.

---

## 3. Module 02: Enquiries (Leads Pipeline)

### Purpose
Central repository for capturing, qualifying, distributing, and tracking incoming machinery enquiries from initial capture through customer contact, technical qualification, and quotation.

### Who Can Use It
`super_admin`, `state_head` (oversight mode), `branch_head`, `sales_manager`, `sales_engineer`, `sub_marketer`, `support`. *(Hidden for dedicated Service Engineers and Production staff)*.

### How to Open It
1. Click **02 Enquiries** in the left sidebar navigation.

### Capturing a New Enquiry
1. Click the amber **+ New Enquiry** button in the topbar.
2. Complete the **New Enquiry** modal form:
   - **Customer Name** *(Required)*: Primary buyer or business contact (e.g., `Rajesh Sharma`).
   - **Company** *(Optional)*: Registered business or enterprise name (e.g., `Universal Foods Pvt Ltd`).
   - **Phone** *(Required)*: 10-digit mobile or contact number. Deduplication automatically checks for duplicates in the past 30 days.
   - **Email** *(Optional)*: Valid customer email address.
   - **Enquiry Source** *(Required)*: Select from dropdown: `Website / Forms`, `Website Chatbot`, `WhatsApp`, `IndiaMART`, `JustDial`, `Phone Call`, `Dealer / Distributor`, `Referrals`, `Google Ads`, `Trade Shows & Exhibitions`, etc.
   - **Source Detail** *(Optional)*: Specific campaign identifier, ad group, dealer name, or channel note.
   - **Product / Category** *(Required)*: Packaging machinery line: `Auto Pouch Packing Machine`, `Filling Machine`, `Labeling Machine`, `Capping Machine`, `Carton Sealer`, `Shrink Wrap Machine`, `Spare Parts`, or `AMC / Service Only`.
   - **State** *(Required)*: Operating branch state (`Karnataka`, `Telangana`, `Andhra Pradesh`, `Tamil Nadu`, `Kerala`).
   - **City** *(Optional)*: Operating town/city (e.g., `Bangalore`, `Hyderabad`, `Coimbatore`).
   - **Dealer / Distributor** *(Conditional)*: Visible when Source is `Dealer / Distributor`. Links lead to registered channel partner.
   - **Notes** *(Optional)*: Packaging specifications, pouch dimensions, material type, speed requirements.
3. Click **Capture Enquiry**.

### Processing: What Happens After Submission
- The CRM automatically assigns a sequential ID: `ENQ-0001`.
- If captured by a Sales Engineer, ownership defaults to that salesperson.
- If captured by Admin/Manager or incoming via Webhook/Dealer, the CRM evaluates category-aware assignment rules, auto-routing to the least-loaded active Sales Engineer matching the State, City, and Product category.
- Initial status is set to `new` (if unassigned) or `assigned` (if assigned).
- Response SLA countdown begins based on source (e.g., 4 hours for Website/WhatsApp, 8 hours for IndiaMART/JustDial).
- Notification alert is dispatched to the assigned Sales Engineer.

### Logging Call Outcomes (Dispositions)
Every call attempt must be logged to ensure pipeline velocity and avoid SLA breach:
1. In the Enquiries list, click on any enquiry row or click **Actions**.
2. In the **Lead Actions (Enquiry 360)** modal, under **Call Remarks**, select the **Call Outcome**:
   - `Quotation Requested`: Customer discussed requirements and asked for a formal quotation (status transitions to `contacted`).
   - `Interested — Follow Up`: Customer interested; requires callback (prompts for Date/Time; status transitions to `contacted`).
   - `Will Buy Later`: Long-term prospect; requires future follow-up (prompts for Date/Time; status transitions to `contacted`).
   - `Busy — Call Back Later`: Customer engaged; schedule retry callback.
   - `RNR (Ring No Response)`: Call rang out without answer.
   - `Switched Off`: Phone unreachable.
   - `Not Reachable`: Network failure or out of coverage.
   - `Not Interested`: Customer declined; auto-schedules retry to backup rep after configured delay.
   - `Wrong Number`: Invalid contact number; transitions lead to `lost`.
3. If the outcome requires a callback, pick the **Date** and select the **Time** using the visual clock dial.
4. Enter optional **Sales Person Remarks**.
5. Click **Save Call Outcome**.

---

## 4. Module 03: Employee Actions (Tasks & Follow-ups)

### Purpose
Organizes daily sales follow-ups, scheduled phone calls, customer site meetings, and factory visits into a prioritized task board.

### Who Can Use It
`super_admin`, `branch_head`, `sales_manager`, `sales_engineer`, `sub_marketer`, `support`.

### How to Open It
1. Click **03 Employee Actions** in the left sidebar navigation.

### Step-by-Step Usage: Scheduling a Task
1. Click **+ Add Follow-up** in the topbar.
2. Fill the **Add Follow-up** modal:
   - **Lead** *(Required)*: Select the associated customer enquiry.
   - **Type** *(Required)*: Select `Call`, `WhatsApp`, `Email`, `Meeting`, `Site Visit`, or `Other`.
   - **Due Date** *(Required)*: Select task deadline.
   - **Due Time** *(Optional)*: Scheduled time (defaults to `09:00`).
   - **Comments**: Specific context (e.g., `Review electrical utility requirements with Plant Head`).
   - **Next Action**: Concrete milestone (e.g., `Deliver finalized quotation revision`).
3. Click **Add Task**.

### Completing a Task
- In the task table, click **Done** next to any active task.
- The task status transitions to `completed`, and completion is audited.

---

## 5. Module 04: Quotations & Communication

### Purpose
Handles commercial proposal drafting, automated calculation, multi-tier management discount approvals, PDF document generation, and multi-channel transmission (WhatsApp & Email).

### Who Can Use It
`super_admin`, `state_head` (approval & oversight), `branch_head`, `sales_manager`, `sales_engineer`.

### How to Open It
1. Click **04 Quotations** in the left sidebar navigation.

### Creating a Quotation
1. Click **+ New Quotation**.
2. Select the customer **Lead**.
   - If Stage 5A Technical Data exists on file for this lead, a summary box automatically displays the customer's utility, capacity, and layout requirements for reference.
3. Enter **Item** description (e.g., `Auto Pouch Packing Machine — Model TP-420 with Nitrogen Flush`).
4. Enter **Amount (₹)** (e.g., `12,50,000`).
5. Select **Send Via**: `WhatsApp`, `Email`, or `WhatsApp & Email`.
6. Set **Valid Till** date (defaults to 30 days).
7. Click **Save Draft**.

### Approval & Sending Workflow
1. **Submit for Approval**: In the quotation row, click **Submit Approval**.
   - If amount requires approval, status moves to `pending_approval` and alerts the State Head/Manager.
2. **Management Approval**: The authorized State Head or Admin reviews the quote and clicks **Approve** or **Reject** (with mandatory reason).
3. **Dispatch to Customer**:
   - Once approved, click **Send via WhatsApp** or **Send via Email**.
   - The CRM generates the formal proposal, logs the dispatch event, and updates status to `sent`.
4. **Recording Customer Outcome**:
   - Click **Record Response**.
   - If accepted: Select outcome `Accepted`, input customer Purchase Order (PO) number.
   - Click **Mark Won** (`POST /api/quotations/:id/win`):
     - The quotation transitions to `won`.
     - The underlying lead transitions to `won`.
     - An Order record (`ORD-xxxx`) is automatically generated.
     - A customer feedback request is automatically scheduled.

---

## 6. Module 05: Orders & Outcomes

### Purpose
Tracks confirmed machinery purchase orders through engineering freeze, fabrication, staging, multi-tranche financial payments, dispatch, and final commissioning.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`, `production`, `accounts`, `service_engineer`.

### How to Open It
1. Click **05 Orders** in the left sidebar navigation.

### Order Stages & Sequential Progression
Orders progress strictly forward through 5 sequential lifecycle stages:
1. `Order Received`: Initial stage post quotation win. Management reviews and confirms the order (`POST /api/orders/:id/confirm`).
2. `Production & Dispatch`: Triggered once all Stage 6A technical approvals are complete. Production fabricates and tests the machinery, followed by carrier dispatch.
3. `Installation`: Machine delivered on site; service engineers scheduled, checked in, and commissioned.
4. `After Sales Service`: Handover complete; machine placed under warranty or AMC coverage.
5. `Installed`: Completed project archived in installed base.

### Stage 6A Post-Order Technical Approval Checklist
Before an order can advance to Production & Dispatch, all 7 engineering checkpoints must be approved:
1. `Technical Questionnaire`: Final formulation, product density, and packaging film specs.
2. `Layout Approval`: Plant floor space, height clearances, and bay placement drawings.
3. `Drawing Approval`: Mechanical CAD and electrical schematics.
4. `Machine Approval`: Component bill-of-materials and motor sizing.
5. `Utility Confirmation`: Power supply (415V/3Ph/50Hz), compressed air pressure (6 Bar), and water chilling.
6. `Customer Sign-Off`: Formal commercial and technical sign-off from the buyer.
7. `Engineering Freeze`: Final engineering lock by Production Lead, freezing fabrication specs.

---

## 7. Module 06: AMC System (Annual Maintenance Contracts)

### Purpose
Administers post-warranty maintenance agreements, preventative maintenance (PM) visit schedules, contract renewals, and equipment service histories.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`, `support`, `service_engineer`.

### How to Open It
1. Click **06 AMC System** in the left sidebar navigation.

### Creating an AMC Contract
1. Click **+ Create AMC**.
2. Select the fulfilled **Order**.
3. Specify **Start Date**.
4. Specify **Duration (months)** (default: `12`).
5. Specify **Visits / Year** (default: `4` for quarterly preventative service).
6. Click **Create AMC**.
   - The CRM generates `AMC-xxxx` and automatically schedules 4 distributed service visits (`SV-xxxx`) in the Service Reminders system.

### AMC Renewal Workflow
- When contracts approach 30 days and 15 days before expiration, renewal reminder rungs are triggered.
- Click **Renewal Call** to record renewal negotiations with the customer.

---

## 8. Module 07: Service Reminders (Preventative Maintenance)

### Purpose
Displays scheduled preventative maintenance visits generated by active AMC contracts, enabling service managers and engineers to plan field travel and reschedule appointments.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `support`, `service_engineer`.

### How to Open It
1. Click **07 Service Reminders** in the left sidebar navigation.

### Usage
- View scheduled visit dates, assigned service engineers, and customer plant locations.
- Click **Reschedule** if a customer requests postponement, providing the new date and mandatory reason. All changes are logged to the visit reschedule audit trail.

---

## 9. Module 08: Service Complaints (Breakdown Tickets)

### Purpose
Manages unscheduled breakdown calls, emergency technical tickets, spare part requisitions, on-site GPS check-ins, and ticket resolution independent of AMC visits.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`, `support`, `service_engineer`.

### How to Open It
1. Click **Service Complaints** in the left sidebar navigation (or accessed via **My Service Portal** for Service Engineers).

### Logging a Service Complaint
1. Click **+ New Service Complaint**.
2. Fill the ticket details:
   - **Customer Name** *(Required)*.
   - **Phone** *(Required)*.
   - **Product / Machine** *(Required)*.
   - **State** & **City** *(Required)*: Determines service engineer assignment.
   - **Priority**: `Normal` (24h SLA), `High` (8h SLA), `Urgent` (4h SLA).
   - **Customer's Issue**: Description of breakdown in customer's own words.
3. Click **Log Complaint**.
   - The ticket is assigned ID `SC-xxxx` and auto-routed to the least-loaded service engineer covering that state and product category.

### Field Resolution Flow (Service Engineer)
1. **Schedule Visit**: Click **Schedule Visit** to pick visit date.
2. **Start Visit & GPS Check-in**:
   - On arrival at customer plant, click **Start Visit**.
   - The system captures an instantaneous GPS location snapshot (`latitude, longitude`) verifying physical arrival.
3. **Record Service Work & Diagnosis**:
   - Click **Service Work**.
   - Enter **Problem Cause** (root cause diagnosis).
   - Enter **Action Taken** (parts replaced, adjustments made).
   - Attach photo of serviced machine.
   - Click **Save Service Work**.
4. **Resolve Ticket**:
   - Click **Resolve Ticket**, provide final resolution summary notes, and click **Mark Resolved**.
   - Automatically triggers customer feedback request.
5. **Close Complaint**:
   - Management or assigned engineer clicks **Close Complaint** after customer confirmation.

---

## 10. Module 09: Customer Feedback & Voice

### Purpose
Monitors customer satisfaction scores (CSAT), gathers net promoter feedback across sales wins and service visits, and drives staff reward point incentives.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`, `support`.

### How to Open It
1. Click **08 Feedback** in the left sidebar navigation.

### Submitting Customer Feedback
1. Requests appear in `pending` status upon quotation won, service complaint resolved, or AMC completed.
2. Click **Record Feedback**.
3. Select customer **Rating** (1 to 5 Stars).
4. Enter customer **Comment** / testimonials.
5. Click **Save Feedback**.
   - Ratings of 4 or 5 stars automatically award **15 Reward Points** to the responsible sales or service employee.

---

## 11. Module 10: Notifications & Reminders

### Purpose
Unified notification inbox delivering real-time routing alerts, approaching deadline reminders, SLA escalation notices, and management approvals.

### Who Can Use It
All role tiers.

### How to Open It
1. Click **09 Notifications** in the left sidebar navigation (unread badge counter displays active unread alerts).

### Features
- **Categorized Badges**: Clear tags indicating notification category (`Lead Routed`, `Follow-up Due`, `Quotation Approval`, `Order Dispatched`, `Payment Due`, `SLA Breach Escalation`).
- **One-Click Jump**: Click any notification to navigate directly to the underlying lead, quotation, order, or complaint.
- **Mark as Read / Dismiss**: Mark notifications as read or dismiss them from the active list.

---

## 12. Module 11: State Panel (Control Center)

### Purpose
Dedicated regional command dashboard for State Heads, Branch Heads, and Sales Managers providing real-time visibility into unassigned leads, team workload, queue health, quotation pipelines, and regional revenue.

### Who Can Use It
`state_head`, `branch_head`, `sales_manager` (scoped strictly to user's assigned state/branch).

### How to Open It
1. Click **State Panel** (labeled *Branch Panel* or *Team Panel* depending on your tier) in the left sidebar navigation.

### Key Sections
- **Regional KPIs**: Unassigned Leads, Overdue Calls, Missed Callbacks, Active Pipeline.
- **Unassigned Leads Queue**: Immediate manual reassignment button to assign orphaned leads to available sales engineers.
- **Sales Overview Table**: Rep-by-rep metrics: Assigned, Contacted, Quotes, Orders, Conversion %, Overdue calls.
- **Employee Workload & Capacity Table**: Live capacity monitoring showing rep availability, preventing overburdening during auto-assignment.
- **+ Add Team Member**: Allows State Heads to directly onboard local sales engineers and service engineers into their territory.

---

## 13. Module 12: My Team

### Purpose
Operational team oversight for Sales Managers and Branch Heads to monitor direct reports, active tasks, conversion ratios, and overdue calls.

### Who Can Use It
`branch_head`, `sales_manager`.

### How to Open It
1. Click **My Team** in the left sidebar navigation.

---

## 14. Module 13: Dealers & Distributors (Channel Partners)

### Purpose
Manages commercial partnerships with external machinery dealers and regional distributors, tracking agreements, territory products, commission earnings, and attributed leads.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`.

### How to Open It
1. Click **Dealers** in the left sidebar navigation.

### Onboarding a Channel Partner
1. Click **+ Add Dealer**.
2. Complete partner details: Partner Name, Type (`Authorized Dealer` or `Regional Distributor`), Operating State, Contact Person, Phone, Email, GST Number, Commission Rate (%), Credit Limit (₹), Agreement Dates, and Authorized Products.
3. Assign a **Relationship Sales Rep** from Technopac.
4. Click **Save Partner**.

### Dealer 360° Partner Overview
Click on any dealer row to open **Dealer 360°**:
- **Partner Profile**: Commercial address, credit limit, commission percentage.
- **Leads Pipeline**: All customer leads originating from this dealer.
- **Orders & Quotations**: Attributed won orders and revenue generated.
- **Agreements & KYC**: Document upload portal for GST certificates, partnership deeds, and bank mandates.
- **Commission Calculations**: Automatically calculated commission earned versus balance payable.

---

## 15. Module 14: Digital Marketing Campaigns

### Purpose
Tracks digital marketing work plans across Google Ads, Social Media, IndiaMART promotions, SEO, and exhibitions, comparing ad spend directly against attributed CRM lead revenue and Return on Ad Spend (ROAS).

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`, `sub_marketer`.

### How to Open It
1. Click **Marketing** in the left sidebar navigation.

### Requesting a Campaign
1. Click **+ Request Campaign**.
2. Provide Campaign Title, Channel (`Google Ads`, `Social Media`, `Email`, `Trade Show`, etc.), Target Product, Target Audience, State, Requested Budget (₹), Expected Leads, and Dates.
3. Click **Submit Request**.
4. Management reviews and approves/rejects the campaign budget.
5. Marketing logs real expenditures via **Log Spend**, recording vendor invoice details.
6. The CRM automatically attributes incoming webhooks and enquiries tagged with matching UTM campaign parameters to calculate Cost Per Lead (CPL) and ROAS.

---

## 16. Module 15: Rewards & Leaderboard

### Purpose
Gamified performance incentive system recognizing sales conversions, prompt service completion, and positive customer feedback.

### Who Can Use It
All role tiers.

### Points Structure
- **Lead Won**: +20 Points
- **Service Completed**: +10 Points
- **Positive Customer Feedback (4-5 Stars)**: +15 Points
- **Management Spot Award**: Custom points awarded by Super Admin or Managers.

---

## 17. Module 16: Spare Parts Inventory & Requests

### Purpose
Tracks warehouse inventory of critical machinery components (belts, nozzles, heating elements, PLCs, seal jaws), reorder thresholds, and field spare parts requisitions linked to service visits.

### Who Can Use It
- Inventory Management: `super_admin`, `production`.
- Requisitions: `service_engineer`, `support`.

### How to Open It
1. Click **Spare Parts** in the left sidebar navigation.

### Requesting a Part from the Field
1. Click **+ Request Part**.
2. Select **Part** from the catalog, specify **Quantity**, link to active **Service Complaint / Visit**, and enter notes.
3. Click **Submit Request**.
4. Warehouse/Production reviews the request and clicks **Dispatch**. The system automatically decrements physical stock quantity.

---

## 18. Module 17: Attendance & Field Check-In

### Purpose
HR presence tracking recording daily staff check-ins, break durations, and check-outs with branch geofence boundary validation.

### Who Can Use It
All staff members.

### How to Open It
1. Click **Attendance** in the left sidebar navigation.

### Usage
- Users check in, start breaks, and check out directly via the presence selector in the left sidebar.
- The system checks device browser geolocation against branch coordinates (e.g., within configured 5 km geofence radius).

---

## 19. Module 18: Management Dashboards & Reports

### Purpose
Executive business intelligence suite delivering multidimensional analysis across 7 tabs, with date range, state, branch, product, and employee filtering, plus one-click CSV data exports.

### Who Can Use It
`super_admin`, `state_head`, `branch_head`, `sales_manager`, `accounts`, `sub_marketer`, `service_engineer`.

### 7 Comprehensive Report Tabs
1. **Executive Overview**: High-level corporate scorecard (Total Leads, Win Rate %, Total Revenue, Collections, Active Complaints, Open AMCs).
2. **Sales & Pipeline**: Funnel conversion stages, probability-weighted pipeline forecast, win rates by state and salesperson.
3. **Accounts & Revenue**: Invoiced revenue, collections, outstanding balance dues, and payment ledger breakdown.
4. **Service & Complaints**: SLA breach compliance, resolution times, failure analysis by product category, and engineer workload.
5. **AMC Lifecycle**: Contract active base, expiring agreements (30d), renewal conversion rates, and PM visit completion.
6. **Digital Marketing ROI**: Ad spend vs attributed revenue, Cost Per Lead (CPL), and Return on Ad Spend (ROAS) by marketing channel.
7. **Channel Partners**: Dealer performance rankings, attributed revenue, and earned partner commissions.

---

## 20. Module 19: User Access & Roles (Admin)

### Purpose
Enterprise user management portal for provisioning staff accounts, configuring 10 role tiers, assigning territory access scopes, and reviewing administrative audit logs.

### Who Can Use It
`super_admin`.

### Provisioning a User
1. Click **User Access** → **+ Add User**.
2. Enter Name, Email, Password, Role Tier, Access Scope (`all_india`, `state_wise`, `branch_wise`, `self_leads_only`), State, Assigned Cities, and Assigned Products.
3. Click **Save User**.

---

## 21. Module 20: Super Admin Panel

### Purpose
System-wide configuration portal for managing operating branch offices, SLA duration hours, reward point valuations, geofence radius, call assignment rules, and database hot backups.

### Who Can Use It
`super_admin`.

### Capabilities
- **SLA Hours Configuration**: Set SLA thresholds by lead source (e.g., Website: 4h, IndiaMART: 8h).
- **Service Complaint SLA**: Configure hours before backup engineer auto-escalation.
- **Call Assignment Rules**:
  - Max pending calls before a rep is skipped in auto-routing.
  - Max no-connect attempts before a lead is marked Lost.
  - Spacing days for *Not Interested* retries.
- **Branch Management**: Add operating branch states with latitude/longitude coordinates.
- **Database Backup**: Click **Create Backup Now** to generate a hot SQLite database snapshot.

---

## 22. Module 21: My Service Portal (Service Engineer)

### Purpose
Focused, distraction-free mobile-friendly portal dedicated to field service engineers, highlighting assigned breakdown tickets, today's PM visits, overdue visits, and spare part requests.

### Who Can Use It
`service_engineer`.

---

## 23. Module 22: Production / Technical Approval Queue

### Purpose
Manufacturing operations workstation for post-order technical reviews, 7-stage approval checklist validation, engineering freeze, and dispatch recording.

### Who Can Use It
`production`, `super_admin`, `state_head`, `sales_manager`.

---

## 24. Module 23: Accounts / Finance

### Purpose
Commercial ledger for tracking order payment terms, recording multi-tranche payments (advance, pre-dispatch, commissioning balance), and auditing payment methods and UTR references.

### Who Can Use It
`accounts`, `super_admin`, `state_head`, `branch_head`, `sales_manager`.
