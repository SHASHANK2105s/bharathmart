# Sales Engineer Panel QA — 8 Dec 2026

## Summary

Reproduced the New Enquiry header action in the isolated Chrome browser suite. The button opens the enquiry modal; it does not navigate to a separate page. Website / form enquiries require an operating state. The server already enforced that requirement, but the form did not explain it before submit. Added a matching client-side check and clearer state label. Reopening the form now clears a stale validation warning.

The Home tile counts enquiries still awaiting a first call, while the Enquiries ribbon counts lifecycle stages. A lead assigned to its Sales Engineer correctly appears under **Assigned**, not the unassigned **New** stage. Renamed the Home tile to **Uncontacted enquiries**, added an **Uncontacted** count to the Enquiries ribbon, and made both open the same first-call queue. The lifecycle **New** and **Assigned** counts remain status based.

The panel and related inbound workflows were verified against disposable SQLite databases. No live CRM server, customer records, or production databases were changed.

## Changes in this QA pass

- `public/js/app.js`: prevent non-phone enquiry submission until a supported state is selected; focus the state selector and show the existing inline error. Clear old enquiry-save errors when the modal opens.
- `public/index.html`: explain the state requirement beside the State selector.
- `public/js/se-today-ui.js`, `public/index.html`, and `public/js/app.js`: label the Home count as uncontacted enquiries, add the matching Enquiries ribbon count, and route both to the not-called queue.
- `test/sales-engineer-crm-workflows-browser.test.js`: exercise the header click, missing-state validation, successful save to the API/database, modal close/error reset, and matching Home and Enquiries uncontacted counts/navigation for an Assigned lead.

## Verification results

| Test | Result | Coverage |
|---|---:|---|
| `sales-engineer-crm-workflows-browser.test.js` | **43/43** | Header action, enquiry validation/save, Home and Enquiries uncontacted count/navigation, visit workflow, customer timeline/deep links, quote document/share link, tablet/mobile overflow, console errors |
| `sales-engineer-panel-verification.js` | **29/29** | Login, self-only scope, My Work, alerts, notifications, enquiry lookup, quote/order access |
| `sales-engineer-order-handoff-verification.js` | **36/36** | Quote acceptance to order, technical data inheritance, approval gates, scope and idempotency |
| `sales-engineer-email-meeting-actions-verification.js` | **6/6** | Email/meeting activity creation, persistence, timeline, scope and input validation |
| `sales-engineer-email-meeting-actions-browser.test.js` | **9/9** | UI logging and persistence; no failed browser requests or console errors |
| `sales-engineer-calling-followup-verification.js` | **30/30** | Call outcomes, callback/task creation, reschedule/completion, deduplication, permissions |
| `sales-engineer-technical-video-verification.js` | **11/11** | Upload type/signature, size, lead scoping and download restrictions |
| `sales-engineer-assigned-amc-dealer-verification.js` | **13/13** | Assigned-record scope, safe field exposure, AMC renewal, forbidden writes |
| `sales-engineer-assigned-amc-dealer-browser.test.js` | **8/8** | AMC/dealer screens, read-only boundaries, mobile layout, requests and console |
| `sales-engineer-mnc-verification.js` | **31/31** | Enquiry, call follow-up, TIDS, quote approval, simulated WhatsApp quote/response, order, visit and expense workflows |
| `sales-engineer-field-visit-integration.test.js` | **29/29** | Visit scheduling, GPS start/completion, follow-up transaction, idempotency, ownership |
| `sales-engineer-browser-and-data-audit.js` | **64/64** | Dashboard states/data, CRM service/spare requests, check-in/out, scope and browser errors |
| `website-wizard-enquiry-verification.js` | **21/21** | Website enquiry receive/mapping, assignment, idempotency and technical details |
| `phone-call-enquiry-verification.js` | **12/12** | Phone intake, lookup, call notes/disposition, callback task, duplicate handling |
| `whatsapp-webhook-verification.js` | **38/38** | Synthetic webhook handshake, quote responses, inbound message handling and cleanup |
| `telephony-status-callback-verification.js` | **4/4** | Callback URL/token composition for test values; no actual calls placed |
| `sales-engineer-quote-inheritance-verification.js` | Exit **0** | Process succeeded but emitted no test summary, so no assertion count is claimed |

All listed tests used isolated test data. Some Windows suites reported `EPERM` while deleting their temporary test directory after their assertions had passed.

## External-delivery limits

These checks do not prove that a real customer received an email, WhatsApp message, or phone call. Tests use local logging or synthetic webhook payloads; no external messages or calls were made. The WhatsApp webhook test warned that its isolated environment has no app secret configured, so signature verification was off in that test run. Production webhook authenticity depends on configuring the real app secret and should be checked separately in the deployed environment.

The browser-testing CLI skill was not installed and package download was unavailable from the offline npm cache. Existing repository Chrome/CDP suites were used instead. The owner’s already-running `localhost:5000` browser session was not touched; results are from isolated local test servers.

## How to use the form

Click **+ New Enquiry** to open the modal. For website/referral enquiries, select a Technopac operating state before saving. Phone Call source is exempt from the state requirement. On success, the CRM saves the enquiry and closes the modal.
