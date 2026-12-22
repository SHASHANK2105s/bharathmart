# AMC Coordinator — IT Administrator monitoring requirements (for later implementation)

Date: 12 Dec 2026 · Panel: AMC Coordinator (spec 2.11, role `amc_coordinator`) · Status: **requirements only. Nothing in this file is built yet.**

## Boundary: what IT must not do

IT must **not**:

- create, convert, decline or validate AMC requests;
- change contracts, prices, coverage or expiry dates;
- prepare or approve renewal proposals;
- record a customer's decision;
- assign engineers to maintenance visits or mark a visit complete;
- change the reminder days or limits (Super Admin only, with reason and audit).

Health views show counts, contract and visit numbers, and error codes. They never show contract values.

## What to monitor

| # | Area | What IT should see | Where the signal comes from today | Suggested alert |
|---|------|--------------------|-----------------------------------|-----------------|
| 1 | Intake routing to AMC | Enquiries marked AMC (`leads.request_type = 'amc'`) still not handled; how many reached no AMC Coordinator (no coordinator in the state, so the Super Admin is told instead) | `leads.routing_status`; audit `request_routed_amc` (`sent_to`), `amc_intake_handled` | Waiting more than 2 working days; `sent_to = 0` |
| 2 | AMC request capture | Requests created / converted / declined per day; failures (409 open request or active contract, 400 missing machine) | `amc_requests`; `POST /api/amc/requests` responses | Any 500 |
| 3 | Expiry sweep | Last run and error of the 15-minute renewal reminder and expiry sweeps | `runRenewalReminderSweep` / `runAmcExpirySweep` (`routes/amc.js`), `recordSweep('amc_reminders')`, `recordSweep('amc_expiry')` | No successful run for 1 hour; any error |
| 4 | Coordinator sweep | Last run and error of the hourly AMC Coordinator sweep (expiry reminders at the configured days, follow-ups, proposals waiting, maintenance due / unconfirmed / overdue, reports pending, handovers not taken) | `runAmcCoordinatorSweep` (`services/amc-coordinator-panel.js`), `recordSweep('amc_coordinator')` | No successful run for 2 hours; any error |
| 5 | Maintenance schedule generation | Contracts created without their maintenance visits; duplicate visits for the same contract and date | `amc` vs `service_visits` (count per contract against `visits_per_year`) | Any contract with no visits; any duplicate |
| 6 | Renewal workflow | Proposals stuck in one status beyond the limit; proposals approved by their own preparer (must stay 0) | `amc_renewals` (status, timestamps, prepared_by, approved_by) | Any self-approval; stuck more than the limit |
| 7 | Automatic renewal guard | Contracts created with `renewed_from_id` but no approved renewal record (must stay 0) | `amc.renewed_from_id` joined to `amc_renewals` | Any row |
| 8 | Visit handovers | Handovers to the Service Manager not taken within 1 working day; visits completed without a report | `amc_pm_handovers`; `service_visits` (`status`, `action_taken`, `check_out_at`) | Older than 24 hours |
| 9 | Notification failures | Notices not created, duplicate suppression, e-mail fallback | `notifications`; `services/notify.js` | SMTP not configured in production |
| 10 | API performance | `/api/amc-coordinator/v2/dashboard`, `/list`, `/visits`, `/reports` response time | Not measured today | Median over 2 s for 15 minutes |
| 11 | Authorisation errors | 403s on AMC endpoints by Inside Sales (`MOVED_OUT_OF_INSIDE_SALES`), coordinators of other states (404 out of area) | Server responses | Spike |
| 12 | Exports | AMC report downloads | Audit `amc_report_exported` | Bulk exports outside office hours |

## Implementation notes

1. Read-only `GET /api/it/amc-health` with counts only.
2. Reuse `services/system-status.js` for the three AMC sweeps.
3. Checks 5–7 are integrity queries. Run them once a day and keep the last result in one overwritten `app_settings` row.

## Dependencies

- SMTP / WhatsApp credentials for real reminders to customers. None are sent today; reminders are in-CRM notices to staff.
- Accounts integration for payment confirmation of renewals (out of scope; recorded by Accounts).
