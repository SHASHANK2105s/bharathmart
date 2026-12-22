# Technopac CRM — Complete Business Workflow Manual

**Version**: 1.0 (Production Release)  
**System Architecture**: Unbroken Industrial Machinery Lifecycle  
**Target Audience**: All Departments, Operations Managers, Process Auditors, and Customer Success Teams.

---

## Master Workflow Overview

Technopac CRM orchestrates the complete lifecycle of heavy packaging machinery projects across 17 unbroken sequential stages:

```mermaid
flowchart TD
    S01["1. Enquiry Ingestion\n(Multi-channel Capture)"] --> S02["2. Territory Routing\n(Category Specialist Assigned)"]
    S02 --> S03["3. Call Disposition\n(Contacted & SLA Met)"]
    S03 --> S04["4. Follow-up Action\n(Meeting / Plant Visit)"]
    S04 --> S05["5. Technical Data (5A)\n(Layout, Utilities, Spec)"]
    S05 --> S06["6. Quotation Drafting\n(Commercial Proposal)"]
    S06 --> S07["7. Management Approval\n(State Head / Admin Sign-off)"]
    S07 --> S08["8. Customer Response\n(Acceptance & PO Issued)"]
    S08 --> S09["9. Order Won Conversion\n(Auto ORD- Generation)"]
    S09 --> S10["10. Order Confirmation\n(Sales Management Handover)"]
    S10 --> S11["11. Technical Approval (6A)\n(7 Checkpoints & Freeze)"]
    S11 --> S12["12. Production & Testing\n(Fabrication & Dry Run)"]
    S12 --> S13["13. Carrier Dispatch\n(Crated Logistics)"]
    S13 --> S14["14. Installation & Commissioning\n(GPS Check-in & Sign-off)"]
    S14 --> S15["15. After Sales & Complaints\n(Breakdown Ticket Resolution)"]
    S15 --> S16["16. AMC Contract\n(Preventative Maintenance)"]
    S16 --> S17["17. Payment Settlement & BI\n(Ledger Reconciled & CSAT)"]
```

---

## Stage-by-Stage Operational Lifecycle

### Stage 01: Enquiry Ingestion
- **What Happens**: Prospective buyer reaches Technopac seeking industrial packaging equipment. Capture occurs via Web Form, Website Chatbot, WhatsApp webhook, Phone Call, IndiaMART, JustDial, Dealer, or Walk-in.
- **Responsible Department / Role**: External Webhook, Sub Marketer, Support Team, or Frontline Sales Engineer.
- **Prerequisites / Gates**: Customer Name, valid Phone number, Operating State, and Product category required. Phone deduplication automatically checks if lead was captured within prior 30 days.
- **System Processing**: System creates `leads` record (`ENQ-xxxx`) in `new` or `assigned` status.
- **Notifications**: Instant alert dispatched to lead owner or management queue.

---

### Stage 02: Category-Aware Territory Assignment
- **What Happens**: The enquiry is routed to the optimal Sales Engineer based on geography, municipality, and packaging machine specialization (e.g. *Auto Pouch Packing Machine* specialist in Bangalore).
- **Responsible Department / Role**: Automated Routing Algorithm (or manual assignment by State Head / Sales Manager).
- **Prerequisites / Gates**: Sales representative must be active, assigned to that state/city/product, and not exceeded maximum pending call capacity (`max_pending_calls`).
- **System Processing**: Sets `leads.owner_id`, stamps `assigned_at`, sets `status = 'assigned'`, and starts SLA countdown clock (e.g., 4.0 hours). Assignment history is permanently recorded in `assignment_history`.
- **Notifications**: `lead_routed` notification sent to assigned salesperson.

---

### Stage 03: Customer Contact & Call Disposition
- **What Happens**: The sales representative contacts the buyer by phone and logs the exact conversation outcome.
- **Responsible Department / Role**: Assigned Sales Engineer.
- **Prerequisites / Gates**: Rep must set status to `Active` in sidebar. Mandatory selection of structured disposition.
- **System Processing**:
  - If connected with interest: Rep selects `Quotation Requested` or `Interested — Follow Up`. Status updates to `contacted`.
  - If callback requested: Scheduled callback timestamp stored in `leads.callback_at`.
  - If no-connect (`RNR`, `Switched Off`, `Not Reachable`): Auto-rotates lead to fresh voice after configured retry attempts before closing as Lost.
- **Notifications**: Call logged to audit trail; callback alarm scheduled in notification queue.

---

### Stage 04: Follow-up Scheduling & Field Visits
- **What Happens**: In-depth sales qualification, factory visits, packaging sample evaluations, and customer meetings.
- **Responsible Department / Role**: Assigned Sales Engineer.
- **Prerequisites / Gates**: Associated with active Enquiry ID.
- **System Processing**: Tasks stored in `tasks` table with due dates. On-site field visits capture instantaneous device GPS coordinates.
- **Notifications**: `followup_due` alert fired 1 hour prior to deadline; `followup_overdue` sent if deadline lapses.

