# Inside Sales Batch 5 — Assignment concurrency and unified service

**Date:** 10 December 2026  
**Scope:** backend enquiry assignment and reassignment reliability. No deployment, commit, or push was performed.

## Result

Sales Engineer enquiry assignment now uses one shared service for applicable creation, automatic, management, reassignment, rotation, and employee-handover paths. The service checks the latest structured coverage and availability while holding a SQLite immediate write transaction, then commits the owner, fairness timestamp, SLA cycle, and assignment history together. Notifications and external audit writes run after that lock is released.

## Assignment entry-point audit

| Entry point | Implementation / status |
|---|---|
| Website, social/provider webhooks, supported marketplace webhooks, WhatsApp and email ingestion | `routes/webhook.js` `ingestLeadRecord` now rechecks the existing external-reference key under the assignment transaction, creates the enquiry and runs shared Sales Engineer eligibility/assignment atomically. The existing unique `external_lead_id` index remains the final duplicate guard. |
| Manual phone, walk-in, exhibition, referral and dealer enquiry creation | `POST /api/leads` creates and assigns within one immediate transaction. An explicitly selected owner is revalidated; dealer attribution no longer bypasses Sales Engineer coverage. |
| Spreadsheet import | `routes/import.js` checks the existing phone duplicate rule again under the transaction, creates and assigns with the shared service, records an unassigned reason, then notifies after commit. |
| Failed-capture recovery/retry | Re-enters `ingestLeadRecord`; the same source external ID check prevents a second lead. |
| Automatic unassigned queue sweep | `services/auto-assign.js` reloads each lead under the lock, infers state only where supported, checks strict structured coverage, persists the reason when it cannot route, and alerts authorised managers after commit. |
| Missing-details completion | `services/lead-details-intake.js` calls the shared assignment service after details are complete. |
| Manual assignment and bulk assignment | `/api/leads/:id/assign`, state-head reassignment, sales-manager reassignment, and bulk assignment use the shared selection/target validation and atomic history write. Manual requests still require a reason. |
| Language Barrier reassignment | `services/language-reassignment.js` filters by language and strict structured territory, then revalidates and commits lead/task/handoff changes under the same write-lock protocol. |
| No-answer and call-disposition rotation | Both rotation paths use the shared candidate ranking and atomic owner/history update. Disposition persistence rechecks the current owner before it commits. |
| First-contact SLA breach reassignment | The sweep re-reads the open lead under the lock, excludes the current owner, assigns an eligible replacement or records the exhausted state, and transfers open tasks in the same transaction. Notifications follow commit. |
| Employee deactivation/suspension handover | `services/leaver-handover.js` selects another eligible Sales Engineer. If none is available, it releases the lead to Unassigned with a reason and history event instead of assigning it to an ineligible manager. |
| Service complaints, AMC and service visits | These use separate Service Engineer/ticket assignment workflows. They do not use the Sales Engineer selector. A prior cross-write that could make a Service Engineer the owner of a linked sales enquiry has been removed; service ticket ownership remains unchanged. |

## Selection and transaction rules

1. Read the lead and verified state/city/product while inside `BEGIN IMMEDIATE`.
2. Filter active Sales Engineers through structured coverage, current availability/attendance, product family, and existing eligibility rules.
3. Rank by open enquiry workload, pending calls, then least-recent assignment.
4. Do not use nearest distance to override eligibility. Do not add a workload cap; an existing configured cap is still respected if present.
5. Update ownership with a compare-and-set condition. Insert exactly one assignment-history row and update the fair-rotation timestamp and SLA cycle in the same transaction.
6. If nobody qualifies, leave the enquiry unassigned, preserve its customer data, store the reason and notify an authorised manager/super-admin after commit.
7. Use the existing webhook external-reference unique index for capture idempotency. No second webhook deduplication system was added.

`db/index.js` sets `busy_timeout=5000` on each database connection. `BEGIN IMMEDIATE` serializes the workload/eligibility read against other SQLite writers, including independent application connections. The transaction contains no network send. A database error rolls back owner, history, SLA-cycle and fairness updates together.

## Database change

