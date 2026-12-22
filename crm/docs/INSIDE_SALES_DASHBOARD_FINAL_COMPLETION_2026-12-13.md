# Inside Sales Dashboard — Final UI and Functional Corrections

**Date:** 13 Dec 2026  
**Scope:** Inside Sales dashboard, its shared enquiry queue filters, and the global unread notification badge.

## Management summary

The Inside Sales dashboard now follows the supplied reference: six summary cards, a three-column attention area, compact funnel/source/state/city charts, contact SLA status, daily receipts, assignment summary, and recent activity. Pending work stays visible when the reporting dates change. Product and employee scope carry through to the queue and report views. The notification bell now counts unread CRM notifications, while the separate attention list keeps its own alert total.

No live business records were changed. All browser evidence was captured against fictional rows in a disposable isolated database. No commit, push, or deployment was made.

## Before and after

The [functional audit](INSIDE_SALES_DASHBOARD_FUNCTIONAL_AUDIT_2026-12-13.md) recorded a dashboard with eight generic tiles and date-bound exception counts. Old unresolved enquiries could disappear when the selected period changed. The analytics area used a loose chart grid and did not distinguish SLA assignment cycles from unique enquiries. The global bell used the alert count instead of the unread notification count.

The updated dashboard presents the six requested summary metrics in one row on desktop, keeps pending exceptions independent of the report date range, and labels SLA-cycle and enquiry-cohort measures. The desktop view was captured at all five requested widths using the same isolated fictional fixture. No horizontal page overflow was detected at those widths.

## Metric definitions

| Dashboard item | Definition |
| --- | --- |
| Total Sales Enquiries | Distinct sales enquiries received within the selected IST date range and current filters. Service and AMC requests are excluded from the Inside Sales cohort. |
| Received Today | Distinct sales enquiries created during the current IST calendar day, independent of the selected date range, with the other current filters applied. |
| Assigned Enquiries | Distinct enquiries in the selected created-date cohort that have a successful assignment event during the selected period and a current Sales Engineer. |
| Automatically Assigned | Distinct enquiries in that cohort whose latest successful assignment event in the selected period is automatic. |
| Manually Assigned | Distinct enquiries in that cohort whose latest successful assignment event in the selected period is manual. The latest event makes automatic/manual mutually exclusive; repeat assignment events do not increase enquiry totals. |
| Waiting for Assignment | All currently open, unassigned sales enquiries in scope, regardless of created date. Duplicate-held, details-missing, and non-sales requests remain in their dedicated queues. |
| Attention queues | Current unresolved rows for each queue using employee visibility and applicable source, state, city, product, engineer, and status filters. The report date range does not apply. Queue cards and opened lists use the same service filters. Missed-call monitoring is also date independent so older calls remain available. |
| Funnel | Unique enquiries received in the selected period. Assigned means a current owner exists; Contacted means a first-contact timestamp or outcome exists; Quoted means a quotation is linked or lead status is quoted/won; Won means lead status is won. |
| First Contact Status | Assignment SLA cycles in the selected period, based on the configured first-contact SLA. The panel labels cycles explicitly; this is separate from the overdue unique-enquiry queue. |
| Daily Enquiries Trend | Enquiries by creation date in the selected period, using IST day boundaries and retaining zero-count dates. |
| Assignment Summary | Distinct assigned enquiries for the selected created-date cohort, grouped by current engineer. Automatic/manual use the same mutually exclusive assignment classification. Waiting is all-time open work. |
| Recent Activity | Genuine enquiry receipt and assignment history events in the selected period. Receipt rows show the source under Activity; assignment rows show the employee separately. Reassignment history is retained. |
| Notification bell | Count of unread in-CRM notifications from `/notifications/unread-count`. The alert list count remains separate. |

## Date and queue behavior

The dashboard’s report period remains limited to the existing maximum of three months. It scopes period performance, funnel, source/state/city breakdowns, assignment cohort metrics, SLA cycles, and receipt trend. “Received Today” always uses today’s IST date.

The attention queues ignore that date range so yesterday’s unresolved work remains visible today. Applicable non-date filters and role visibility still apply. This behavior is implemented in the shared enquiry desk so dashboard counts and queue results come from the same built queue payload. Product is included in dashboard, desk filters, reports, and CSV export parameters.

