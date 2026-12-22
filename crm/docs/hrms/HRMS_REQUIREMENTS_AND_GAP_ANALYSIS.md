# HRMS Requirements and Gap Analysis

Date: 19 Oct 2026. Branch: snapshot/2026-10-17-salesman-panel (CRM baseline secured at 600d146).
Method: read-only trace of routes, services, tables, the HRMS portal (public/hrms.html, public/js/hrms-app.js) and tests. Nothing was run against the real database.

Status key: **Verified** (implemented and covered by an automated test) · **Implemented, untested** (code traced end to end, no automated test) · **Partial** · **UI only** · **Missing** · **Broken/insecure** · **Needs decision** (business policy or external service).

## 1. What exists today

| Area | Where | Status | Evidence / notes |
| --- | --- | --- | --- |
| Separate HRMS portal | public/hrms.html (15.7k lines), public/js/hrms-app.js (12.2k), routes/hrms.js (9.2k, ~100 endpoints under /api/hrms) | Implemented | Tabs: dashboard, attendance, leaves, employees, payslips, performance, targets, training, rewards, expenses, visits, notifications, company, reports, profile |
| Login, sessions, MFA, password hashing | middleware/auth.js, routes/auth.js (shared with CRM) | Verified (CRM suites) | Not changed by HRMS work (standing rule) |
| Permission model | routes/hrms.js `isManagerOrAdmin`, `isSuperAdmin` (also true for hr_admin), `canAccessEmployee` (self / HR admin / team via manager_id / branch / state), `requireTier` | Implemented, partly tested | One shared model with the CRM tiers. Reused, not replaced |
| Employees | /api/hrms/employees (list, get, create, update) | Implemented, untested | Create only by Super Admin / HR Admin; unique email and employee code (409); bcrypt; must_change_password; activate/deactivate; audit `create_employee` |
| Attendance punch in/out, breaks | routes/attendance.js /check-in /check-out /break-start /break-end /today /history /monthly-summary (shared with CRM) | Verified (CRM suites, employee-break-routing) | Server timestamps, Asia/Kolkata, selfie + GPS, flagged review status |
| Late arrival | services/hrms-geo.js `isLateInKolkata` | Partial | One global cutoff from env `LATE_CUTOFF` (default 09:45). No shifts, grace period, weekly off, required hours |
| Attendance corrections | /api/hrms/attendance/correction(s), /correction/:id/decide | Implemented, untested | Table attendance_corrections |
| Attendance exceptions | /api/hrms/attendance/exceptions, /:id/decide | Implemented, untested | |
| Leave | /api/hrms/leaves (apply, list, decide, cancel), balances | Partial | Types fixed in code (Casual, Paid, Sick, Earned, Unpaid); half-day steps; **entitlements hard-coded** `LEAVE_POLICY` (18 / 12 / 15) - company policy values in code |
| Holidays | company events with `is_corporate_holiday` | Implemented, untested | Used on dashboard; not used by attendance calculations |
| Payroll, payslips, statutory rules | services/payroll-engine.js, /api/hrms/payroll*, /payslips* | Implemented, untested | Out of this brief's scope; must not be disturbed |
| Performance, targets, training, rewards | services/performance-engine.js, hrms-rewards.js | Implemented; rewards Verified (rewards-gamification) | |
| Announcements, notifications | /api/hrms/announcements, /notifications | Implemented, untested | In-app, read/unread |
| Dashboard and reports | /api/hrms/dashboard (+ /export), /reports/summary | Implemented, untested | Database-backed counts |
| Field visits, expenses | /api/hrms/visits, /expenses | Verified (visit, expenses suites) | |

## 2. Gaps against the brief

