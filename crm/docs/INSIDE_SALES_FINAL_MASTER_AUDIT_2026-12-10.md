# Inside Sales final master-prompt audit — 10 Dec 2026

## Readiness

**Status: partially implemented; not ready to mark complete.** This report reflects local code review and disposable-database tests only. Nothing was committed, deployed, or tested against live providers or production records.

## Before and after audit

| Feature | Before this turn | After this turn | Evidence / remaining gap |
|---|---|---|---|
| Enquiry capture | Existing website, WhatsApp, portal/social webhook, manual entry, and email-poller paths; provider delivery not verified | Preserved. Persistent redacted failed-capture records, safe retry, stale retry recovery, and external-ID deduplication are present | Exception workflow tests cover persistence/retry. Provider credentials and live callbacks are still unverified. |
| Automatic validation | Existing missing-details intake; location and correction behavior incomplete | Existing intake retained. Exact email duplicate matching was added | There is no complete city/state correction or uncertainty-to-Location-Verification workflow, and no audited basic-customer correction endpoint. |
| Duplicate detection | Phone/GST flags, human review, no automatic merge | Exact normalized email is also flagged; repeat records are preserved | Isolated test verifies email match creates a review flag and keeps both enquiries. Existing-customer repeat enquiry linkage remains incomplete. |
| Location identification | Offline India PIN/town data and aliases; not a full maintainable verified city master | Existing lookup preserved | No structured location review/approval queue or data import/update process is wired into Enquiry Desk. Do not treat every GeoNames entry as a verified city. |
| Employee coverage | One state plus free-text city/product restrictions | Existing restrictions are applied more strictly; candidates from another state are no longer a fallback; explicit unmatched city/product restrictions cannot fall back to restricted staff | Multiple states and state-dependent multi-city selectors are not implemented. Coverage remains legacy free text. |
| Automatic assignment | Existing territory/product/attendance/workload assignment, with legacy nearest configuration | Selection now uses eligible active staff, lowest open-enquiry workload, pending calls as secondary sort, then least-recently assigned rotation; no configured cap by default; no eligible person means unassigned + alert | No concurrent multi-process stress test. Some legacy create/import assignment paths are not unified into one transaction-backed service. |
| Manual reassignment | Existing dialog/API, but permitted a reasonless request and some paths could fall back too broadly | API requires a reason for named assignment, verifies eligible Sales Engineer and availability, and records the reason in assignment history. Dialog now collects that reason. Candidate API uses the same eligibility function. | Isolated API test covers missing reason, invalid role, valid target and recorded reason. No multi-process race test. |
| Language barrier | Existing language reassignment workflow | Existing branch-first/state-second handover, eligibility, task transfer, pending queue, and retry preserved | Prior isolated tests verify history/stage preservation and retry. Language proficiency is a manually maintained profile value, not independently verified. |
| First-contact SLA | Assignment-time deadlines and overdue detection/escalation exist | Preserved | Configurable pre-deadline reminders and a complete reminder/escalation event history are not implemented. Current SLA setting is Super Admin controlled. |
| Failed captures | Existing persistent queue/retry/recovery | Preserved | Some malformed email remains mailbox retry/manual sender review; external provider retrieval is unavailable without provider APIs/credentials. |
| Exception queues | Eight queues including unassigned, overdue, missing details, duplicates, missed calls, new, failed captures, language reassignment | Preserved; Inside Sales actions remain available for exception handling and assignment | Location verification, invalid-enquiry review and a distinct assignment-exception queue are not complete. |
| Dashboard/reports | Existing live counts, source/state/engineer reports, assignment history, date range | Preserved | Missing requested state/city/engineer/status filters, city report, recovered-capture report, SLA performance report, and Inside Sales scheduled daily digest. |
| Role permissions | Inside Sales had call/technical/quotation capabilities in some backend paths | Calls, tasks, technical writes, requirement edits, and quotation writes are now blocked at API/router level; read-only activity history remains available | Direct API tests pass for the covered paths. Discount/order approval endpoints should still receive a dedicated end-to-end audit before completion. |
| UI usability | Existing CRM Enquiry Desk and assignment modal | Assignment dialog now shows the reason field. Inside Sales no longer sees call actions on the desk. Existing layout remains responsive at 390 px in the browser suite. | No full non-technical usability redesign was performed. Cleanup proposals below are recommendations only; nothing was destructively removed. |

