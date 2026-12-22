# Support / Service Coordinator — IT Administrator monitoring requirements (for later implementation)

Date: 12 Dec 2026 · Panel: Support / Service Coordinator (spec 2.10, role `support`) · Status: **requirements only. Nothing in this file is built yet.**

The three-panel brief (§43) asks only for the IT monitoring requirements to be documented. This file lists what IT should be able to see for the Support Coordinator panel, and where each signal already comes from, so the later IT work reuses those sources and adds no new storage.

## Boundary: what IT must not do

IT monitors technical health only. IT must **not**:

- register, validate, reassign, reschedule or close service tickets;
- assign engineers (the Service Manager's job) or change a visit;
- record customer feedback or closure confirmations;
- read or edit engineers' service reports;
- change the service rules or the Support Coordinator limits (Super Admin only, with reason and audit);
- see customer phone numbers in bulk. Health views show counts, ticket numbers and error codes, not customer details.

## What to monitor

| # | Area | What IT should see | Where the signal comes from today | Suggested alert |
|---|------|--------------------|-----------------------------------|-----------------|
| 1 | Complaint capture | Tickets created per hour by source; failed creations by error (400 validation, 409 duplicate, 500) | `POST /api/service-coordinator/tickets` responses; audit `service_ticket_intake`; server log | Any 500; zero tickets for a working day |
| 2 | Shared intake routing to service | Enquiries classified as service that did not produce a ticket; tickets created by `routeService` | `leads.request_type = 'service'` with `routing_status`/`routed_ref`; audit `request_type_classified` | A service enquiry older than 1 hour with no `routed_ref` |
| 3 | Request-type corrections | Tickets sent to AMC or Inside Sales (`request_type_corrections`) still `sent` after 1 working day | `request_type_corrections` table; audit `request_type_correction` | Older than 24 hours |
| 4 | Assignment errors | Tickets forwarded to the Service Manager but not assigned within the response limit; assignments refused (engineer on leave / overloaded / out of state) | `service_complaints.forwarded_at`, `owner_id`; `POST /api/service-manager/assign` 409/403 responses | Overdue-response count rising for 2 hours |
| 5 | Coordinator sweep | Last run, run length, error of the hourly coordinator sweep (follow-ups due, visits to confirm, confirmations pending) | `runCoordinatorSweep` (`services/service-coordinator-panel.js`), scheduled in `server.js`; status kept by `recordSweep('service_coordinator')` in `services/system-status.js` | No successful run for 2 hours; any error |
| 6 | SLA / limit evaluation | The v2 exception counts (response, visit, report, spares, feedback, escalated, repeat) computed per request | `GET /api/service-coordinator/v2/exceptions` (counts only) | A count jumps by more than 3x its 7-day average |
| 7 | Notification failures | Bell notices not created; duplicate-suppression hits (`ringOnce` keys); e-mail falling back to the console | `notifications`; `services/notify.js` fallback log lines | SMTP not configured in production |
| 8 | Spares follow-up | Spare requests on tickets waiting longer than the limit; stock issue failures (409 insufficient stock) | `spare_part_requests` (status, created_at); `routes/spares.js` responses | Any request older than the limit with no status change |
| 9 | API performance | Response time of `/api/service-coordinator/v2/dashboard`, `/list`, `/history`, `/reports` | Not measured in production today | Median over 2 s for 15 minutes |
| 10 | Database errors | SQLite busy / locked / constraint errors from service routes | Server log | Any `SQLITE_BUSY` or `SQLITE_FULL` |
| 11 | Authorisation errors | 403s for Support Coordinator users on other panels (expected and low); 403 `MOVED_OUT_OF_INSIDE_SALES` for Inside Sales users calling service endpoints (should fall to 0 once screens are updated) | Server responses; `middleware/inside-sales-separation.js` | Sudden spike (possible misuse or a broken screen) |
| 12 | Exports | Service report downloads (who, which report, rows) | Audit `service_report_exported` | Bulk exports outside office hours |

## Implementation notes for the later IT work

1. Add a read-only `GET /api/it/service-health` that returns counts and ages only. Keep it behind the IT tier plus a Super Admin grant.
2. Reuse the sweep registry in `services/system-status.js`; it already records `service_coordinator`, `service_manager`, `lead_sla` and the AMC sweeps.
3. Do not log every failed request. Keep an hourly summary row per route group (see the HR monitoring note).

## Dependencies

- SMTP / WhatsApp credentials for real sends. Without them, sends are only logged, as today.
- A decision on who receives IT alerts.
