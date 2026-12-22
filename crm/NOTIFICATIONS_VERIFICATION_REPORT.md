# Technopac CRM: Notifications, Reminders & Escalations Verification Report

**Run Timestamp**: 2026-09-30T11:20:08.361Z
**Total Tests**: 57
**Passed**: 57
**Failed**: 0

| # | Test Name | Status | Expected | Actual |
|---|---|---|---|---|
| 1 | 1.1 Create Lead with Owner | PASS | `201` | `201` |
| 2 | 1.2 New Enquiry notification to assigned owner | PASS | `true` | `true` |
| 3 | 1.3 lead_not_responded 3d rung created | PASS | `true` | `true` |
| 4 | 1.4 lead_not_responded 7d rung created | PASS | `true` | `true` |
| 5 | 1.5 lead_not_responded 14d rung created | PASS | `true` | `true` |
| 6 | 1.6 lead_escalation dispatched to sales manager | PASS | `true` | `true` |
| 7 | 1.7 lead_escalation dispatched to state head | PASS | `true` | `true` |
| 8 | 1.8 SLA breach notifies previous owner | PASS | `true` | `true` |
| 9 | 1.9 SLA breach assigns and notifies new owner | PASS | `true` | `true` |
| 10 | 1.10 SLA breach escalates to Manager / State Head | PASS | `true` | `true` |
| 11 | 1.11 SLA breach with no backup triggers lead_sla_exhausted escalation | PASS | `true` | `true` |
| 12 | 2.1 Follow-up task created | PASS | `201` | `201` |
| 13 | 2.2 followup_due reminder within 1h threshold | PASS | `true` | `true` |
| 14 | 2.3 followup_overdue notification on overdue task | PASS | `true` | `true` |
| 15 | 3.1 Create Quotation | PASS | `201` | `201` |
| 16 | 3.2 Submit Quotation for Approval | PASS | `200` | `200` |
| 17 | 3.3 State Head notified of quotation approval request | PASS | `true` | `true` |
| 18 | 3.4 Approve Quotation | PASS | `200` | `200` |
| 19 | 3.5 Send Quotation | PASS | `201` | `201` |
| 20 | 3.6 quotation_pre_expiry reminder generated | PASS | `true` | `true` |
| 21 | 3.7 quotation_unresponded_escalation dispatched to manager | PASS | `true` | `true` |
| 22 | 3.8 Quotation marked expired by sweep | PASS | `expired` | `expired` |
| 23 | 3.9 quotation_expiry finder successfully finds expired quotation | PASS | `true` | `true` |
| 24 | 4.1 Quotation marked won and order created | PASS | `200` | `200` |
| 25 | 4.2 Production officer received order_received notification | PASS | `true` | `true` |
| 26 | 4.3 Sales Manager received order_received notification | PASS | `true` | `true` |
| 27 | 4.4 Assign installation engineer | PASS | `200` | `200` |
| 28 | 4.5 Installation engineer received assignment notification | PASS | `true` | `true` |
| 29 | 4.6 Schedule installation date | PASS | `200` | `200` |
| 30 | 4.7 installation_due reminder generated for approaching installation | PASS | `true` | `true` |
| 31 | 5.1 Record payment on order | PASS | `201` | `201` |
| 32 | 5.2 Sales rep notified of recorded payment | PASS | `true` | `true` |
| 33 | 5.3 Overdue payment escalation dispatched to Accounts Officer | PASS | `true` | `true` |
| 34 | 6.1 Create Service Complaint | PASS | `201` | `201` |
| 35 | 6.2 Engineer notified of complaint assignment | PASS | `true` | `true` |
| 36 | 6.3 Schedule complaint visit | PASS | `200` | `200` |
| 37 | 6.4 service_complaint_due reminder generated | PASS | `true` | `true` |
| 38 | 6.5 Complaint SLA exhaustion escalates to Support Lead & State Head | PASS | `true` | `true` |
| 39 | 7.1 Create AMC contract | PASS | `201` | `201` |
| 40 | 7.2 amc_renewal 15d reminder generated | PASS | `true` | `true` |
| 41 | 7.3 Overdue service visit reassigned to backup engineer | PASS | `11` | `11` |
| 42 | 7.4 service_visit_overdue_escalation dispatched to State Head | PASS | `true` | `true` |
| 43 | 8.1 Create Dealer in pending_approval status | PASS | `201` | `201` |
| 44 | 8.2 Approve Dealer | PASS | `200` | `200` |
| 45 | 8.3 Suspend Dealer | PASS | `200` | `200` |
| 46 | 8.4 Reactivate Dealer | PASS | `200` | `200` |
| 47 | 8.5 dealer_activated notification sent to assigned rep | PASS | `true` | `true` |
| 48 | 8.6 Assign sales rep to dealer | PASS | `200` | `200` |
| 49 | 8.7 dealer_rep_assigned notification sent to newly assigned rep | PASS | `true` | `true` |
| 50 | 8.8 Create Marketing Campaign | PASS | `201` | `201` |
| 51 | 8.9 State Head notified of marketing campaign approval request | PASS | `true` | `true` |
| 52 | 9.1 Reminder sweep idempotency (zero duplicates) | PASS | `78` | `78` |
| 53 | 9.2 Sales rep sees only own notifications (no data leak) | PASS | `true` | `true` |
| 54 | 9.3 Super admin sees full company-wide notifications | PASS | `true` | `true` |
| 55 | 9.4 PATCH /:id/read advances status | PASS | `true` | `read` |
| 56 | 9.5 PATCH /:id/reply advances status to replied | PASS | `true` | `replied` |
| 57 | 9.6 Unauthorized user blocked from updating foreign notification (403) | PASS | `403` | `403` |
