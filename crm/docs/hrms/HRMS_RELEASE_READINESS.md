# HRMS Release Readiness

Date: 19 Oct 2026. Status: **built and tested; not released.** No deployment and no production data change has been made or authorised. HR policy values still need management confirmation before go-live.

## Module status

| Module | Status | Evidence |
| --- | --- | --- |
| H1 HR task lifecycle (assign, accept, progress, block, deadline change, review, reassign, cancel, history) | Implemented, tested | hrms-work-verification 44/44 |
| H2 Daily work log, review / return, pending work, carry-forward | Implemented, tested | hrms-work-verification 44/44 |
| H3 Portal screens: My Tasks, Daily Work Log, Pending Work, Team Work | Implemented, tested in a browser | hrms-work-browser 28/28 |
| H4 Attendance policy (shift, grace, required hours, weekly off, half day) and per-day summary (overtime, shortfall, absent, missing punch-out) | Implemented, tested; **values need HR decision** | hrms-policy-verification 24/24 |
| H5 Leave entitlements configurable | Implemented, tested; **values need HR decision**; leave types still fixed | hrms-policy-verification 24/24 |
| H6 Admin overview with drill-down; work-log / task / compliance / estimated-vs-actual reports with CSV | Implemented, tested | hrms-work-reports-verification 15/15 |
| H7 Task due / overdue reminders; daily-report reminder (off until HR switches it on) | Implemented, tested | hrms-work-reminders-verification 12/12 |
| H8 Tests for existing employees, leave, corrections | Done | hrms-core-verification 21/21 |

## Full regression (CRM + HRMS), isolated test databases only

127 suites: **120 passed first time**; 2 passed on rerun (landing-page-requests-browser 5/5 twice, standard-deal-browser 9/9 - timing flakes in existing browser suites); **5 fail only on the known CRM items awaiting decision** (docs/SALESMAN_PANEL_CHECKLIST.md P17-3): e2e-complete-lifecycle 3.12.4 (GST), installation-workflow (Sales Manager AMC permission), super-admin-comprehensive (expects 12 background workers; now **15** = the 14 before plus the new HR reminder worker), mnc-super-admin (pre-UI-1 source text), migration-backup-isolation (legacy shared marker). All 7 HRMS suites pass.

## Database changes (additive only)

Created at start-up with `CREATE TABLE IF NOT EXISTS`: `hrms_tasks`, `hrms_task_events`, `hrms_daily_reports`, `hrms_work_log_entries`, `hrms_work_log_events`, `hrms_reminder_log` (+ indexes). Settings rows in `app_settings` (`hrms_leave_policy`, `hrms_attendance_policy`, `hrms_work_policy`) only when HR saves them. No existing table or row is altered. Rollback: leave the tables unused, or drop them; remove the settings rows to return to the previous behaviour.

## Behaviour changes on deployment (none until HR acts)

- Leave balances: unchanged (built-in 18 / 12 / 15) until HR saves a leave policy.
- Lateness: unchanged (LATE_CUTOFF, default 09:45) until HR saves an attendance policy; afterwards shift start + grace.
- Daily report reminders: off until HR switches them on.
- New HRMS menu items: My Tasks, Daily Work Log, Pending Work, Attendance Summary (everyone); Team Work (managers / HR); HR Policies (Super Admin / HR Admin).
- HR task notifications also appear in the CRM notification list (shared table).

## Files

New: services/hrms-work.js, services/hrms-policy.js, routes/hrms-work.js, routes/hrms-policy.js, public/js/hrms-work-ui.js, public/css/hrms-work.css, six test suites, docs/hrms/*.
Changed: routes/hrms.js (mounts /work and /policy; HR notification types; LEAVE_POLICY reads the policy), routes/attendance.js (exports its net-duration function), services/hrms-geo.js (late cutoff from the policy), services/system-status.js and server.js (reminder worker every 15 min), public/hrms.html and public/js/hrms-app.js (menu, panes, loaders).

## Before go-live

1. Management decisions: shift / grace / hours / weekly off; leave entitlements; whether daily reports are required and the deadline; HR Executive role; departments list.
2. Backup the real database (`node scripts/daily-backup.js`), test the restore into an empty folder (`node scripts/restore-backup.js`), then start the server once so the new tables are created; confirm row counts of existing tables are unchanged.
3. Restart the running servers to load the new code (not done by me).
4. Mobile check on real phones (the browser test covers 390 px width only).
5. Do not run scripts/hrms-performance-verification.js, scripts/browser-uat-hrms-performance.js or scripts/audit_existing_hrms.js against the live database unless intended: they open the default database.

## Remaining work (prioritised)

1. Leave types and accrual / carry-forward as configuration (today: fixed types, yearly entitlements only).
2. Departments / designations as managed lists (today free text).
3. Recurring tasks and task templates; subtasks screen (API supports parent_task_id; no UI yet).
4. File attachments on tasks and work-log entries (existing secure upload module can be reused).
5. Email copies of HR notifications (in-app only today; email infrastructure exists but delivery is not verified here).
