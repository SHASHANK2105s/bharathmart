# HRMS Test Evidence

All suites run against an isolated, per-run test database (test/_bootstrap.js `isolate: true`). None open the real database. Commands are run from the repository root. Results are from 19 Oct 2026.

## New suites

| Module | Command | Result | Covers |
| --- | --- | --- | --- |
| H1 + H2 | `node test/hrms-work-verification.js` | **44 / 44** | Task create / bulk assign / validation / scope; full lifecycle with reasons where required; no self-approval; invalid transitions 409; history and audit; overdue; deadline-change request and decision; reassign (reason, scope, old assignee loses access); cancel. Work log: time from start/end; validation (future date, 0 minutes, end before start, others' tasks, > 24 h/day, blocker text); time logged does not complete a task; own drafts only; submit locks; no self-review; out-of-scope manager refused; return → fix → resubmit → approve with snapshot; pending work and carry-forward; summary equals database counts; HR notifications in the HRMS feed; nothing written to the CRM `tasks` table; no session → 401 |
| H3-H7 screens | `node test/hrms-work-browser.test.js` | **28 / 28** (3 consecutive runs at 27-28 checks) | Headless Chrome, checked in the database: role-based nav; accept / start a task; add a work entry; server validation message in the form; Escape closes; submit locks the day; pending work; 390 px phone width; Branch Head approves a report, assigns a task, overview cards drill down, report view and CSV download; Super Admin saves leave, attendance and daily-report policies; employee summary shows overtime / shortfall; no failed requests or console errors |
| H4 + H5 | `node test/hrms-policy-verification.js` | **24 / 24** | Leave: built-in 18 / 12 / 15 unchanged until HR saves; HR-only (employee and Branch Head 403); validation; saved policy drives balances and a new application; audited with before / after. Attendance: nothing assumed until configured; with a policy: present + overtime, late, half day + shortfall, missing punch-out, holiday, leave, weekly off, absent; monthly totals add up; late cutoff = shift + grace (else LATE_CUTOFF); scope 403 for a colleague; audit |
| H6 | `node test/hrms-work-reports-verification.js` | **15 / 15** | Overview figures equal database counts within the manager's scope; drill-down returns exactly the counted rows; Super Admin sees all; work-log, estimated-vs-actual and compliance reports; bad type / dates 400; employee 403; CSV has the same rows as the JSON; formula-looking text exported as text; export audited |
| H7 | `node test/hrms-work-reminders-verification.js` | **12 / 12** | Due-tomorrow and overdue reminders, once per task per day; none for submitted / completed tasks; daily-report reminder only when HR switched it on, only after the deadline, only for employees who punched in and did not submit, once a day; policy HR-only and validated; registered as a background worker |
| H8 | `node test/hrms-core-verification.js` | **21 / 21** | Existing rules now covered: employee creation (HR only, required fields, upper-cased code, hashed password, must-change-password, duplicates 409, audit), edit scope, read scope, deactivation keeps the record and refuses the session (403 ACCOUNT_DEACTIVATED); leave validation, self-approval 403, out-of-scope 403, approve, re-decide 409; correction needs a reason, keeps the original punch, cannot be requested for others or self-approved, approval updates attendance and is audited, re-decide 409 |

## Defects found by the new tests and fixed

1. The `notifications` table is unique on (type, entity_type, entity_id, day_offset) without a user column, so a second notification about the same task was silently rejected. Fixed in the new module (unique sequence in `day_offset`); failures are now logged instead of swallowed.
2. Attendance worked minutes are computed (check-out − check-in − breaks), not stored. The policy summary now reuses the attendance module's own `computeNetWorkDuration` (exported), so screens and reports cannot disagree.
3. Audit details were double-encoded by the new policy code; fixed before release.

## Existing HRMS suites re-run after the changes

`hrms-data-integrity-verification.js`, `rewards-gamification-verification.js`, `expenses-workflow-verification.js`, `employee-break-routing-verification.js`, `visit-photo-verification.js`, `sales-engineer-field-visit-integration.test.js`, `sales-engineer-field-visit-ui-browser.test.js`: all exit 0.

## Not run (unsafe)

scripts/hrms-performance-verification.js, scripts/browser-uat-hrms-performance.js, scripts/audit_existing_hrms.js open the default (real) database. Not run and not changed (owner's tools); see release readiness.

## Full regression

See HRMS_RELEASE_READINESS.md.
