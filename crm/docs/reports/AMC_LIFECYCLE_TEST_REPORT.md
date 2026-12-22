# Technopac CRM - AMC Lifecycle Verification Report

## Environment

- Node version: v24.18.0
- Database: isolated temporary SQLite
- Temporary database path: C:\Users\91944\AppData\Local\Temp\technopac-amc-lifecycle-AUTOMATED_AMC_LIFECYCLE_1790225924913_3932.db
- Timestamp: 2026-09-24T04:58:46.062Z

## Architectural Reuse (No Duplicate Systems)

- **AMC Entity**: Reused existing `amc` table for contract lifecycle, renewal chaining (`renewed_from_id`), and document storage.
- **Service Visits Table**: Reused existing `service_visits` table additively with fields for check-in timestamp (`visit_started_at`), check-out timestamp (`check_out_at`), one-time GPS coordinates (`gps_lat`, `gps_lng`), root cause (`problem_cause`), action taken (`action_taken`), service notes (`service_work_notes`), and machine condition (`machine_condition`).
- **Engineer Routing**: Reused existing state/product specialist routing (`stateServiceStaffIds`, `pickLeastLoadedStaff`) for auto-assignment and overdue backup handoffs.
- **Spare Parts Integration**: Reused existing `spare_part_requests` table with `service_visit_id`, warehouse dispatch, and stock deduction. Spares are verified as completely optional.
- **Customer Feedback & Rewards**: Reused existing `feedback_requests` and `reward_points` system. Completing an AMC visit requests feedback, and 5-star feedback awards 15 reward points to the visit engineer.
- **Renewal Reminders & Expiry**: Reused existing `amc_renewal_reminders` threshold schedule and added `runAmcExpirySweep()` for idempotent expiry transitions and alerts.
- **Audit & Notifications**: Reused existing `audit_logs` and `notifications` systems across every AMC and visit lifecycle event.

## GPS Tracking Classification

- **One-Time Location Snapshot**: GPS handling captures point-in-time coordinates (`gps_lat`, `gps_lng`) during engineer check-in or visit resolution.
- **Coordinate Validation**: Validates latitude (-90 to +90) and longitude (-180 to +180).
- **Limitations**: Live continuous background tracking is **NOT** implemented or claimed.

## Lifecycle Progression Verified

1. **AMC Creation & Activation**: Created against won order, unique ID (`AMC-0001`), `active` initial status, audit log, and owner notification.
2. **Duplicate Prevention**: Re-creating root AMC for same order rejected with 409 conflict.
3. **Engineer Assignment**: Auto-assigned to least-loaded specialist in customer state; manual reassignment validates service engineer tier and same-state scope.
4. **Visit Generation & Scheduling**: 4 quarterly visits generated per year with scheduled calendar dates.
5. **Visit Rescheduling**: Updates scheduled date, appends previous date to `history`, creates follow-up task, and audits event.
6. **Security & Permissions**: Cross-state and unassigned engineers receive 403; sales engineers cannot start/complete service visits (403); unauthenticated requests receive 401.
7. **Visit Start / Check-in (GPS Snapshot)**: One-time location snapshot captured with range validation; idempotent on repeat calls.
8. **Service Work Recording**: Persisted root cause, action taken, machine condition, notes, and check-out timestamp.
9. **Optional Spare Parts**: Spare part request linked to visit, approved/dispatched by warehouse, decrementing inventory; visit completes normally with or without spares.
10. **Visit Completion & Idempotency**: Transitions visit to `completed`, requests customer feedback, awards reward points to engineer; repeat completion returns 200 idempotent flag.
11. **Customer Feedback**: Pending feedback request generated; 5-star customer feedback submitted, recorded, and reward points awarded.
12. **Renewal Reminders**: Scheduled sweep logs 30/15/7/3/1-day reminders idempotently, skipping renewed and expired contracts.
13. **AMC Expiry & Alerting**: Scheduled expiry sweep transitions past-due active contract to `expired`, audits event, and sends notification.
14. **Operation Gating on Expired AMC**: Routine visit operations on expired contract rejected with 409.
15. **AMC Renewal**: Expired/expiring AMC successfully renewed (`AMC-0002`), chained via `renewed_from_id`, old contract marked `renewed`, fresh visit schedule generated.
16. **Renewal Duplicate Prevention**: Re-renewing an already renewed contract rejected with 409.
17. **Contract History Timeline**: `GET /api/amc/:id/history` reconstructs complete chronological trail (metadata, renewal links, visits with GPS snapshots, spares dispatched, feedback ratings, documents, and audit trail).

## Test Results Summary

- Total Tests: 78
- Passed: 78
- Failed: 0
- Status: ALL TESTS PASSED

