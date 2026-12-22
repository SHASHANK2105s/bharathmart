# Inside Sales Batches 2 and 3 — Location, Corrections and First Contact SLA

Date: 10 December 2026

## Batch 2 implementation

The existing Enquiry Desk and Batch 1 structured Sales Engineer coverage are reused. The verified city list now also feeds structured coverage options; new locations are held for Super Admin approval before assignment can use them.

Location assessments use the existing curated city-centre rows from `data/geo/india-places.tsv`. A PIN is considered verified only when its GeoNames taluk/district value matches an already curated verified city. Other post-office names are not promoted as cities. Unknown, ambiguous, missing, mismatched or conflicting city/PIN values remain in the review queue; suggestions never overwrite captured values.

New additive tables are created lazily by the service: `india_location_master`, `india_location_aliases`, `india_location_pins`, `india_location_import_queue`, `lead_location_verifications`, `lead_customer_corrections`, `lead_invalid_enquiry_events`, and `lead_assignment_exceptions`. No lead or financial data is deleted. Import updates are staged, approved/rejected with a reason, provenance and last-updated date, and audited. Duplicate city rows, aliases that resolve to another city, and PINs already mapped elsewhere are rejected.

Inside Sales can verify a city/state, request more location checking, correct name/phone/email/company, flag an enquiry invalid and reverse that flag. Each correction requires a source and reason. Phone strings are stored as entered. Duplicate detection flags records for human review; the service does not merge them. Technical fields, calls, qualifications, quotations, discounts, orders, service and AMC data are outside the correction allowlist. Location correction updates `city`, `state`, `branch`, and the branch identifier but never reassigns the Sales Engineer; an out-of-coverage owner creates an exception and manager notification.

Invalid flags are append-only events rather than a changed sales status. Missing-details enquiries cannot be flagged invalid. The original qualification and history remain unchanged.

## Batch 3 implementation

The existing `assigned_at`, `sla_hours`, `sla_deadline`, and `first_contacted_at` fields remain the source of truth for legacy assignment/contact flows. `recordAssignment` now opens an SLA cycle at the assignment timestamp. Reassignment closes an active cycle and opens a new one; prior completed or breached cycles remain stored. Viewing an enquiry and assignment notifications do not set first-contact time. Existing logged call, WhatsApp, email, meeting and visit interactions continue to set `first_contacted_at` through their established endpoints.

Super Admin settings are at `/api/settings/lead-first-contact-sla` (GET, PUT). A blank deadline override uses the existing source/product deadline. Reminder intervals are minutes before the deadline. Overdue notifications always go to the assigned employee; configured role recipients are added when manager escalation is enabled. Only in-app CRM notification delivery is connected. The notification history records trigger, recipient, type, delivery state and failure/suppression reason. Working hours and working-day calendars are not connected; current deadlines use elapsed time. The existing legacy overdue reassignment still runs when SLA monitoring is enabled.

The Enquiry Desk reports assignment cycles, within/after-SLA contact, still-overdue counts, average first-contact duration, employee/source/date breakdowns through the payload and `/api/enquiry-desk/first-contact-sla-report`.

## Files changed for this work

- `services/verified-india-locations.js`
- `services/inside-sales-corrections.js`
- `services/lead-first-contact-sla.js`
- `services/sales-engineer-coverage.js`
- `services/enquiry-desk.js`
- `routes/admin.js`
- `routes/enquiry-desk.js`
- `routes/leads.js`
- `routes/notifications.js`
- `routes/settings.js`
- `server.js`
- `public/js/desk-ui.js`
- `public/js/app.js`
- `public/css/desk.css`
- `public/index.html`
- `package.json`
- `test/inside-sales-location-corrections-verification.js`
- this document

The application creates the additive tables at runtime; `db/technopac.db` was not edited by this work.

## Verification and current limits

JavaScript syntax checks passed for changed services, routes, browser scripts, server entry point and the new verification suite. `npm run test:inside-sales-location-corrections` passed **50/50** using an isolated disposable database and an in-process HTTP test server. Coverage includes location classification/import/correction, audit and scope rules, invalid flag/reversal, duplicate phone/email review, assignment exceptions, Super Admin SLA configuration, assignment-cycle timing, reminders, overdue notifications, deduplication, call-disposition resolution, reassignment history and reporting.

The existing `npm run test:inside-sales-desk` regression could not start its child test server (`spawn EPERM`). The safe preview started on port 5056 using a read-only copy of the development DB with outbound email/WhatsApp disabled, then was stopped. Browser crawl could not launch Chrome (`spawn EPERM`), and the `agent-browser` CLI is not installed. No browser screens or clicks were manually verified here; the isolated API pass is not a substitute for browser verification.

## Manual verification checklist

1. Sign in as Inside Sales, open the Enquiry Desk, choose Location Verification, check a suggestion against the customer, and save with a reason. Confirm the original and new values appear in Review History.
2. Correct a customer name/phone/email/company. Confirm formatting in the phone value is preserved and a possible duplicate appears for human review without merging.
3. Flag a known spam/test enquiry with a reason, confirm it remains in the CRM and retains its qualification, then restore it with a second reason.
4. As Super Admin, stage a new city update and confirm it is absent from city selection until approval. Reject an alias collision and check it stays pending.
5. Configure a short disposable first-contact deadline and reminders. Verify the owner receives one reminder, overdue notifications go to configured roles, and repeated sweeps do not duplicate events.
6. Record a permitted customer interaction, confirm the SLA cycle resolves as within/after deadline, then reassign another lead and confirm the previous cycle remains in history.

No changes were committed, pushed or deployed. No live database tests or real customer contact were performed. Batches 2 and 3 have focused isolated API verification, but remain **not fully complete** until the existing regression suites and browser checks run successfully in an environment that can launch their child server and Chrome processes.
