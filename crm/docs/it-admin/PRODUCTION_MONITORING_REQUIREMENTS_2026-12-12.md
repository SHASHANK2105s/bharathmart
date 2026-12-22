# Production / Project Team panel: IT monitoring requirements

For the IT Admin. These are the things to watch once the Production panel (spec 2.12) is live. The panel has no new external service and sends no e-mail, WhatsApp or SMS.

## 1. Background jobs

| Item | What to watch | Source |
|---|---|---|
| Hourly sweep `production_panel` | Last run time, error text, runs in the last 24 h | `recordSweep('production_panel')` in `server.js` (sweep status store); console `[Production Panel Sweep Error]` |
| Hourly sweep `production_delays` (existing) | Same | `recordSweep('production_delays')`; console `[Production Delay Sweep Error]` |
| Reminder volume | Notices created per run. A sudden jump suggests a loop. | `notifications` rows with production links, per hour |

The sweep sends reminders for:

- job cards due or overdue
- inspections and tests waiting
- technical approvals waiting
- blocking issues past their due date (escalated when escalation is on)

Each reminder is sent once per item per day. Duplicates mean the dedupe key is broken.

## 2. API failures

Routes:

- `/api/production-panel/v2/*` (33 routes)
- `/api/orders/:id/dispatch-clearance`
- the existing `/api/production-panel/*` and `/api/material-requests/*`

| Code | Meaning | Action |
|---|---|---|
| 403 | Wrong role, or no Edit / Approve / Export right, or self-approval / self-inspection | Normal, unless many appear for one user: check their rights |
| 409 | A business rule stopped the action, for example `BLOCKING_ISSUE`, `BOM_NOT_APPROVED`, `NOT_RELEASED`, `SERIAL_TAKEN`, `SERIAL_REQUIRED`, `UNIT_NOT_READY`, `NOT_DISPATCHED`, `ALREADY_HANDED_OVER`, `MR_DUPLICATE`, `EMPLOYEE_UNAVAILABLE`, `DISPATCH_CLEARANCE_PENDING`, `DISPATCH_APPROVAL_PENDING`, `COMMERCIAL_HOLD` | Normal. A spike after a release suggests a wrong rule switch |
| 400 | Missing reason, value out of range | Normal |
| 500 | Server error | Alert. Collect the console line and the request path |

## 3. Daily data checks

1. **Machines.** No two `machines` rows share a serial number. No order has more machine records than its quantity.
2. **Dispatch state.** No order is dispatched while its clearance is `hold`. Check this only when "Accounts clears each dispatch" is on.
3. **Job cards.** No job card is `completed` without a verifier (`verified_by`).
4. **Inspections.** No inspection by a person who completed a job card on the same machine. Check this only while separation of duties is on.
5. **Material requests.** No material request line was issued above the approved quantity.

## 4. Audit events to show on the IT dashboard

Production writes these `audit_logs` actions:

- **Rules and BOM:** `production_rules_updated`, `production_bom_submitted` / `_approved` / `_rejected`
- **Work:** `production_order_accepted`, `production_job_card_*` (created, accept, start, pause, shortage, block, submit, verify, returned, reopen, cancel), `production_stage_updated`, `production_work_order_rescheduled`
- **Machines and dispatch:** `production_serial_assigned`, `production_unit_completed`, `production_packing_confirmed`, `production_dispatch_approved`, `production_handed_over_to_service`
- **Issues:** `production_issue_raised` / `_assigned` / `_escalated` / `_resolved` / `_block_cleared`
- **Other:** `production_report_exported`, `production_mr_from_bom`, `production_location_set`

Accounts dispatch clearance writes `order_dispatch_clearance_clear`, `order_dispatch_clearance_hold` and `order_dispatch_clearance_withdraw`.

**Watch for:**

- rule changes outside working hours
- many report downloads by one person in a day

## 5. Documents and exports

- **Production documents** (test reports, drawings) use the existing upload store. Back them up with it.
- **Report downloads** are CSV files made on request. Nothing is stored on the server. Each download is audited.

## 6. Settings and backups

| Setting | Stored in | Notes |
|---|---|---|
| Production panel settings | `production_settings` table, key used by `services/production-v2.js` | Masters, people, templates, reminders |
| Dispatch switches | `app_settings` keys `require_dispatch_clearance` and `require_dispatch_approval` | — |
| Designer / approver lists | Design-request settings | — |

All three are inside the normal SQLite backup. Nothing new needs to be added to the backup job.

## 7. Performance

- **Lists:** paged (10 rows per page by default).
- **Dashboard and reports:** worked out from the records on each request.
- **Thresholds:** watch response times above 1 s for `/v2/dashboard` and `/v2/reports` once there are more than about 2,000 production orders. Above that, consider caching.

## 8. Test and preview environments

- **Preview:** `scripts/production-preview.js` uses port 5072 and a temporary database that is deleted on exit.
- **Tests:** `test/production-panel-v2-verification.js` and `test/production-panel-v2-browser.test.js` use isolated databases.
- **Neither** touches `db/technopac.db`, port 4000 or port 5000.
