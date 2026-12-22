# Technopac CRM - Installation Workflow Verification Report

## Environment

- Node version: v24.18.0
- Database: isolated temporary SQLite
- Temporary database path: C:\Users\91944\AppData\Local\Temp\technopac-install-AUTOMATED_INSTALL_1790767188619_13440.db
- Timestamp: 2026-09-30T11:19:50.815Z

## Architectural Inspection & Existing Functionality Reused

The installation workflow implementation directly reuses and extends the core architecture without creating duplicate systems:
- Reused existing `orders` table, extending it additively with `installation_reschedule_history`, `installation_customer_signoff_name`, and `installation_customer_signoff_notes`.
- Reused existing Service Engineer access and scoping controls (`access_scope: self_leads_only` mapped to `installation_engineer_id`).
- Reused existing state/product service staff discovery (`stateServiceStaffIds` and `pickLeastLoadedStaff`).
- Reused existing audit logging (`audit_logs`) and internal notifications (`notifications`).
- Reused existing sequential order lifecycle progression (`Order Received` → `Production & Dispatch` → `Installation` → `After Sales Service` → `Installed`).
- Reused existing AMC creation (`routes/amc.js`) upon reaching after-sales.

## GPS Tracking Nature (Inspection & Verification)

- **One-Time Location Snapshot**: GPS handling in Technopac CRM captures point-in-time coordinates (`gps_lat` and `gps_lng` floating-point numbers) at the specific event of visit start / check-in.
- **Not Continuous / Live Tracking**: The system does not maintain or claim background or real-time geolocation tracking.

## Workflow Stages Verified

1. **Pre-Dispatch Gates**: Scheduling or assigning installation before dispatch is strictly blocked (409 Conflict).
2. **Dispatch Recording**: Production completes and records dispatch details with carrier, reference, and notes.
3. **Installation Assignment**: Auto-assignment to least-loaded Service Engineer for matching state & product line. Manual assignment validates active `service_engineer` role and state/product compatibility. Rejects cross-state and non-service-engineer assignments.
4. **Scheduling & Rescheduling**: Date/time is persisted. Rescheduling preserves previous schedule history (`installation_reschedule_history`) with reason, timestamp, and user, accompanied by an audit event.
5. **Engineer Scoping & Permissions**: Scoped service engineers only see installations assigned to them. Cross-state and unauthorized engineer access is forbidden (403 Forbidden).
6. **Engineer Visit & Start**: Captures one-time snapshot GPS coordinates (`gps_lat`, `gps_lng`), sets status to `in_progress`, and records audit. Start is idempotent.
7. **Installation Progress**: Transition to `ready_for_signoff` with engineer remarks. Invalid state jumps are rejected.
8. **Customer Sign-off**: Customer name, remarks, and timestamp are captured. Sign-off is idempotent.
9. **Installation Completion**: Enforces prerequisite visit and customer sign-off. Idempotent on repeat. Auto-advances order stage to `After Sales Service`.
10. **After-Sales Transition**: After-sales handoff enables AMC contract creation and sequential transition to `Installed` and final order completion.

## Verification Results