---

### Stage 05: Stage 5A Technical Data Collection
- **What Happens**: Detailed engineering requirements are compiled from the customer's plant before quotation pricing.
- **Responsible Department / Role**: Sales Engineer in collaboration with Customer Plant Engineer.
- **Prerequisites / Gates**: Enquiry must be active.
- **System Processing**: Data stored in `technical_data`:
  - Customer Requirement Form (pouch shape, film width, seal type, nitrogen flush).
  - Technical Input Data Sheet (production speed, packaging weight: 250g/500g/1kg).
  - Plant Layout drawings (clearance height, floor footprint bay dimensions).
  - Utility Requirements (415V 3-Phase power, 6 Bar compressed air, water chilling).
  - Product Sample Details (chilli, turmeric, grains sent for seal trial).
  - Capacity Throughput (e.g., 1200 kg/hr).
  - Budget and Delivery Timeline.
- **Notifications**: Technical requirements logged in audit trail and displayed automatically on quotation form.

---

### Stage 06: Quotation Creation
- **What Happens**: Formal commercial proposal drafted detailing machinery models, optional accessories, taxes, and validity.
- **Responsible Department / Role**: Sales Engineer.
- **Prerequisites / Gates**: Enquiry must be in `contacted` status with identified equipment scope.
- **System Processing**: Proposal created with sequential ID `QT-xxxx` in `draft` status. Stored in `quotations` table.
- **Notifications**: Draft logged to audit trail.

---

### Stage 07: Management Approval & Delivery
- **What Happens**: Proposal submitted for management pricing review, discount verification, and commercial sign-off.
- **Responsible Department / Role**: State Head or Super Admin.
- **Prerequisites / Gates**: State Head must cover lead territory.
- **System Processing**:
  - `POST /api/quotations/:id/submit-approval` moves status to `pending_approval`.
  - State Head clicks **Approve** (`PATCH /api/quotations/:id/approval`), changing status to `approved`.
  - Rep dispatches proposal via WhatsApp or Email (`POST /api/quotations/:id/send`), updating status to `sent`.
- **Notifications**: `quotation_approval_request` sent to State Head; dispatch logged to customer communication history.

---

### Stage 08: Customer Negotiation & Response
- **What Happens**: Customer reviews proposal, conducts commercial negotiations, and communicates final decision.
- **Responsible Department / Role**: Sales Engineer & Customer Procurement.
- **Prerequisites / Gates**: Quotation must be in `sent` or `approved` status.
- **System Processing**: Response recorded via `POST /api/quotations/:id/customer-response` as `Accepted`, `Revision Requested`, or `Rejected`.
- **Notifications**: Pre-expiry reminders sent at 7 days and 3 days before quote validity lapses.

---

### Stage 09: Quotation Won & Order Generation
- **What Happens**: Customer issues Purchase Order (PO); proposal marked won, automatically triggering order conversion.
- **Responsible Department / Role**: Sales Engineer / Sales Manager.
- **Prerequisites / Gates**: Customer response must be `Accepted`.
- **System Processing**: `POST /api/quotations/:id/win` executes atomic transaction:
  - Quotation status set to `won`.
  - Underlying lead status set to `won`.
  - Order generated in `orders` table with ID `ORD-xxxx`.
  - Initial order stage set to `Order Received`.
  - Customer feedback request scheduled in `feedback_requests`.
- **Notifications**: `order_received` notification sent to Production Lead and Sales Management.

---

### Stage 10: Order Confirmation & Commercial Handover
- **What Happens**: Sales Management verifies commercial terms, PO copy, and advance payment clearance.
- **Responsible Department / Role**: Sales Manager or State Head.
- **Prerequisites / Gates**: Order exists in `Order Received` stage.
- **System Processing**: `POST /api/orders/:id/confirm` stamps `confirmation_status = 'confirmed'`, `confirmed_by`, and `confirmed_at`.
- **Notifications**: `order_confirmed` alert sent to Lead Owner and Production Lead.

---

### Stage 11: Stage 6A Post-Order Technical Approval & Engineering Freeze
- **What Happens**: Production and engineering teams rigorously inspect design drawings and site readiness across 7 mandatory stages before metal cutting/fabrication begins.
- **Responsible Department / Role**: Production Lead / Engineering Manager.
- **Prerequisites / Gates**: Order must be confirmed. All 7 items must be approved or marked not required:
  1. `technical_questionnaire`
  2. `layout_approval`
  3. `drawing_approval`
  4. `machine_approval`
  5. `utility_confirmation`
  6. `customer_signoff`
  7. `engineering_freeze`