## Files changed in this continuation

- `services/inside-sales-policy.js` — allow read-only GET history while rejecting Inside Sales mutations.
- `services/calling-policy.js` — remove Inside Sales from the call-capable role list and update the permission description.
- `services/lead-duplicates.js` — normalize and match email addresses in duplicate review.
- `routes/leads.js` — remove Inside Sales technical-write allowance; require manual assignment reason; restrict named targets to eligible, available Sales Engineers; eliminate the last broad assignment fallback when restrictions have no match.
- `routes/settings.js` — treat legacy nearest assignment configuration as least-workload to keep behavior and suggestion labels aligned.
- `public/index.html`, `public/js/app.js` — collect and submit the manual assignment reason.
- `test/inside-sales-exception-workflow-verification.js` — verify email duplicates, read-only activity boundary, and reassignment reason/eligibility behavior.
- `test/inside-sales-desk-verification.js`, `test/enquiry-desk-browser.test.js` — align desk tests with Inside Sales’ read-only calling boundary.

No schema migration was needed for this continuation. Email matching uses the existing `leads.email` column; assignment explanations use the existing `assignment_history.detail` field. Existing project changes outside this continuation were preserved.

## Cleanup recommendations — not applied destructively

| Feature | Purpose | Recommendation | Reason |
|---|---|---|---|
| Existing Enquiry Desk | Monitor incoming work and resolve exceptions | Keep | It already groups the main exception queues. |
| Failed Captures and Language Reassignment queues | Recover intake and handovers | Keep | These are exception-only workflows; successful records should not require manual handling. |
| Legacy full enquiry list | Search and inspect records | Keep and simplify later | It is still the detailed record view and is used by other roles. Do not remove without approval. |
| Separate source/machine filters | Narrow queue views | Keep; consider merging with location/engineer/status filters | Avoid adding a second filtering panel. |
| Missed-call queue actions | Call-back handling | Keep for call-capable roles; hide from Inside Sales | The role policy reserves customer calling for Sales Engineers and service roles. |
| Branch-first language handover behavior | Find a suitable language speaker | Keep | The spec calls for branch-first and same-state fallback. |
| Legacy nearest-distance assignment setting | Previously configured assignment method | Remove from the interface only after owner approval and a migration plan | It conflicts with the newly requested lowest-workload primary selection. Existing stored values are safely ignored by code now, but the setting/UI cleanup is not destructive in this change. |
| Duplicate GST matching | Detect shared legal entities | Keep | It complements phone and email matching. |
| City master maintenance UI/import | Maintain verified coverage/location data | Future / implement before full rollout | Current source data needs provenance, update cadence, and review controls. |

No features/routes/tables/integrations were removed or disabled as cleanup.

## Test results

All tests used the repository's isolated disposable test database and local test server. No real messages were sent.

| Suite | Result |
|---|---:|
| `test:inside-sales-exceptions` | 29 passed, 0 failed |
| `test:inside-sales-desk` | 11 passed, 0 failed |
| `test/enquiry-desk-browser.test.js` | 22 passed, 0 failed; includes 390 px layout and no browser console/request errors |
| `test:routing-verification.js` | Passed; state/product routing, availability, SLA rotation, service and AMC regressions all reported PASS |
| `test:role-access` | 142 passed, 0 failed |
| `test:wrapup` | Passed; Sales Engineer call-disposition regression exited successfully |
| `test:requirement-machine` | 29 passed, 0 failed; Sales Engineer requirement and machine-compatibility workflow retained |
| JavaScript `node --check` | Passed for changed service, routes, UI script and exception test |

