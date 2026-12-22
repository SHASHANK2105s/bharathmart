# Sales Engineer Panel Implementation Report — 2026-10-13

## Summary

This pass made a narrowly scoped correction to the existing Sales Engineer dashboard in `public/js/app.js` and `public/index.html`. It did not build the full panel described in the master prompt. Existing navigation and workflows were left intact because this repository already contains extensive staged and unstaged changes, and role-by-role replacement behavior has not been verified in a browser.

The overview now counts unique leads needing attention, counts only sent/viewed quotations as awaiting a customer response, limits the booked-order KPI to orders whose `order_date` falls in the current local calendar month, and deduplicates same-customer callback/task work in the today KPI. SLA-risk work is prioritized above general new enquiries when both are present. These figures use existing API/cache data; no sample customer records or fabricated values were introduced.

**UAT readiness: Not ready.** The panel has not received browser/responsive verification, key workflow and role tests remain incomplete, and a date/time-zone inconsistency in the existing `/api/leads/my-work` endpoint remains unresolved.

## Requirements acceptance matrix

| Requirement | Status | Evidence and remaining work |
|---|---|---|
| Enterprise overview using real CRM data | Partial | Existing role cockpit is in `public/index.html` and `renderMyWork()`; KPI counting defects were corrected. Full visual and data review remains. |
| Authenticated employee greeting/profile | Implemented, unverified | Existing cockpit reads `currentUser`; no profile/browser check in this pass. |
| Global search across authorized customers, leads, quotes, orders and serials | Partial | `GET /api/leads/lookup-phone` is present and the integration suite found the seeded lead. Search coverage for all requested entities and all authorization scopes is not proven. |
| Actionable priority alert | Partial | Existing alert uses real `/leads/my-work` counts and links to the action queue. Overdue callbacks precede SLA risk, which now precedes new leads. Time-zone behavior and browser click-through need verification. |
| KPI definitions and scope | Partial | Unique attention leads, work due today, sent/viewed quotes, and current-month orders now have explicit counting rules. Click-through filters and figures need populated-data UI tests. |
| Today's priorities and no double counting | Partial | Existing consolidated queue groups activity by lead. The dashboard count now deduplicates callbacks/tasks by lead, with standalone tasks counted separately. Multiple distinct tasks for one lead are intentionally represented as one customer queue item. |
| Monthly targets and progress | Implemented, unverified | Existing `/rewards/targets` rendering and unconfigured-target state exist. Target zero/missing/period calculations and role visibility were not tested here. |
| Recent activity / enquiries / quotations / orders | Partial | Existing lead/opportunity tables and activity components are present. A complete unified recent activity stream and populated-state correctness were not verified. |
| Enquiry/lead ownership and lifecycle | Implemented, partially verified | Existing role routes and `/api/leads/my-work` are in use. The isolated suite verified an assigned lead is visible to its owner; colleague isolation and all mutations were not exercised by this run. |
| My Day, calling and follow-up workflows | Implemented, partially verified | Existing task/callback and calling workflows remain. The suite confirmed an empty scoped `/api/leads/my-work` response; call provider, scheduling, dedupe, and completion paths remain untested here. |
| Customer requirements and technical documents | Implemented, unverified | Existing TIDS/technical-data workflows are present in the app. Upload/download authorization and populated handoff checks were not run. |
| Approved pricing, quote creation, taxes and discount approvals | Implemented, unverified in this pass | Existing quote and price-master code is reused. No quote was present in the integration database, so pricing and approval behavior were not exercised. |
| Quote send, revision history and customer response | Partial / unverified | Existing quotation routes and UI are present. The suite returned an empty quote list; approval, send, response, revision and unauthorized-action cases still need populated isolated fixtures. |
| Deals, order booking and post-order restrictions | Partial / unverified | `/api/orders` returned an empty list in the suite. The new KPI counts scoped orders by `order_date`; conversion correctness, order detail access, and protected fulfillment mutations were not proven in this run. |
| Visits, daily tracker and authorized expenses | Implemented, unverified | Existing CRM/HRMS modules are present. This pass did not test GPS visit persistence, tracker calculations, expense caps, receipts or approvals. |
| Server-side data scope and financial restrictions | Partial | Existing route guards are present; the suite verified login tier/scope and successful owner-scoped endpoints. It did not exercise cross-owner records, discount authority, margin access, or order mutation denials with populated records. |
| Responsive, accessible UI and working actions | Not verified | No browser was run for this pass. Existing screenshots and browser scripts in the worktree are prior artifacts and are not evidence for this patch. |
| Single, non-duplicative navigation | Partial | Existing role filters hide unauthorized destinations, but both sidebar and object tabs expose overlapping destinations. This pass did not consolidate them because doing so requires role-by-role browser and regression coverage. |

