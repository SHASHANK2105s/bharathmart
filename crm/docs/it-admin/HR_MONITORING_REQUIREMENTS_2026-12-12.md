# HR / Attendance — IT Administrator monitoring requirements (for later implementation)

Date: 12 Dec 2026 · Panel: HR / Attendance Administrator (spec 2.15) · Status: **requirements only — nothing in this file is built yet.**

The HR brief asks the IT Administrator panel not to be rebuilt now. This file lists what IT should be able to monitor for the HR panel when the IT panel is taken up. It names the existing places the signals come from so that the later work reuses them instead of adding new storage.

## Boundary — what IT must not do

IT monitors the technical health of HR features only. IT must **not**:

- approve or reject leave, attendance corrections or GPS exceptions;
- change attendance records, shifts, holidays or leave balances;
- view or change salary, payroll or incentive amounts;
- open employee documents (ID, address, payroll, exit) — IT sees upload counts, sizes and failures, never file content;
- activate or deactivate CRM logins on its own (activation and deactivation stay with HR request → Super Admin approval);
- make any HR business decision.

The existing HR right checks in `services/hr-panel.js` (`need()` / `has()`) and the Super Admin-only rules already block these for the `crm_admin` (IT) tier; the IT panel must keep using read-only monitoring endpoints.

## What to monitor

| # | Area | What IT should see | Where the signal comes from today | Suggested alert |
|---|------|--------------------|-----------------------------------|-----------------|
| 1 | Attendance API failures | Count of failed check-in / check-out / break calls per hour, by error code (403 not allowed, 409 already checked in, 400 bad input, 500) | `routes/attendance.js` responses; server log. No error counter table exists yet | More than 20 failures in 15 minutes, or any 500 |
| 2 | GPS permission and location failures | Check-ins with no location, browser permission denied, location timeout, by browser/device where known | `attendance.check_in_lat/lng` null; the check-in review flags (`attendance.review_status`, `attendance.flag_reason`) | Same employee failing 3 days running; a branch with more than 25% failures in a day |
| 3 | Invalid location submissions | Check-ins outside the geofence, accuracy worse than the HR limit (`gps_max_accuracy_m`), impossible coordinates (0,0 or out of India) | HR GPS review list (`GET /api/hr/gps`), attendance flag reasons | Spike against the 7-day average |
| 4 | Database errors | SQLite errors (locked / busy, constraint, disk full) from HR and attendance routes | Server log (`[db]` / SqliteError lines) | Any `SQLITE_BUSY` or `SQLITE_FULL` |
| 5 | Employee login and session issues | Failed logins, locked accounts, forced password changes pending, sessions refused for deactivated users (403) | `audit_logs` (login actions), `users.account_status`, session middleware | 5 failed logins for one account in 10 minutes |
| 6 | Account activation failures | HR activation / deactivation requests waiting more than 2 working days, approved requests that failed to apply | `hr_account_requests` (status, decided_at) | Waiting more than 48 hours |
| 7 | Document upload failures | Rejected uploads (wrong type, over 10 MB), failed disk writes, files missing on disk for a DB record | `routes/hr.js` upload handler (multer limits); `hr_documents` vs files under the configured uploads folder | Any disk write failure; any DB row with a missing file |
| 8 | Notification failures | Bell notices not created, e-mail sends falling back to console (SMTP not configured), duplicate-suppression hits | `notifications` table; `services/notify.js` fallback log lines | SMTP not configured in production |
| 9 | Assignment availability sync | New enquiries offered to someone on approved leave, checked out, inactive or in a meeting (should be 0); enquiries left unassigned because nobody was available | Assignment audit rows and the Inside Sales assignment exceptions queue | Any assignment to an unavailable person |
| 10 | Background job failures | The HR sweep (missing check-out, absent marking, automatic deactivation after the last working day, reminders) — last run time, run length, errors | `runHrSweep` in `services/hr-panel.js`, run from the server timer in `server.js`; last run and error are already kept in memory by `recordSweep('hr')` (`services/system-status.js`) | No successful run for 2 hours; any error |
| 11 | Attendance report performance | Response time of `/api/hr/dashboard`, `/api/hr/attendance`, `/api/hr/reports` (median, worst) and result size | Not measured in production today; the isolated benchmark is `test/hr-performance-check.js` | Median over 2 s for 15 minutes |
| 12 | Storage utilisation | Size of the HR documents folder, attendance row count growth per month, database file size, backup age | File system; `hr_documents.size`; DB file | Disk more than 80% full; backup older than 24 hours |
| 13 | Security and access logs | Who opened which employee document (every view is audited), HR rights and scope changes, Super Admin approvals, exports downloaded | `audit_logs` actions `hr_*`, `hr_document_viewed`, `hr_permissions_changed`, `deactivated`; HR audit trail endpoint `GET /api/hr/audit` | Document views outside office hours; bulk exports |

## Implementation notes for the later IT work

1. **Read-only endpoints.** Add a small `GET /api/it/hr-health` that returns counts only (no names of documents, no salary fields). Keep it behind the IT tier plus a Super Admin grant.
2. **Error counters.** There is no central error counter today. The cheapest option is a small in-memory rolling counter per route group, written to the existing `audit_logs` once per hour as a summary row, instead of logging every failure (keeps logs bounded).
3. **Sweep heartbeat.** Reuse the existing `recordSweep` worker registry in `services/system-status.js` (it already tracks the `hr` sweep's last run, status and error in memory). If the status must survive a restart, persist it as one overwritten `app_settings` row — no growth.
4. **No new tracking.** Monitoring must not add continuous GPS polling or background location tracking; it only counts what employees already submit at check-in, check-out and visits.
5. **Retention.** Follow the existing backup and retention policy; do not keep raw request logs longer than the audit policy allows.

## Dependencies

- Production HTTPS (browser location only works on HTTPS or localhost).
- SMTP settings for e-mail alerts (without them, sends are only logged).
- A decision on who receives IT alerts (IT Admin only, or IT Admin plus Super Admin).