The first isolated attempt could not spawn its local child process under the default sandbox (`spawn EPERM`). The same test was rerun with the approved local-process permission and passed. One intermediate run exposed stale desk expectations that Inside Sales should place calls; tests were updated to the explicit new role policy and passed. The role-access test printed a temporary-directory cleanup `EPERM` after all 142 assertions passed; it did not affect the test result.

## External integration configuration

- **Website, IndiaMART, JustDial, WhatsApp, Alibaba/social providers:** existing routes remain in place. No live provider delivery was verified in this task.
- **Google Ads:** direct Google Ads OAuth ingestion is not verified/implemented. Configure a provider lead-form webhook or approved bridge, map fields to the existing authenticated endpoint, and set the production secret.
- **Meta/Facebook/Instagram:** mapped lead payloads are supported by the existing webhook adapter. Direct Meta leadgen-ID lookup requires Meta app/page/form credentials and provider permissions; not configured or verified.
- **Email:** existing IMAP poller requires mailbox host, TLS/port, credentials, mailbox selection, enablement and `IMAP_ENCRYPTION_KEY`; live server not verified.
- **Dealer referrals:** existing portal path needs a dedicated end-to-end test before claiming automatic capture is complete.

## Manual test guide for a controlled local demo

Use test accounts and clearly labelled fake customers only.

1. Open **Enquiries** as Inside Sales. Confirm the desk shows summary counts and exception queues. Open an enquiry; its call history should be readable, with no call-logging action.
2. Create a fake enquiry using **New Enquiry** with a unique fake phone/email and a known city/state/product. Confirm it appears once, and that assignment selects an eligible available Sales Engineer with the lowest open-enquiry count.
3. Create a fake repeat using the same email but a different phone. Confirm it enters Possible Duplicates and no records are merged. Review it as duplicate or not duplicate and confirm the review is saved.
4. Open **Assign** for an unassigned fake enquiry. Select an eligible engineer and try to confirm without a reason; it should ask for one. Enter a reason and confirm; the new owner and assignment-history reason should be visible.
5. Try selecting a person from another role/state/product coverage using the API or tampered browser request. The server should reject it; do not rely only on the dropdown.
6. Mark all eligible engineers unavailable in a disposable test setup. Submit a fake enquiry. Confirm it remains Unassigned, appears in the queue, and the appropriate manager alert is created. Restore availability afterward.
7. As a Sales Engineer, open the enquiry and record a call/technical requirement using normal permitted controls. Confirm Inside Sales can read the saved history but cannot change it.
8. If a test provider endpoint is configured, submit the exact same fake external reference twice. Confirm only one enquiry is created. For provider setup without credentials, record the integration as not connected; do not simulate a live provider success.

## Remaining work before acceptance

1. Structured multi-state/multi-city employee coverage with state-dependent selectors and a safe migration from legacy free text.
2. Location Verification queue with verified master import/update process, ambiguous-location handling, and audited correction flow.
3. Basic customer-detail correction API for Inside Sales (name, phone, email, company, city, state), with before/after audit and reason/source.
4. Required-reason invalid enquiry flag queue without deleting or changing qualification.
5. Configurable pre-deadline SLA reminders, reminder history, manager/Inside Sales recipients, and end-to-end verification.
6. State, city, engineer and status filters; city report; failed/recovered report; SLA report; scheduled authorised Inside Sales daily summary.
7. Explicit auto-assignment concurrency test and consolidation of all assignment entry paths under one transaction-safe service.
8. Dedicated permissions audit for Inside Sales attempts at discount approval, quotation approval and order approval routes.
9. Provider configuration and real sandbox delivery verification for Google Ads, Meta, Email and Dealer referrals.
10. Full-panel non-technical usability review and a comprehensive full manual/browser crawl.

Until these gaps are addressed and tested, the panel is suitable for **controlled local manual testing**, not final production acceptance.