Statuses distinguish present code from behavior verified by this pass. The matrix is limited to the Sales Engineer panel scope; it is not a claim that every master-prompt workflow is complete.

## Changes in this pass

- `public/js/app.js`
  - Deduplicates callback and due-task counts by lead/customer, while counting standalone tasks by task ID.
  - Counts attention leads by unique IDs across `new_leads` and `sla_at_risk`.
  - Excludes drafts from “awaiting response”; counts `sent` and `viewed` quotations.
  - Counts orders booked in the current local month using the existing `orders.order_date` field.
  - Gives SLA-risk leads priority over general new leads after overdue callbacks.
- `public/index.html`
  - Renames the due-today KPI to “Work Due Today” and clarifies its click-through.
  - Renames quote and booked-order metrics to match their counting rules.
  - Directs the attention KPI to the prioritized queue rather than filtering out SLA-risk records.
- This report is new and does not overwrite existing audit reports.

No API, service, schema, migration, permission, or authentication changes were made in this pass. The existing order list route filters records through visible lead scope for non-management roles (`routes/orders.js`). The lead work route similarly applies `visibleLeadsFilter` (`routes/leads.js`). These controls were inspected but not comprehensively security-tested here.

## Verification performed

| Check | Result | Details |
|---|---|---|
| JavaScript syntax | Passed | `node --check public/js/app.js` exited 0. |
| Diff whitespace check | Passed | `git diff --check -- public/js/app.js public/index.html` exited 0; only line-ending warnings were printed. |
| Sales Engineer HTTP integration suite | Passed, limited coverage | `node test/sales-engineer-panel-verification.js`: **29 passed, 0 failed**. Ran with `NODE_ENV=test`, isolated SQLite DB and migration backups under a unique temp root. Covered login tier/scope, empty scoped work/alerts/notifications/quotes/orders, seeded-owner lead visibility/state and lookup. Empty quotes/orders meant lifecycle and denial assertions depending on those entities were not exercised. |
| Browser/responsive/accessibility verification | Not run | No browser check was performed for the changed dashboard. |
| Full CRM regression, quotation, order and price tests | Not run | Outside this pass; do not infer from the 29 assertions above. |

### Test environment incident

An initial integration attempt failed with `spawn EPERM`. Its PowerShell command interpolated away the temp-root assignments, so the suite's migrations placed their backups in the shared system temp `backups` directory. The migration backup rotation removed **five older files** from that directory. The application database itself was isolated under a test-named temp DB path; the migration output shows the new copies were made from that test DB. No production DB path was intentionally selected. I did not try to reconstruct, delete, or rotate anything further. The subsequent successful run used a new unique temp root, and all its migration backups were confined there.

This incident is a test-process safety defect that should be addressed before further migration-running suites: make migration backup location explicitly configurable or ensure isolated DB backup paths cannot resolve to a shared backup directory, then verify this in a no-delete test. The five removed temp backups cannot be confirmed recoverable from this workspace.

## Remaining blockers and next work

1. Fix the `/api/leads/my-work` day boundary: it computes `todayStart` using local time but computes task-date `today` from `toISOString()` (UTC). Align both to the configured business time zone and add boundary tests.
2. Add deterministic populated fixtures for callback/task deduplication, SLA overlap, quotation sent/viewed/draft/approval, and orders booked before/within/after the month boundary. Test the dashboard's displayed values and click-through behavior.
3. Extend isolated HTTP tests for cross-owner lead/customer/quote/order access, unauthorized quote/discount/order mutations, allowed price source, approval and revision history.
4. Complete workflow coverage for technical requirements/documents, visits, DSR, expenses and service/spare enquiry entry points.
5. Run role-by-role browser checks at desktop, tablet and mobile widths, including accessible names, keyboard focus, loading/error/empty states, and all visible actions.
6. Review sidebar plus object tabs against each supported role's required destinations before consolidating repeated navigation.
7. Resolve the documented role hierarchy mismatch: `TECHNOPAC_CRM_ROLE_MAPPING_2026-10-07.md` states a five-role architecture, while current `services/rbac-discount-engine.js` contains a broader role catalog. Confirm the current approved role model before changing visibility or permission behavior.

There are no database migration requirements from the code changes in this pass. The working tree already contains extensive staged, unstaged and untracked work; nothing was staged, committed, reset, cleaned, or reverted. The implementation is not production-ready and should not be called complete based on this dashboard correction or the limited HTTP suite.