## Changed files

- `services/inside-sales-panel.js` — six database-derived cards, distinct assignment classification, IST “Received Today”, status- and current-owner-consistent unique assignment lists, activity employee/source fields.
- `services/inside-sales-analytics.js` — product-aware filtering and product options; item-level Service/AMC report rows omitted for Inside Sales while aggregate counts remain.
- `services/enquiry-desk.js` — date-independent operational lead cohort for pending queues and missed-call monitoring; non-date filters and scoped records retained.
- `public/js/three-panel-ui.js` — dashboard layout, cards, charts, exception navigation, cycle labels, refresh action, wired product report filter. Removed the obsolete shadowed renderer.
- `public/css/three-panel.css` — scoped dashboard layout and responsive styling.
- `public/js/desk-ui.js` — carries the product filter into actionable queues and CSV exports.
- `public/js/app.js` — separates alert-list totals from the unread notification badge.
- `public/index.html` — cache versions for the changed CSS and JavaScript assets.

Existing assignment history and business permission checks were preserved. No call, quote, order, payment, Service, or AMC execution permission was added.

## Verification

Static syntax checks passed for the changed JavaScript files (`inside-sales-analytics.js`, `enquiry-desk.js`, `inside-sales-panel.js`, `three-panel-ui.js`, `desk-ui.js`, and `app.js`).

Isolated regression results:

| Suite | Result |
| --- | ---: |
| Inside Sales Batch 4 (final rerun) | 23/23 passed |
| Inside Sales exception workflow (final rerun) | 29/29 passed |
| Inside Sales location corrections | 50/50 passed |
| Inside Sales no-calling | 18/18 passed |
| Three-panel journeys (final rerun) | 43/43 passed |
| Inside Sales work-lock browser | 19/19 passed |
| Inside Sales workflow-corrections browser | 23/23 passed |
| Three-panel backend | 61/62 passed |
| Three-panel browser | 69/72 passed |

The four reported failures in the earlier two suites are stale dashboard assertions for the previous eight-card `.tp-card` renderer and lowercase “Enquiry funnel” wording. The dashboard now intentionally has six cards and the new heading capitalization. Existing assertions were not changed. The browser suite reported no console errors or failed API requests, and the Inside Sales width sweep passed at 1280, 1366, 1440, 1536, and 1920.

The final isolated screenshot helper also reported no browser exceptions and no horizontal overflow at 1280, 1366, 1440, 1600, or 1920. It uses the same fictional seed as the three-panel browser suite.

## Screenshot evidence

Final dashboard screenshots with fictional data:

- [1280 px](evidence/inside-sales-dashboard-final-2026-12-13/inside-sales-fixture-1280.png)
- [1366 px](evidence/inside-sales-dashboard-final-2026-12-13/inside-sales-fixture-1366.png)
- [1440 px](evidence/inside-sales-dashboard-final-2026-12-13/inside-sales-fixture-1440.png)
- [1600 px](evidence/inside-sales-dashboard-final-2026-12-13/inside-sales-fixture-1600.png)
- [1920 px](evidence/inside-sales-dashboard-final-2026-12-13/inside-sales-fixture-1920.png)

The browser regression run also saved Inside Sales section screenshots in the same folder: `is-01-dashboard-1366.png`, `is-02-enquiries-1366.png`, `is-03-new-enquiry-1366.png`, `is-04-validation-1366.png`, `is-05-assignment-1366.png`, `is-06-followups-1366.png`, `is-07-exceptions-1366.png`, and `is-08-reports-1366.png`. These show section navigation and seeded data; the final five `inside-sales-fixture-*.png` files are the screenshots captured after the final CSS and renderer changes.

## Remaining verification gaps

The captured evidence covers the realistic fictional fixture at five desktop widths. It does **not** include separate zero-enquiry, previous-day unresolved-only, combined-filter, exception-card-opened, or post-resolution screenshots. Those state-specific acceptance cases were not claimed as visually verified. Existing API suites passed for exception workflows, location corrections, and filters, but this task did not add a new exact-count fixture test for every requested combination.

The old browser regression checks still expect eight cards and lowercase funnel wording; their selectors/expected card count need a future test-maintenance update before they can serve as a green UI regression for the new six-card design. This change intentionally left their assertions untouched.