| Test Name | Result | Details |
|---|---|---|
| Unauthenticated AMC list returns 401 | PASS | 401 |
| AMC creation returns 201 | PASS | 201/AMC-0001 |
| AMC unique identifier format | PASS | AMC-0001 |
| AMC initial status is active | PASS | active |
| AMC links to correct order and customer | PASS | ORD-0001/ENQ-0001 |
| Start and expiry dates persisted | PASS | start=1785024000000, expiry=1816560000000 |
| AMC creation audit log recorded | PASS | amc_created |
| AMC creation notification recorded for lead owner | PASS | AMC contract created: AMC-0001 |
| Duplicate AMC creation for same order rejected with 409 | PASS | 409 |
| 4 quarterly visits generated for 1 year | PASS | 4 |
| Initial visit status is upcoming | PASS | upcoming |
| First visit auto-assigned to Karnataka Processing specialist | PASS | owner=7 |
| First visit notification recorded for assigned engineer | PASS | New service visit assigned: SV-0001 |
| Cross-state engineer reassignment rejected with 400 | PASS | 400 |
| Non-service engineer reassignment rejected with 400 | PASS | 400 |
| Manual reassignment to eligible engineer returns 200 | PASS | 200/8 |
| Reassignment audit log recorded with previous owner | PASS | from 7 to 8 |
| Cross-state engineer denied visit start with 403 | PASS | 403 |
| Unassigned engineer denied visit start with 403 | PASS | 403 |
| Sales engineer denied visit start with 403 | PASS | 403 |
| Visit rescheduling returns 200 | PASS | 200/rescheduled |
| Scheduled date updated | PASS | 2026-09-20 |
| Reschedule history preserved in JSON array | PASS | 1 entries (2026-10-26) |
| Visit reschedule audit event recorded | PASS | service_visit_rescheduled |
| Invalid latitude (>90) rejected with 400 | PASS | 400 |
| Invalid longitude (>180) rejected with 400 | PASS | 400 |
| Engineer check-in returns 200 and sets in_progress | PASS | 200/in_progress |
| One-time GPS snapshot coordinates persisted | PASS | 12.9716, 77.5946 |
| Visit start timestamp recorded | PASS | 1790225925975 |
| Repeat check-in is idempotent | PASS | 200/true |
| Visit start audit recorded with GPS snapshot | PASS | service_visit_started |
| Service work recording returns 200 | PASS | 200 |
| Problem cause persisted | PASS | Guide rail lubricant dried out leading to minor friction vibration |
| Action taken persisted | PASS | Cleaned linear bearings, applied high-viscosity synthetic grease, adjusted drive tension |
| Machine condition persisted | PASS | optimal |
| Service check-out timestamp recorded | PASS | 1790225925986 |
| Service work audit event recorded | PASS | service_visit_service_work_recorded |
| Spare part request created against service visit | PASS | 201/SV-0001 |
| Warehouse dispatches spare part request | PASS | 200/dispatched |
| Spare part stock decremented from 20 to 19 | PASS | 19 |
| Visit completion returns 200 and status completed | PASS | 200/completed |
| Visit status updated to completed in database | PASS | completed |
| Repeated visit completion is idempotent | PASS | 200/true |
| Visit completion audit recorded | PASS | service_visit_completed |
| Feedback request generated in pending status for service visit | PASS | pending |
| Customer feedback submission returns 200 | PASS | 200/submitted |
| Points awarded to engineer for 5-star positive feedback | PASS | 15 pts |
| Second visit starts without spares | PASS | 200 |
| Second visit completes normally without requiring spare parts | PASS | 200/completed |
| Renewal reminder sweep identifies contract nearing expiry | PASS | 1 logged |
| Reminder threshold recorded in database | PASS | 7_day |
| Renewal reminder sweep is idempotent (no duplicates) | PASS | 0 |
| AMC expiry sweep transitions contract to expired | PASS | 1 marked expired |
| AMC status updated to expired in database | PASS | expired |
| AMC expiry audit event recorded | PASS | amc_expired |
| AMC expiry notification recorded for lead owner | PASS | AMC contract expired: AMC-0001 |
| Repeat expiry sweep is idempotent | PASS | 0 |
| Starting visit on expired AMC rejected with 409 | PASS | 409 |
| Rescheduling visit on expired AMC rejected with 409 | PASS | 409 |
| AMC renewal from expired contract returns 201 | PASS | 201/AMC-0002 |
| Original AMC contract status marked as renewed | PASS | renewed |
| New renewed AMC status initialized as active | PASS | active |
| New renewed AMC preserves contract chain via renewed_from_id | PASS | AMC-0001 |
| AMC renewal audit event recorded | PASS | amc_renewed |
| AMC renewal notification recorded for salesperson | PASS | AMC renewed: AMC-0002 |
| Re-renewing already renewed contract rejected with 409 | PASS | 409 |
| Renewed AMC receives no further reminders for old contract | PASS | 1 |
| Contract history returns 200 | PASS | 200 |
| History includes original AMC contract details | PASS | AMC-0001 |
| History preserves renewal link to renewed contract | PASS | AMC-0002 |
| History includes all generated visits with details | PASS | 4 |
| History includes visit check-in GPS coordinates snapshot | PASS | 12.9716 |
| History includes service work problem cause and action taken | PASS | Guide rail lubricant dried out leading to minor friction vibration |
| History includes spare parts dispatched | PASS | 1 |
| History includes customer feedback rating | PASS | 5 stars |
| History includes audit events across lifecycle | PASS | 10 audits |
| History includes sorted chronological timeline | PASS | 6 events |
| Cross-state engineer denied AMC history access with 403 | PASS | 403 |
