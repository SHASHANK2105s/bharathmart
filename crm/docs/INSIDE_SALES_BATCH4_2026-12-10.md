# Inside Sales Batch 4 — Dashboard, Reports and Daily Summary

Date: 10 December 2026

## What changed

The existing Enquiry Desk remains the work area. The new date, source, verified state/city, Sales Engineer, status and category filters feed the dashboard, queues and reports. City choices depend on the selected verified state. Invalid state/city combinations are rejected by the API.

The dashboard keeps its existing queue cards and adds clickable monitoring figures for total enquiries, new today, automatic assignment, waiting assignment, attention items, overdue first contact, failed captures, service complaints and AMC requests. Service complaints and AMC requests open their own filtered lists. The automatic-assignment figure opens the report.

The report section now includes enquiry breakdowns by source, state, city and status; automatic/manual assignment totals, current open workload and unassigned count; first-contact SLA results; failed-capture reasons, attempts and recovery; duplicate/location/correction counts; and service/AMC received, pending, routed and overdue counts where the source records provide them.

CSV export uses the same filters as the report. It contains aggregate report rows, does not modify enquiries or assignment, checks the existing `enquiries_leads` export permission and writes the existing export audit entry.

Super Admin can configure a daily Inside Sales summary time (India time), active authorised recipients, channels and enablement from **Enquiry Desk → Daily summary setup**. Each recipient's figures are built from records visible to that recipient. A persistent unique key prevents a second attempt for the same date, recipient and channel. Delivery results and provider failures appear in the summary history. The scheduled worker checks every five minutes.

## Report fixture used in verification

The disposable test dataset included two Karnataka enquiries for today, one out-of-state enquiry, one Karnataka enquiry from the prior day, assignment events (automatic and manual), one within-SLA cycle, one failed capture, one possible duplicate, one pending location check, one service complaint and one AMC request. The Karnataka Inside Sales report returned two enquiries for today; combined filters for Karnataka + Bengaluru + Website + one engineer + Assigned + Sales returned one. It counted one automatic and one manual assignment, one within-SLA contact, one failed capture, one pending service complaint and one pending AMC request. The daily digest counted the actual prior-day enquiry and its automatic assignment.

The scheduled digest test recorded one sent in-app notification and one `not_configured` email result. A second sweep recorded no duplicate attempts.

## Changed files

- `services/inside-sales-analytics.js` — validated shared filters, scope-safe reports and dashboard metrics.
- `services/inside-sales-daily-summary.js` — Super Admin configuration, scoped daily figures, idempotent schedule and delivery history.
- `services/enquiry-desk.js` — filtered queues and clickable Service/AMC/Attention lists.
- `routes/enquiry-desk.js` — filtered report, CSV export, scoped SLA report and Super Admin schedule/history APIs.
- `server.js` — five-minute scheduled summary sweep.
- `public/js/desk-ui.js`, `public/css/desk.css`, `public/index.html` — filters, report sections, clickable metrics, schedule configuration, responsive layout and cache version bump.
- `test/inside-sales-batch4-verification.js`, `package.json` — isolated API/report/scheduler tests and `test:inside-sales-batch4` command.
- this document and the daily tracker.

No edits were made to `db/technopac.db`. The summary history table is created additively at runtime; configuration is stored in the existing `app_settings` table.

## Verification

| Check | Result |
|---|---:|
| Batch 4 isolated API, individual/combined filter, report, export, schedule and history assertions | 23/23 passed |
| Batch 2/3 location, correction and first-contact SLA regression | 50/50 passed |
| Existing Enquiry Desk verification | Could not start its child test server: `spawn EPERM`; no assertions ran |
| JavaScript syntax and changed-file whitespace | Passed |
| Browser screen checks | Not completed in this environment; preview/browser child process could not be launched |

The Batch 4 API tests check direct backend authorization as well as the returned data. They use a disposable database. No real email or WhatsApp was sent; SMTP was empty, and the email attempt was recorded as not configured.

## Remaining gaps

- CSV is the supported export format in this feature; XLSX is not added here.
- Live email and WhatsApp delivery requires provider credentials and remains unverified. In-app delivery is verified.
- Desktop/phone visual inspection and a full screen crawl remain outstanding because the browser child process could not launch. The CSS includes phone breakpoints, but visual responsiveness is not claimed as verified.
- Existing desk regression requires an environment that permits its local child server.

## Manual verification

1. Use a disposable database and sign in as Inside Sales. Set a date range, source, state, city, engineer, status and category together; apply filters and confirm the cards, queue and report all reflect the same selection. Change state and verify the city list changes; try an invalid city/state API combination and confirm it returns 400.
2. Click **Waiting for assignment**, **First contact overdue**, **Failed captures**, **Service complaints** and **AMC requests**. Confirm each opens the matching filtered list. Click **Automatically assigned** and confirm the assignment report opens.
3. Compare the report totals against the corresponding enquiry, assignment, SLA, failed-capture, duplicate, correction, service and AMC records. Export CSV with the same filters and confirm a `report_downloaded` audit entry appears. Confirm an account without Export permission receives 403.
4. As Super Admin, open **Daily summary setup**, select an India-time delivery time, authorised recipients and channels, then enable it. Confirm the next scheduled check writes one history row per recipient and channel. Run the sweep again and confirm no duplicate row appears. Check not-configured/failed delivery details for channels without credentials.

No changes were committed, pushed or deployed. Batch 4 has focused API/report/scheduler verification, but is not considered fully complete until visual browser checks and the existing desk regression pass in a process-enabled environment.
