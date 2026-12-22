# Sales Engineer Batch 1: Super Admin and IT Administrator dependencies (11 Dec 2026)

For each Batch 1 correction, this document lists what an administrator controls today, what is fixed in code, and what
is missing. It covers documentation only: no new administration screens were built in this batch.

## 1. Super Admin (business rules)

| Correction | Controlled today by Super Admin | Fixed in code | Missing control / decision |
|---|---|---|---|
| New Enquiry: verified city list | Verified location master (Setup → Locations: city import queue, review) | — | None. The form reads the same master. |
| New Enquiry: self-assignment eligibility | Sales Engineer coverage (states, cities, product families), per employee | The rule itself: self-created enquiry → creator only if covered and checked in | None |
| New Enquiry: provider-only sources | Enquiry source list (Setup → Enquiry sources: names, on/off, response hours) | Which sources count as "arrives automatically": IndiaMART, JustDial, Alibaba, Website / Forms, Website Chatbot, Meta Ads, Google Ads, LinkedIn (`routes/leads.js PROVIDER_ONLY_SOURCES`) | **Needed:** an "arrives automatically only" switch per source on the existing Enquiry sources screen, so a new integration source does not need a code change. Until then, a new provider source must be added to the list in code. |
| New Enquiry: phone / e-mail | — | Neither is required by the server (unchanged) | **Decision:** should a Sales Engineer's enquiry require at least one of phone or e-mail? (See functional corrections §8.) |
| Enquiries outside coverage | Coverage; assignment rules (no-answer handover, sweeps) | "Phone Call" source from a Sales Engineer goes to automatic assignment instead of self-assignment | **Decision:** an explicit "Send to Enquiry Desk" choice, independent of the source (proposal in functional corrections §8). |
| Wrong number | Call outcome labels and switches (Setup → Call outcomes) | Outcome code `wrong_number` keeps the enquiry open (`status = contacted`) | **Decision:** whether a "Numbers to verify" queue goes to Inside Sales, and its time limit and escalation (proposal in functional corrections §8). |
| Calling only while checked in | Attendance and punch-in rules (Setup → Operations rules) | The rule "self-leads-only employee must be checked in to call" (existing screen rule, now also enforced by the server for Sales Engineers) | None. The policy is unchanged. A Super Admin exception ("allow calls without check-in for X") does not exist and was not requested. |
| Field visit codes | — | Code expiry, attempts, 30-second resend gap (`services/field-visit-otp.js`) | Optional: make expiry and attempts Super Admin settings. Not required for this batch. |
| Discount authority | Discount rule (Setup) | — | Unchanged. The 3 % vs 0 % conflict reported on 11 Dec is still open. |

## 2. IT Administrator (technical operation)

| Area | Available today | Missing (recommended) |
|---|---|---|
| Visit code delivery failures | Request endpoint returns `VISIT_OTP_REQUEST_FAILED`; server log line | A list of failed code deliveries (visit, phase, time, provider error) in the IT Admin Help requests area. Currently it is visible only in the server log. |
| Visit completion failures | HTTP 500 with the error text; after Batch 1 the codes stay usable, so the engineer can retry | A record of failed completions (visit id, user, error) for follow-up. Currently it is only in the server log. |
| Calls refused for attendance (423 `SE_NOT_CHECKED_IN`) | Response code and message to the employee | A daily count per employee would show attendance problems (for example, check-in failing because of GPS). Not built. |
| Self-assignment check endpoint | `POST /api/leads/self-assign-check` (read-only); errors return no blocking result, and the server still decides on Save | Response-time monitoring of this endpoint (it runs while typing). |
| Error code wording | Exposed errors from the New Enquiry route arrive with `code: "SERVER_ERROR"` even when they are ordinary refusals. The message is correct. | Change these to a specific code (e.g. `SELF_ASSIGN_REFUSED`) so monitoring does not count them as server faults. Small server change, not done in this batch. |
| Application logs and background jobs | Existing server console log; sweeps (SLA, details-missing, auto-assign) log to console | Central log view and failed-job alerts. Out of scope; no IT Admin panel was built. |

## 3. Preserved controls

These existing controls were not changed:
- Sales Engineer coverage editing;
- the enquiry source list;
- call outcome labels and switches;
- assignment rules;
- operations rules (punch-in);
- the discount rule;
- the verified location master and its import review;
- Inside Sales corrections (customer details, invalid flag).
