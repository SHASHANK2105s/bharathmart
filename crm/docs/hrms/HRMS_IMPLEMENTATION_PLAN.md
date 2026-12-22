# HRMS Implementation Plan

Baseline: CRM checkpoint 600d146 (recovery point, not release sign-off). HRMS work lives in new files plus small, additive hooks, so the CRM code under P17 review is not disturbed.

## Principles

- Reuse: users table as the employee record, `canAccessEmployee` for scope, `audit()` for audit logs, the existing notifications table, the shared attendance table.
- New tables are additive (`CREATE TABLE IF NOT EXISTS`), no data rewrite. Applied at start-up like every other module.
- Policy values are settings with no invented defaults.
- Every module ships with an isolated automated suite (test/_bootstrap isolate:true). The full CRM + HRMS regression runs after integration.

## Modules and order

| Order | Module | Scope | Status |
| --- | --- | --- | --- |
| H1 | HR task lifecycle (G3) | Tables hrms_tasks, hrms_task_events. Create, assign (one or many), accept, start, progress, block, deadline-change request, submit for review, approve / request changes, cancel, reassign with reason; comments; overdue; scope and self-review rules | Planned first: the work log references tasks |
| H2 | Daily work log and pending work (G1, G2) | Tables hrms_daily_reports, hrms_work_log_entries, hrms_work_log_events. Multiple entries per day, drafts, submit, review / return, history; pending list (open tasks + unfinished entries), carry-forward with reason and revised date | |
| H3 | Employee portal screens for H1/H2 | "My Tasks", "Daily Work Log", "Pending Work" tabs in the HRMS portal; manager/admin "Task Management" and "Daily Work Reports" | |
| H4 | Attendance policy settings (G4) | Settings for shift start, grace, required hours, weekly off; derived late/overtime/shortfall shown only when configured | Values need management decision |
| H5 | Leave policy settings (G5) | Entitlements and types from settings; today's constants become the fallback until replaced (no behaviour change until configured) | Values need management decision |
| H6 | Admin dashboard and reports (G7, G8) | Task and work-log cards with drill-down; work-log, task, compliance, est.-vs-actual reports with CSV export using the same filters | |
| H7 | Notifications (G9) | In-app notifications for task assigned / reassigned / review / changes requested / blocked; daily-report reminder only when a deadline is configured | |
| H8 | Test debt (G10, G11) | Suites for employees, leave, corrections; isolate the unsafe HRMS scripts | |

## Per-module acceptance

A module is "done" only with: API + persistence + permission checks + audit + screen wired to the API + an automated suite covering happy path, validation, unauthorised and cross-employee access, and the full regression still green apart from the known, documented items.
