# IT Admin monitoring requirements: Inside Sales workflow (for a later build)

Date: 11 Dec 2026. Status: **requirements only, nothing here is built yet.** The Inside Sales workflow corrections
(duplicates, request-type routing, mandatory check-in, exception escalation) are built. This note lists what the IT
Admin (role `crm_admin`) will need to monitor them, so the IT Admin panel can add it later without changing Inside
Sales behaviour.

## What already exists and the IT Admin can use today

| Need | Where it already is |
|---|---|
| Background job health | `recordSweep()` in `services/system-status.js`. New sweep keys: `exception_escalation` (every 5 min, first run 90 s after start). Assignment retry on check-in runs from the attendance check-in. |
| Technical capture failures | `enquiry_capture_failures`. A failure whose reason looks technical (timeout, HTTP status, parse, token, signature, certificate, mailbox …) is flagged `technical = 1` and its escalation goes to the configured technical role (default IT Admin). |
| Escalation history | Tables `exception_escalations` (one open row per exception) and `exception_escalation_events` (opened, reminder, escalated, manual, resolved; each with recipient, actor, reason, delivery). |
| Audit | `audit_logs` actions: `inside_sales_escalation_config_changed`, `inside_sales_intake_policy_changed`, `exception_escalated`, duplicate decisions and request-type classification. |
| Help requests | The existing **?** button → IT Admin Help requests tab. |

## Requirements for the IT Admin panel (to build later)

1. **Sweep monitor.** Show last run, last error and items processed for `exception_escalation` and the assignment sweeps.
   Raise an alert to the IT Admin if `exception_escalation` has not run for 15 minutes in production.
2. **Technical failure queue (read-only).** List open escalations with `technical = 1`: source, failure reason, age,
   current level, recipients notified. The IT Admin fixes the integration; Inside Sales then retries the capture from
   its failed-capture queue. The IT Admin must not edit enquiries.
3. **Integration health per source.** For Google Ads, Meta, website, WhatsApp, IndiaMART, JustDial, e-mail, dealer
   portal and chatbot: last enquiry received, captures in the last 24 h, failures in the last 24 h, replays rejected
   (same `intake_fingerprint` inside the replay window). A source with no enquiries for a set number of hours during
   working time should alert the IT Admin.
4. **Notification delivery.** Escalation events record `delivery` (in-app notification written or not). Show events
   where delivery failed. E-mail or WhatsApp delivery of escalations is **not built**. If it is added, it must record
   provider evidence before anyone reports it as delivered.
5. **Escalation load.** Count of open escalations by type and level, and recipients with no user (for example a state
   without a State Head), so missing managers are visible. Today those fall back to the central role or Super Admin.
6. **Configuration changes.** A read-only view of the last changes to the escalation rules and intake policy (from
   `audit_logs`), with who changed them and the reason given.
7. **Access.** IT Admin view is read-only for Inside Sales data. Rule changes stay with the Super Admin
   (`PUT /api/settings/inside-sales-escalation` and `/inside-sales-intake-policy` require `super_admin`).

## Open questions for management

- Who should receive the "sweep not running" alert outside working hours?
- Should technical failures also notify the vendor or agency that runs each ad source?
- How many hours without enquiries from a source counts as "silent" for each source?

## Addendum — 12 Dec 2026 (three-panel completion)

Service and AMC moved out of Inside Sales. Add to the list above:

| # | Area | What IT should see | Where the signal comes from | Suggested alert |
|---|------|--------------------|-----------------------------|-----------------|
| A1 | Separation refusals | 403 `MOVED_OUT_OF_INSIDE_SALES` responses for Inside Sales users on `/api/service-complaints` and `/api/amc` (a screen still asking for them) | `middleware/inside-sales-separation.js` responses | Any steady stream from one user / screen |
| A2 | Request Type Verification queue | Enquiries waiting for classification (`leads.request_type = 'review'`) and their age; enquiries sent back by the AMC desk | `listReview` in `services/intake-workflow.js`; audit `request_type_classified`, `request_type_correction` | Older than 4 working hours |
| A3 | Hand-over to the coordinators | Service enquiries with no ticket, AMC enquiries not handled by the AMC Coordinator | see `SUPPORT_COORDINATOR_MONITORING_REQUIREMENTS_2026-12-12.md` (row 2) and `AMC_COORDINATOR_MONITORING_REQUIREMENTS_2026-12-12.md` (row 1) | as there |
| A4 | Follow-up reminders | Internal reminders from Follow-up Monitoring (one per enquiry per day) | audit `inside_sales_followup_reminder` | — |