| # | Requirement (brief section) | Status | Gap |
| --- | --- | --- | --- |
| G1 | Daily work log, drafts, submit, review, history (5) | **Missing** | No table, API or screen |
| G2 | Pending work and carry-forward (5) | **Missing** | |
| G3 | HR task assignment and lifecycle (6) | **Missing** | The `tasks` table is the CRM follow-up list (lead tasks). HR tasks need their own tables (decision recorded) |
| G4 | Shifts, grace period, required hours, overtime/shortfall, weekly off (4) | **Missing / Needs decision** | Only one late cutoff from env. Values are company policy: make them settings, do not invent |
| G5 | Leave entitlements, types, carry-forward configurable (9) | **Broken against brief** | Entitlements and types are hard-coded constants |
| G6 | Departments, designations, teams as configured lists (7) | **Partial** | Free text on the user record; default 'Sales' / 'Executive' |
| G7 | Admin dashboard metrics for tasks, work logs, missing punch-out, drill-down (7) | **Partial** | Attendance/leave cards exist; nothing for tasks or work logs |
| G8 | Reports: work-log, task, compliance, est. vs actual (11) | **Missing** | Attendance/leave summaries exist |
| G9 | Notifications for tasks and work-log deadlines (10) | **Missing** | Notification table and UI exist; reuse |
| G10 | Automated HRMS tests (14) | **Weak** | Only hrms-data-integrity, rewards, expenses, visits, break routing. No tests for employees, leave, corrections, dashboard |
| G11 | Unsafe HRMS scripts | **Insecure for testing** | scripts/hrms-performance-verification.js, browser-uat-hrms-performance.js, audit_existing_hrms.js open the default database (no TEST_DB_PATH). Must not be run; to be moved to the isolated harness |
| G12 | Naming: `isSuperAdmin()` returns true for HR Admin | **Inconsistent** | Behaviour kept (changing it would change who can do what); new code uses explicit checks |
| G13 | HR Executive role (8) | **Needs decision** | No such tier today; only add if the business needs it |

## 3. Decisions made for the build (routine technical, reversible)

- New HR work tables, separate from the CRM `tasks` table: `hrms_tasks`, `hrms_task_events`, `hrms_daily_reports`, `hrms_work_log_entries`, `hrms_work_log_events`.
- Task hours, work-log hours and attendance hours are recorded separately and never derived from each other (brief 13). Reports show them side by side.
- Who may assign: Super Admin, HR Admin, and a manager for employees inside `canAccessEmployee` scope. Employees may create their own ad hoc work-log entries but cannot assign tasks to others.
- Review: the reviewer (default: the creator, else the employee's manager) approves or requests changes. Nobody reviews their own task or report.
- Policy values (submission deadline, reminder times, shift times, grace, required hours, leave entitlements) are stored as settings with **no invented default**: when not set, the feature that depends on them says "not configured".

## 4. Business decisions required (not invented)

1. Shift timings, grace period, required daily hours, overtime and shortfall rules, weekly offs.
2. Leave entitlements per type, accrual, carry-forward, eligibility (today's hard-coded 18/12/15 need confirmation or replacement).
3. Daily report: is formal supervisor approval required, and the submission deadline/reminder time.
4. Whether an HR Executive role is needed, and its permissions.
5. Departments/designations master list.

## 5. Status after the build (19 Oct 2026)

| Gap | Result |
| --- | --- |
| G1, G2 work log and pending work | Implemented and tested (H2, H3) |
| G3 HR tasks | Implemented and tested in separate tables (H1, H3) |
| G4 attendance policy | Implemented and tested; values await HR (H4) |
| G5 leave entitlements | Configurable and tested; types / accrual still fixed (H5) |
| G6 departments list | Not done (remaining work) |
| G7, G8 dashboard and reports | Implemented and tested (H6) |
| G9 notifications | In-app notifications and reminders implemented and tested (H1, H7); email copies not done |
| G10 tests | 6 new suites (H1-H8), including existing employees / leave / corrections |
| G11 unsafe scripts | Documented; not run, not changed |
| G12, G13 | Unchanged; HR Executive role awaits decision |

Details: HRMS_TEST_EVIDENCE.md, HRMS_RELEASE_READINESS.md.
