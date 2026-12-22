# Technopac CRM — Karnataka Branch Pilot Run UAT Checklist & Sign-Off Document

**Document Reference:** `TP-UAT-PILOT-KA-2026-V1`  
**Target Territory:** Karnataka State Branch (Bangalore Sales HQ & Peenya Manufacturing Facility)  
**Pilot Lead:** Rishitha K Murthy (Product Management / IT)  
**Authorized Stakeholders:** Karnataka State Head, Sales Manager, Lead Sales Engineer (Rajesh Kumar), Service Team Lead  
**Target System:** Technopac Industrial Packaging Machinery CRM (Node.js / Express / SQLite / PWA)

---

## Executive Summary & Pilot Scope

This User Acceptance Testing (UAT) document serves as the formal operational verification protocol for the 14-day frontline pilot run of Technopac CRM in Karnataka. The pilot evaluates end-to-end operational workflows from incoming multi-channel lead ingestion through automated routing, field sales visits, price approvals, production technical clearance, post-sale AMC servicing, and frontline field expense claims.

### Success Acceptance Criteria
1. **Zero Lead Drop:** 100% of website webhooks, IndiaMART enquiries, and manual walk-ins correctly route to active Karnataka staff based on product line and current availability status.
2. **Attendance & CTI Compliance:** Phone numbers are masked (`🔒 98••••••10`) and dialing disabled unless the agent has an active, verified attendance check-in.
3. **Price Integrity:** AI Quotations enforce Min–Max price guardrails with mandatory manager margin approval for below-floor discounts.
4. **Field Operations Accountability:** Daily Route Plan generates sequential itineraries; field expenses are submitted with receipts and verified by branch management.
5. **Service SLA Enforcement:** Service complaints trigger auto-escalation notifications if unacknowledged within SLA hours.

---

## Pre-Requisites & Environment Sanity

| Check | Item | Verification Command / Target | Expected Status | Result |
|---|---|---|---|---|
| **PR-01** | Node.js Runtime | `node -v` | `>= v18.0.0` (Recommended: v20 LTS or v24) | [ ] PASS |
| **PR-02** | Database Integrity | `node -e "require('./db')"` | Schema migrations applied, zero PRAGMA errors | [ ] PASS |
| **PR-03** | Port Availability | `PORT=4000` | No port conflicts (`node scripts/free-port.js`) | [ ] PASS |
| **PR-04** | Regional Accounts | SQLite `users` table | Rajesh Kumar (`rajesh@technopac.com`), Admin, State Head | [ ] PASS |
| **PR-05** | Branch Geofence | SQLite `branches` table | Karnataka (Lat: 12.9716, Lng: 77.5946, Radius: 5.0 km) | [ ] PASS |

---

## Phase 1: Authentication, Geofence Attendance & Break Routing

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-1.1** | Role-Based Sign In | 1. Navigate to `/`<br>2. Enter `rajesh@technopac.com` / `staff123`<br>3. Submit | Authenticated successfully; redirected to Sales Engineer Dashboard; sidebar customized for Tier 5. | | [ ] PASS |
| **TC-1.2** | Forced Password Reset | 1. Create temporary staff with `must_change_password=1`<br>2. Attempt login | Immediate lock on `/`; user redirected to mandatory 12+ character password change modal. | | [ ] PASS |
| **TC-1.3** | Geofenced Check-In | 1. Sales rep clicks `Check In`<br>2. Browser provides GPS (within 5km of Bangalore HQ) | Check-in recorded with timestamp; status shifts from `Not Checked In` to `Active`; within geofence verified. | | [ ] PASS |
| **TC-1.4** | Out-of-Fence Check-In | 1. Simulate check-in with GPS outside 5km | Check-in allowed for field flexibility, but flagged with warning badge `Outside (X km)` on manager audit. | | [ ] PASS |
| **TC-1.5** | Initiate Break Mode | 1. Active rep clicks `☕ Start Break`<br>2. Select `Tea Break (15 mins)` | Status changes to `On Break`; timer banner displays in sidebar; agent marked ineligible for new lead assignment. | | [ ] PASS |
| **TC-1.6** | Resume from Break | 1. Rep clicks `End Break` on sidebar card | Status immediately switches back to `Active`; agent re-enters available pool for incoming assignments. | | [ ] PASS |
| **TC-1.7** | Check-Out State | 1. Rep clicks `Check Out` at end of shift | Daily hours computed; break durations tallied; status returns to `Not Checked In`. | | [ ] PASS |

---