- Added nullable `leads.assignment_failure_reason` to `db/schema.sql`.
- Added a startup `PRAGMA table_info(leads)`-guarded `ALTER TABLE ... ADD COLUMN` in `db/index.js` for existing databases. This is additive and does not rewrite financial or enquiry records.
- No live or shared development database was migrated. Verification ran only against disposable test databases. The isolated tests exercised the new schema; a separate copy of a historic pre-migration database was not used, so that upgrade path still needs a controlled staging check.
- Added `busy_timeout=5000`; no new assignment or deduplication table was introduced.

## Files changed for Batch 5

- `services/lead-assignment.js` — new shared selector and transaction service.
- `services/auto-assign.js`, `services/lead-details-intake.js`, `services/language-reassignment.js`, `services/leaver-handover.js`, `services/sales-manager.js`, `services/state-head-reassignment.js`, `services/service-manager-panel.js`.
- `routes/leads.js`, `routes/webhook.js`, `routes/import.js`, `routes/service-complaints.js`.
- `db/index.js`, `db/schema.sql`, `package.json`.
- `test/lead-assignment-concurrency-worker.js`, `test/lead-assignment-concurrency-verification.js`, `test/sla-escalation-verification.js`.

The SLA test fixture now supplies verified structured cities/product coverage and the required manual assignment reason. Its assertions were retained.

## Verification

All passing tests used disposable databases and synthetic data.

| Suite | Result |
|---|---:|
| New worker-thread concurrency verification | **22/22** — 40 enquiries through two independent worker threads; balanced 20/20 assignments; contested same-lead assignment; manual/automatic race; one owner notification; capture replay; rollback; strict location/product/role/active/availability checks; availability and coverage changes during a blocked assignment; leaver handover and no-eligible release. |
| `test:routing` | **18 checks passed** — state/product routing, workload, automatic reassignment, service and AMC routing. |
| `test:wrapup` | **22/22** — call dispositions, no-answer rotation and API permission checks. |
| `test:sla-escalation` | **31 checks passed** — SLA snapshots, customer contact, breach reassignments, task transfer, manager notifications, availability exclusion, exhaustion and mandatory-reason manual assignment. |
| `test:inside-sales-location-corrections` | **50/50** — includes structured location, coverage-dependent SLA and reminder checks. |
| `test:inside-sales-exceptions` | **13 workflow assertions passed**, then harness failed when it attempted to spawn its server (`spawn EPERM`). |
| `test:language-handover` | Could not start: `spawn EPERM` before assertions. |
| `test:inside-sales-desk` | Could not start: `spawn EPERM` before assertions. |
| `test:role-access` | Could not start: `spawn EPERM` before assertions. |
| `test:service-lifecycle` | Could not start: `spawn EPERM` before assertions. |
| `test:amc-lifecycle` | Could not start: `spawn EPERM` before assertions. |
| JavaScript syntax checks | **16/16 changed JavaScript files passed** with `node --check`. |

The `spawn EPERM` failures are test-harness/process-start restrictions in this environment; they do not establish a product pass. Those suites must be rerun in a runner that can spawn their local HTTP server.

## Remaining limits and controlled manual checks

- No HTTP/browser E2E crawl completed in this environment. The direct API and service-level tests passed where run, but the browser/route suites listed above remain unverified because their child server could not start.
- Verify a legacy database copy in staging: inspect the new `leads.assignment_failure_reason` column after startup and verify that existing owners/history are unchanged.
- On a controlled test account, create one enquiry from a supported webhook source and one through manual capture; confirm one history event, the expected eligible owner, and exactly one assignment notification.
- Try an inactive, on-break, wrong-city, wrong-state, wrong-product and non-Sales-Engineer manual target; each must be rejected. Then remove all eligible engineers and confirm the enquiry remains visible as unassigned with a reason and authorised alert.
- Run simultaneous real HTTP requests in a staging copy once the child-process harness can run; this verification used independent Node worker threads and database connections, not a multi-host load test.

**Readiness:** backend transaction and concurrency behavior is verified on the isolated worker harness. Do not call the complete Inside Sales regression finished until the blocked route/browser suites and the legacy-database staging check pass.