| Test | Expected | Actual | Result |
|---|---|---|---|
| Quotation conversion creates order | 200 | 200 | PASS |
| Installation cannot be scheduled before dispatch | 409 | 409 | PASS |
| Installation cannot be assigned before dispatch | 409 | 409 | PASS |
| Dispatch recorded successfully | dispatched | 200/dispatched | PASS |
| Cross-state engineer assignment rejected | 400 | 400 | PASS |
| Non-service engineer assignment rejected | 400 | 400 | PASS |
| Installation engineer auto-assignment works | 7 | 200/7 | PASS |
| Manual assignment to eligible engineer works | 8 | 200/8 | PASS |
| Assignment audit log recorded | >=2 | 2 | PASS |
| Assignment notification recorded | >=1 | 1 | PASS |
| Installation date/time is persisted | 1789171200000 | 200/1789171200000 | PASS |
| Rescheduling is supported with history | 1 history entry | 1 entry, reason=Customer site floor preparation delayed | PASS |
| Rescheduling audit event recorded | 1 | 1 | PASS |
| Cross-state engineer cannot access installation order | 403 | 403 | PASS |
| Unassigned engineer cannot access installation order | 403 | 403 | PASS |
| Assigned engineer can access permitted installation | ORD-0001 | 200/ORD-0001 | PASS |
| Engineer portal summary includes open installation | order in open_installations | 200/1 | PASS |
| Cannot complete installation before starting visit | 409 | 409 | PASS |
| Cannot sign off before starting visit | 409 | 409 | PASS |
| Engineer visit start captures one-time GPS coordinates | in_progress with GPS | 200/in_progress/lat=12.9716 | PASS |
| Duplicate installation start is idempotent | already_started=true | 200/true | PASS |
| Visit start audit log recorded | 1 | 1 | PASS |
| Invalid progress status rejected | 400 | 400 | PASS |
| Installation progress updated to ready_for_signoff with notes | ready_for_signoff | 200/ready_for_signoff | PASS |
| Customer sign-off recorded | signed off | 200/Ramesh Patel (Factory Head) | PASS |
| Customer sign-off is idempotent | already_signed_off=true | 200/true | PASS |
| Customer sign-off audit log recorded | 1 | 1 | PASS |
| Installation completion transitions stage to After Sales Service | After Sales Service | 200/completed/stage=After Sales Service | PASS |
| Installation notes and photo preserved | notes & photo preserved | uploads/installations/ORD-0001/handover.jpg | PASS |
| Installation duplicate completion is idempotent | already_completed=true | 200/true | PASS |
| Installation completion audit count is exactly 1 | 1 | 1 | PASS |
| Installation completion notification recorded for owner | 1 | 1 | PASS |
| After-sales AMC contract created against installed order | AMC contract created | 201/AMC-0001 | PASS |
| Order advances to final Installed stage | Installed | 200/Installed | PASS |
| Order completion succeeds | completed | 200/completed | PASS |
| All lifecycle milestones and creator/engineer data preserved | all timestamps and ids intact | intact | PASS |

## Summary Counts

- Total Tests: 36
- Passed: 36
- Failed: 0
- Skipped: 0
- Blocked: 0

## Final Status: PASS

## Implemented and Tested

- Pre-dispatch installation schedule and assignment prevention (409).
- Service engineer auto-assignment via workload and state/product matching.
- Manual assignment validation (rejecting invalid tier or cross-state mismatch with 400).
- Installation date/time persistence and rescheduling with full history and audit.
- Scoped engineer access (assigned engineer sees order; outsider engineer receives 403).
- Engineer visit start with one-time GPS coordinate capture and idempotency.
- Progress status transition validation (`in_progress` → `ready_for_signoff`).
- Customer sign-off recording, signoff metadata preservation, and idempotency.
- Completion sequence validation (requires dispatch, schedule, visit, sign-off).
- Idempotent completion handling returning `already_completed: true` without duplicate audits/notifications.
- Lifecycle progression from `Installation` to `After Sales Service` to `Installed`.
- Compatibility with after-sales AMC contract creation.
- Audit logs and internal notification events across all installation milestones.

## Existing Functionality Reused and Tested

- Quotation win to Order creation.
- Technical 6A approvals and Engineering Freeze.
- Order confirmation and production dispatch workflow.
- Scoped management visibility and role-based permissions.
- After-sales AMC contract generation from won orders.

## Limitations / Not Implemented

- Continuous / live real-time GPS tracking is not implemented; system captures point-in-time coordinates upon visit check-in as designed.
- External SMS/WhatsApp customer signature gateway is not invoked in automated tests; customer sign-off is captured via verified internal API.