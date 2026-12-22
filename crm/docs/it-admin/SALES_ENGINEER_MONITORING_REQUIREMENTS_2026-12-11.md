# IT Admin monitoring requirements: Sales Engineer panel (for a later build)

Date: 11 Dec 2026. Status: **requirements only; nothing here is built yet.** The Sales Engineer panel corrections are
built. This note lists what the IT Admin (role `crm_admin`) needs to watch them, so the IT Admin panel can add it later
without changing Sales Engineer behaviour. Companion note: `INSIDE_SALES_MONITORING_REQUIREMENTS_2026-12-11.md`.

## What already exists and the IT Admin can use today

| Need | Where it already is |
|---|---|
| Refused calls (attendance) | HTTP 423 `SE_NOT_CHECKED_IN` from `POST /api/leads/:id/call-log`, the older call-outcome endpoint and `POST /api/telephony/click-to-call`. The body has `work_state`: `not_started`, `checked_out`, `on_break`, `in_meeting`. Not logged today (see gap 1). |
| Refused calls (number) | HTTP 409 `NUMBER_TO_VERIFY` (wrong number waiting for Inside Sales) and 409 `NO_PHONE` (e-mail-only enquiry). Not logged today. |
| Late-logged calls | `lead_actions.communication_at` (real call time) vs `lead_actions.created_at` (saved time). A late log made during In Meeting has `communication_at` before the `status_meeting` audit row. |
| Presence changes | `audit_logs` actions `status_meeting`, `status_active` (and break actions) from `POST /api/attendance/status`. |
| Wrong numbers | Leads with `disposition = 'wrong_number'`; resolution in `audit_logs` `lead_number_verified` (details: `how` = confirmed / corrected, reason, source) and lead activity `number_verified`. Escalation type `number_to_verify` in `exception_escalations` / `exception_escalation_events`. |
| Enquiries sent to the desk | `audit_logs` action `enquiry_sent_to_desk` and lead activity `sent_to_enquiry_desk`. |
| Source rule changes | `audit_logs` action `enquiry_source_rules_changed` (previous and new entry / active / detail per source). |
| Source refusals | HTTP 400 `PROVIDER_SOURCE_MANUAL`, `SOURCE_INACTIVE`, `SOURCE_DETAIL_REQUIRED`, `CONTACT_REQUIRED`, `PHONE_INVALID` from `POST /api/leads`. Not logged today. |
| Notifications | `notifications` type `lead_number_verified` (entity type `lead`). A missing entity type made this insert fail silently before today; it is fixed, and the IT Admin should watch for notification insert failures in general. |

## Gaps the IT Admin panel should cover later

1. **Refusal counters.** Count 423 / 409 / 400 refusals per code, per user, per day (a small middleware or the
   existing request log). Alert when one engineer is refused more than N times in an hour: usually a forgotten
   check-in or a stale status, not misuse.
2. **Late-log watch.** List call logs where `communication_at` is more than X hours before `created_at`, and every late
   log made while In Meeting. These are allowed and audited; the IT Admin only needs to see unusual volume.
3. **Wrong-number ageing.** Wrong numbers open longer than the configured escalation deadline, and whether the
   escalation notice was delivered (`exception_escalation_events.delivery`).
4. **Provider integration health.** For sources set to Automatic, the time since the last enquiry from that source.
   If an integration stops, its enquiries stop, and Sales Engineers cannot key them by hand (Inside Sales still can).
5. **Toast / front-end errors.** Today's fix showed a markup error had hidden every confirmation message for all roles
   since at least 5 Dec. A front-end error beacon (page errors, failed requests) would have caught it; the IT Admin
   panel should receive those.
6. **Presence consistency.** Engineers whose saved status is In Meeting or On Break for more than a set time (for example
   3 hours), and engineers checked out but still marked Active.

## What must not change

- The IT Admin monitors; it does not call customers and does not change Sales Engineer business rules.
- No real calls, messages, e-mails or OTPs from monitoring tools.
- Counters read existing tables or a new log only; no change to the call, assignment or discount engines.

## Added 12 Dec 2026 (Sales Engineer workflow completion)

IT Admin monitors these; it has no commercial authority (cannot approve drawings, change payment rules or move customers).

| What | Where | Watch for |
|---|---|---|
| Design drawing uploads | `uploads/design-requests/<request id>/` (pdf, png, jpg, webp, dwg, dxf; max 15 MB) | disk use; failed uploads (HTTP 500 on `/api/design-requests/:id/versions`) |
| Design notices | notifications of type `design_request` | designers or SEs not receiving notices |
| Hand-over reminders | the collections sweep (`runCollectionsSweep`) now also notifies the remaining-payment owner | sweep errors in the server log |
| My Day board | `GET /api/se-workboard` | slow responses or errors on the SE home |
| Help / transfer requests | `escalation_requests` rows with `kind` help or transfer; audit `lead_transferred_to_management` | requests left open for days |
| Schema | new tables `design_requests`, `design_request_versions`; new column `escalation_requests.kind` | all added automatically at start-up; nothing to run by hand |