## Phase 2: Omnichannel Lead Ingestion & Webhook Validation

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-2.1** | Website Webhook Ingestion | Send `POST /api/webhook/lead` with Karnataka payload and valid `X-Webhook-Secret` | Lead created with source `Website / Forms`, state `Karnataka`, assigned automatically to available active rep. | | [ ] PASS |
| **TC-2.2** | Unauthorized Webhook | Send `POST /api/webhook/lead` with invalid secret | Request rejected with `401 Unauthorized`; security audit log logged. | | [ ] PASS |
| **TC-2.3** | IndiaMART Payload Parsing | Send simulated IndiaMART JSON payload | Contact details, requirement notes, and product interest correctly mapped into lead record. | | [ ] PASS |
| **TC-2.4** | Manual Lead Capture | Click `+ New Enquiry` on dashboard and fill all mandatory fields | Lead saved with sequential ID `ENQ-XXXX`; instant notification sent to assigned sales rep. | | [ ] PASS |
| **TC-2.5** | Duplicate Phone Handling | Create enquiry with existing customer phone number | CRM surfaces existing customer history badge and links to previous interactions without data loss. | | [ ] PASS |

---

## Phase 3: Lead Routing, Workload Balancing & Phone Masking

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-3.1** | Territory-Based Assignment | New lead arrives for `Karnataka` + `Auto Pouch Packing Machine` | Assigned strictly to active Karnataka Sales Engineer (Rajesh Kumar). | | [ ] PASS |
| **TC-3.2** | Offline / Break Bypass | Rep 1 is `On Break` or `Not Checked In`; Rep 2 is `Active` | Incoming lead bypasses Rep 1 and assigns to active Rep 2. | | [ ] PASS |
| **TC-3.3** | Fallback Unassigned Queue | All Karnataka reps offline / on break | Lead placed into Karnataka Unassigned Pool; alert dispatched to Karnataka Branch Head. | | [ ] PASS |
| **TC-3.4** | Workload Threshold Skip | Rep exceeds max pending calls threshold (e.g. 15) | Algorithm balances workload by assigning to next qualified rep with lowest pending queue. | | [ ] PASS |
| **TC-3.5** | Phone Masking Enforcement | Log in as sales rep while `Not Checked In` or `On Break` | Phone numbers masked (`🔒 98••••••10`); clicking phone button prompts check-in requirement. | | [ ] PASS |
| **TC-3.6** | Phone Unmasking on Check-In | Complete GPS check-in | Phone numbers unmasked (`📞 9845012345`); one-click calling enabled. | | [ ] PASS |

---

## Phase 4: Follow-up Scheduling, Call Dispositions & SLA Tracking

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-4.1** | First-Response SLA Timer | Create new enquiry assigned to rep | Dynamic SLA countdown begins (e.g. 2h for IndiaMART, 4h for Website). | | [ ] PASS |
| **TC-4.2** | Call Disposition: RNR | Log call attempt with outcome `RNR (Ring No Response)` | Call attempt count increments; follow-up scheduled; SLA timer adjusts. | | [ ] PASS |
| **TC-4.3** | Call Disposition: Interested | Log call with outcome `Interested — Follow Up` + date/time | Task added to rep's daily priority queue; reminder notification scheduled. | | [ ] PASS |
| **TC-4.4** | Max Attempt Auto-Close | Log 3 consecutive no-connect attempts | Lead status automatically moves to `Lost` with disposition `no_connect_exhausted`. | | [ ] PASS |
| **TC-4.5** | SLA Escalation Trigger | Allow lead SLA to expire without contact action | Escalation alert dispatched to Karnataka Sales Manager and State Head. | | [ ] PASS |

---

## Phase 5: Quotation Generation, Min-Max Pricing & Approval Hierarchy

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-5.1** | Generate Standard Quote | Select enquiry -> `Create Quotation` -> select standard specs | PDF generated with itemized pricing, tax breakdown, and Technopac terms. | | [ ] PASS |
| **TC-5.2** | Min-Max Price Validation | Enter quote price within approved product price band | Quote accepted as `draft`; ready for immediate transmission without special approval. | | [ ] PASS |
| **TC-5.3** | Below-Floor Margin Trigger | Enter quote price below standard minimum price band | System flags `Approval Required`; prevents sending to customer; routes to Sales Manager. | | [ ] PASS |
| **TC-5.4** | Management Approval Flow | Log in as Sales Manager / State Head -> Review Quote | Manager can review margin calculation and click `Approve` or `Reject` with justification. | | [ ] PASS |
| **TC-5.5** | Customer Acceptance | Customer accepts quotation -> click `Mark Won` | Lead advances to `Won`; Order record `ORD-XXXX` automatically created; quote locked. | | [ ] PASS |

---