- **System Processing**: Approvals recorded in `order_approval_stages`. When Engineering Freeze is approved, the order is flagged `production_ready = true` and specifications are frozen.
- **Notifications**: Approval milestones audited; alerts sent upon freeze completion.

---

### Stage 12: Production Fabrication & Quality Testing
- **What Happens**: Machine framing, assembly, servo wiring, PLC programming, pneumatic piping, and factory dry runs.
- **Responsible Department / Role**: Production Team.
- **Prerequisites / Gates**: Order confirmed and 100% frozen in Stage 6A.
- **System Processing**: Order stage advances to `Production & Dispatch` (`PATCH /api/orders/:id`), setting `production_status = 'in_progress'`.
- **Notifications**: Stage transition logged in audit trail.

---

### Stage 13: Machinery Cration & Logistics Carrier Dispatch
- **What Happens**: Machinery undergoes final test trial, export crating, transport vehicle loading, and dispatch.
- **Responsible Department / Role**: Production Lead & Logistics Officer.
- **Prerequisites / Gates**: Production must be complete; pre-dispatch payment cleared by Accounts.
- **System Processing**: `PATCH /api/orders/:id/dispatch` records:
  - Carrier Name (e.g. `VRL Logistics Express`).
  - Waybill / Consignment Reference (e.g. `VRL-BLR-88910`).
  - Dispatch Date and Crating Notes.
  - Sets `dispatch_status = 'dispatched'`, `production_status = 'complete'`.
- **Notifications**: `order_dispatched` notification dispatched to Lead Owner and Accounts.

---

### Stage 14: On-site Installation, Commissioning & Customer Sign-off
- **What Happens**: Field service engineer arrives at customer factory, uncrates machine, performs erection, wiring, calibration, test batch trials, and secures signed customer acceptance.
- **Responsible Department / Role**: Assigned Service Engineer.
- **Prerequisites / Gates**: Machinery must be dispatched.
- **System Processing**:
  - Stage moves to `Installation`.
  - Engineer assigned via `POST /api/orders/:id/installation/assign`.
  - Appointment scheduled via `POST /api/orders/:id/installation`.
  - On arrival, engineer clicks **Start Visit** (`POST /api/orders/:id/installation/start`), recording one-time GPS snapshot coordinates.
  - Test batch executed; customer VP Operations signs off (`POST /api/orders/:id/installation/sign-off`).
  - Engineer uploads completion handover photo and notes (`POST /api/orders/:id/installation/complete`).
  - Order stage automatically transitions to `After Sales Service`.
- **Notifications**: `installation_assigned` and `installation_completed` alerts delivered.

---

### Stage 15: After Sales Service & Breakdown Complaints
- **What Happens**: Post-installation warranty support, operator guidance, emergency breakdown ticketing, and spare parts supply.
- **Responsible Department / Role**: Support Team & Territory Service Engineers.
- **Prerequisites / Gates**: Machine installed on customer site.
- **System Processing**:
  - Customer breakdown logged as `SC-xxxx` with priority (`Normal`, `High`, `Urgent`).
  - Auto-assigned to least-loaded category service engineer.
  - Engineer schedules visit, checks in with GPS snapshot, diagnoses fault, requests required spare parts, and records resolution.
  - Feedback request scheduled upon resolution.
- **Notifications**: `service_complaint_assigned`, `service_complaint_due`, and `service_complaint_sla_exhausted` escalations.

---

### Stage 16: Annual Maintenance Contract (AMC) Lifecycle
- **What Happens**: Transitioning customer to long-term preventative maintenance agreement upon warranty expiration.
- **Responsible Department / Role**: Support Team / Service Engineers / State Head.
- **Prerequisites / Gates**: Fulfilled Order record exists.
- **System Processing**:
  - `POST /api/amc` creates contract (`AMC-xxxx`) for 12 months with 4 quarterly PM visits (`SV-xxxx`).
  - Preventative maintenance visits appear automatically in Service Reminders calendar.
  - At 30 days and 15 days before expiration, AMC renewal calls are triggered.
- **Notifications**: `amc_renewal` reminders and `service_visit_overdue_escalation` notices.

---

### Stage 17: Financial Settlement, CSAT Feedback & BI Reporting
- **What Happens**: Multi-tranche payment ledger reconciliation, customer satisfaction feedback rating, staff incentive points, and executive reporting.
- **Responsible Department / Role**: Accounts Team, Executive Management, Super Admin.
- **Prerequisites / Gates**: Commercial order established.
- **System Processing**:
  - Accounts records 40% advance, 40% pre-dispatch, and 20% commissioning balance in `order_payments`.
  - Order payment status synchronizes to `paid`.
  - Customer submits 5-star CSAT review; system awards +20 points (deal won) and +15 points (positive review) to staff leaderboard.
  - Data flows into 7 Management Dashboard report tabs and CSV exports.
- **Notifications**: `payment_recorded` and `payment_escalation` alerts.