## Phase 6: Field Operations, Daily Route Planning & Expense Claims

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-6.1** | Daily Route Plan View | Sales/Service rep opens `Field Expenses & Route Plan` -> `Route Plan` | Automatically aggregates today's customer visits, scheduled follow-ups, and AMC services into an ordered itinerary. | | [ ] PASS |
| **TC-6.2** | Manager Team Route View | Sales Manager selects a specific Karnataka rep from dropdown | Displays that rep's exact stops, customer locations, phone numbers, and day's itinerary. | | [ ] PASS |
| **TC-6.3** | Submit Expense Claim | Click `+ Submit Expense` -> select `Fuel`, ₹650, distance 35km, attach bill | Claim created with status `pending`; linked to route and lead; uploaded to `/uploads/expenses/`. | | [ ] PASS |
| **TC-6.4** | Amount Validation | Attempt to submit expense with negative or zero amount | Form validation blocks submission with clear error message. | | [ ] PASS |
| **TC-6.5** | Territorial Data Privacy | Sales rep views expenses list | Sees strictly their own submitted expenses; other reps' expenses are hidden. | | [ ] PASS |
| **TC-6.6** | Manager Claim Approval | Karnataka State Head reviews pending claim -> clicks `Approve` | Claim status changes to `approved`; approved_by and approved_at audit trail recorded. | | [ ] PASS |
| **TC-6.7** | Cross-Territory Rejection | State Head attempts to approve claim from Tamil Nadu | Backend returns `403 Forbidden`; cross-state approval strictly prevented. | | [ ] PASS |

---

## Phase 7: Post-Sale AMC, Installation & Service Ticket SLA

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-7.1** | AMC Auto-Generation | Mark machine order as `Installed` | AMC contract created with 4 quarterly scheduled service visits (`SV-XXXX`). | | [ ] PASS |
| **TC-7.2** | Log Service Complaint | Customer calls with machine breakdown -> click `+ New Service Complaint` | Ticket logged with priority `urgent`; assigned to Karnataka Service Engineer. | | [ ] PASS |
| **TC-7.3** | Field Service Diagnosis | Service engineer records GPS, attaches photo proof, and enters root cause | Service ticket updated; customer notified; visit marked `completed`. | | [ ] PASS |
| **TC-7.4** | Spare Parts Request | Service engineer requests replacement sensor SKU | Spare request routed to Production/Inventory; stock level checked; dispatched. | | [ ] PASS |
| **TC-7.5** | Customer Feedback Survey | Post-service completion survey sent via WhatsApp/SMS | Customer rates 1-5 stars; feedback aggregated into Karnataka Service CSAT KPI. | | [ ] PASS |

---

## Phase 8: Reports, Audit Logs & Data Export

| Test ID | Test Scenario | Step-by-Step Execution | Expected Behavior | Actual Result | Status |
|---|---|---|---|---|---|
| **TC-8.1** | Branch Reports Dashboard | Sales Manager opens `Reports` tab | Real-time charts render Karnataka lead funnel, conversion rate, and revenue pipeline. | | [ ] PASS |
| **TC-8.2** | Role-Scoped Export | State Head downloads `Leads (CSV)` | Export contains only Karnataka branch records; other states excluded. | | [ ] PASS |
| **TC-8.3** | Immutable Audit Trail | Super Admin inspects `Recent Admin Activity` | Detailed audit records with timestamps for every lead assignment, quote approval, and expense decision. | | [ ] PASS |
| **TC-8.4** | Database Backup | Click `Create Backup Now` | Point-in-time `.sqlite` snapshot saved to backups folder with verified file size. | | [ ] PASS |

---

## Pilot Sign-Off & Acceptance Matrix

| Role | Stakeholder Name | Signature / Digital Approval | Date | Pilot Decision (Go / No-Go) |
|---|---|---|---|---|
| **Product Manager (IT)** | Rishitha K Murthy | ____________________ | ____/____/2026 | [ ] GO &nbsp; [ ] REVISE |
| **Karnataka State Head** | ____________________ | ____________________ | ____/____/2026 | [ ] GO &nbsp; [ ] REVISE |
| **Karnataka Sales Manager**| QA Sales Manager | ____________________ | ____/____/2026 | [ ] GO &nbsp; [ ] REVISE |
| **Frontline Lead (Sales)** | Rajesh Kumar | ____________________ | ____/____/2026 | [ ] GO &nbsp; [ ] REVISE |
| **Super Administrator** | Technopac Super Admin | ____________________ | ____/____/2026 | [ ] GO &nbsp; [ ] REVISE |

---

## Issue Escalation Protocol During Pilot

If a frontline salesperson or service engineer discovers an issue or unexpected behavior during the pilot:
1. **Critical (P0 - Blocker):** System down, phone numbers cannot be dialed, lead routing halted -> Immediate rollback or hotfix within 2 hours. Notify IT Lead immediately.
2. **High (P1 - Major):** Expense submission fails, quotation calculation discrepancy -> Workaround provided within 4 hours; patch deployed within 24 hours.
3. **Medium (P2 - Minor):** UI layout glitch, filter reset issue -> Logged in `DAILY_TRACKER.md` and included in daily sprint build.


