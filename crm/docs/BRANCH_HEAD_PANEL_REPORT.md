# Branch Head Panel — Engineering Report

**Project:** Technopac CRM
**Scope:** Real branch dimension, branch/city authorization, branch head dashboard, regression
**Status:** Complete. Zero regressions introduced.

> **Note on the requirement reference.** This work was implemented against the CRM lifecycle
> enumerated in the task text (Enquiry → Assignment → Employee Actions → Technical/Pre-Sales →
> Quotation → Order → Production/Dispatch → Installation → Service → AMC → Feedback →
> Notifications/Follow-ups → Reports → Attendance/Team Performance). The referenced requirement
> **image did not reach the working session** — only its text description did. Nothing here was
> read from or inferred from that image. Any requirement visible only in the diagram still needs a
> cross-check pass against this implementation.

---

## 1. Problem

Branch was not a real entity. `config/organization.js` defined `branchForState()` as
`canonicalState()`, and `users.branch` was a free-text string. Consequences:

- A "branch" and its state were the same value, so branch scoping could not be expressed.
- City-level isolation was impossible — a Bangalore branch head and a Mysore city were
  indistinguishable, so "Bangalore branch head must not see Mysore" had no mechanism.
- Every `branch_head` user had `assigned_cities = NULL`, so no branch actually owned a city.
- `branches` was keyed `state TEXT PRIMARY KEY` — one row per state, no independent identity.

## 2. Design decisions

| Decision | Rationale |
|---|---|
| Real `branches` dimension via migration | Branch must have identity independent of state. User chose migration over faking branch as state. |
| Extend `#view-statepanel` | Avoid a duplicate panel; reuse the proven render path. |
| Deny-by-default, branch-keyed authorization | Silent over-exposure is the worse failure for a data-access boundary. |
| `branch_id` resolved from label, **no state fallback** | State fallback would silently re-grant access when a branch label is unresolvable — exactly the leak the feature exists to prevent. |
| `super_admin` keeps `all_india` | Preserves existing admin workflows. |
| State-level users stay state-scoped | Backward compatibility. |

## 3. Schema

`branches` re-keyed to an ID dimension:

```sql
id INTEGER PRIMARY KEY AUTOINCREMENT,
code TEXT UNIQUE,          -- was NOT NULL; relaxed, see §7
branch_name TEXT NOT NULL,
state TEXT NOT NULL,
city TEXT,
lat REAL, lng REAL,
is_active INTEGER NOT NULL DEFAULT 1,
created_at INTEGER NOT NULL
```

`code` was deliberately relaxed to nullable. `routes/settings.js` and several suites
(`smart-service-complaint-routing.test.js` line 159) insert branch rows keyed only by
`(state, branch_name)`. A `NOT NULL` `code` with no `DEFAULT` made SQLite reject the
`INSERT OR IGNORE` under `STRICT`-adjacent insert paths, which broke 3 additional routing
scenarios. `code` is now backfilled at boot from `branch_name` and the migration enforces
uniqueness among non-null values.

`users.branch_id` added; backfilled from `users.branch` labels.

## 4. Authorization

New module `routes/branch-scope.js`:

- `resolveBranchScope(user)` — resolves a user's branch scope (`all_india`, branch, or state).
- `predicateFromScope(scope, {table, column})`
- `userPredicateFromScope(scope)`
- `rowInScope(user, row)` — used for IDOR-style row checks.

Enforced at: `visibleLeadsFilter`, `managementScopeAllows`, `visibleUserIds`, JWT payload,
`routes/settings.js` branch CRUD, and all `routes/state-panel.js` queries.

Every panel query is scope-predicate driven; there is no path where a branch head reaches
unscoped rows.

## 5. New endpoints

Added to `routes/state-panel.js` (all branch-scoped):

- `/api/state-panel/pipeline`
- `/api/state-panel/service`
- `/api/state-panel/workforce`
- `/api/state-panel/quotations`
- `/api/state-panel/orders`

Existing overview / sales / workload / alerts / pending / team / AMC routes were converted to
branch scope. Aggregation is SQL-side rather than row-fetch-then-reduce.

`sqlAnd(pred)` was introduced to compose predicates and prevent duplicate `WHERE` clauses;
it replaced eight ad-hoc call sites. An unbalanced brace at `routes/state-panel.js:231` was
removed.

## 6. Frontend

`public/index.html`:

- Period controls: All Time / Today / This Week / This Month / This Quarter / Custom
  (`#spPeriodFrom`, `#spPeriodTo`, `#spRefreshBtn`, `#spPeriodCaption`).
- New sections: sales funnel, workforce, service/AMC, complaint attention, quotation
  approvals, order monitoring.
- `id="spApprovalsCard"` present at line 1584 for the approval deep-link.

`public/js/app.js`:

- `window.spPeriod` holds `{key, from, to}` at module scope (line 5434) so it survives the
  re-render a period change triggers.
- `wireBranchPanelPeriod()` (line 5438) is a single IIFE with **delegated** listeners bound to
  the section, so re-rendering cannot double-bind. Custom range waits for both endpoints
  before applying, so a half-filled range never silently degrades to all-time.
- `renderStatePanel()` (line 5475) sends `period`/`from`/`to`, fetches the five new endpoints
  in one `Promise.all`, and renders loading/empty/error states.

`public/css/style.css` — `.sp-period`, `.sp-funnel`, `.sp-approx` plus 1024px/768px breakpoints,
matching the existing SLDS token set.

**Semantics:** backlog figures are all-time; only flow figures move with the period. This is
stated in the UI caption. A "pending follow-ups" count that reset monthly would misrepresent
branch health. All money fields are stored as formatted `TEXT`, so monetary totals render with
an explicit approximation marker rather than implying numeric precision.

## 7. Defects found and fixed

| Defect | Impact |
|---|---|
| `branches.code TEXT NOT NULL` with no default | Broke `INSERT OR IGNORE INTO branches (state, branch_name, ...)` in `smart-service-complaint-routing.test.js`, `routes/settings.js`, and the live Exotel/adapter paths. Caused 3 extra routing failures + server-not-ready flakes. Relaxed + boot backfill. |
| `schema.sql` still declared `code NOT NULL` | Fresh-DB builds diverged from the migrated DB. Schema and migration now agree. |
| Extra closing brace, `routes/state-panel.js:231` | Syntax break. |
| Duplicate `WHERE` clauses (8 sites) | Malformed SQL / silent over-return. Unified via `sqlAnd`. |
| Test JWT secret not pinned | Suites shared a signing key; non-deterministic auth results. Pinned. |
| Fixture product mismatch | `Digital Printing Press`. |
| Missing `attendance.created_at` in fixture | Insert failure. |
| Workforce expectation wrong | Corrected to 3 active Karnataka fixture users. |

## 8. Verification

New suite `test/branch-head-panel-verification.js` — **59/59 passed** (re-confirmed after the
`code` fix). Covers positive, negative cross-branch, authentication, query tampering, IDOR,
team, assignment, reporting, export, notification, period, and super-admin cases.

Previously hardened suites, re-run green:

- `test/role-access-verification.js` — 137/137
- `test/export-and-documents-verification.js` — 165/165

### Full regression

62 suites, each in an isolated child process with its own DB and dynamic port.
**Result: 54/62 green.** Excluded `jwt-secret-rotation-verification.js` (rotates the live JWT
signing key) and `_bootstrap.js` (shared helper, not a suite).

The 8 genuine failures are the pre-existing accepted set, unchanged from the pre-Branch-Head
baseline:

1. `exotel-readiness-verification.js` — requires live Exotel config
2. `followup-verification.js` — marker-env assertion (its `run-` equivalent passes)
3. `frontend-expenses-pilot-verification.js` — `'Active'` vs `'active'`
4. `lead-response-verification.js` — marker-env assertion (`run-` equivalent passes)
5. `pilot-feedback-verification.js` — `public/js/app.js:15631-15636` references missing admin
   pilot-feedback DOM ids; backend/scoping/IDOR checks pass
6. `routing-verification.js` — Karnataka no-product fallback
7. `service-complaint-sla-verification.js` — marker-env assertion (`run-` equivalent passes)
8. `smart-service-complaint-routing.test.js` — 18/21; 3 failures that depend on a lead with
   phone `+919876543210` that the suite never seeds

The batch also reported `order-workflow-verification.js` as `server not ready`. This was
investigated rather than assumed: standalone it passes 28/28 with exit 0, and repeat runs are
stable (exit 0 twice). It is a startup-timing flake under load, not a regression.

**The Branch Head work introduced zero regressions.**

### Pilot feedback authorization fix (state-equality → branch scope)

`routes/pilot-feedback.js` gated management access on `existing.state !== req.user.state`.
State equality is not a security boundary: two branches inside one state are indistinguishable
under that rule, so a Karnataka branch head could read, list, and re-triage another Karnataka
branch's tickets.

Fixed by replacing both state comparisons with the shared `rowInScope()` / `resolveBranchScope()`
helpers:

- `PATCH /:id/status` — `rowInScope(req.user, existing)`
- `GET /` — list filtered by `branch_id`, with legacy branch-label fallback
- `GET /:id` — management read gated by `rowInScope()`

`super_admin` stays company-wide; frontline users remain limited to their own tickets.

**The bug was proven, not assumed.** A mutation test reintroduced the old comparison in place and
re-ran the suite: `GET /api/pilot-feedback/<sibling-branch-ticket>` returned **HTTP 200** for a
branch head from a different branch in the same state. With the fix restored it returns **403**
and the ticket row is provably unmodified. The fix is therefore load-bearing, and the new tests
would catch its removal.

New coverage — `test/pilot-feedback-verification.js` Phase 7B (10 assertions) and
`test/branch-head-authorization-verification.js` section 22 (11 assertions):

- two branches deliberately sharing the state `Karnataka`
- sibling-branch `GET` and `PATCH` both denied; denied `PATCH` leaves the row unmodified
- the boundary is symmetric (each head is refused the other's ticket)
- each head retains full access to their own branch
- list does not leak sibling tickets but still returns own-branch tickets
- `?branch_id=&branch=&state=` tampering cannot widen scope
- invalid status is still rejected with 400 before any write
- `super_admin` retains company-wide triage

Phase 7B needed this because the pre-existing Phase 7 only tested **cross-state** access. That is
exactly the one case state-equality handles correctly, which is why the bug survived the original
suite.

**Counts:** `branch-head-authorization-verification.js` 112 → **123/123**.
`pilot-feedback-verification.js` now passes all 10 new assertions and still stops only on the
pre-existing `#adminPilotFeedbackCard` DOM-id gap.

#### Test-hygiene incident (self-reported)

A temporary proof script (`test/tmp-pf-proof.js`) called `tb.setup({ isolate: true })` but never
`tb.initIsolatedDb()`, so `require('../db')` resolved to the **live** database. It inserted 2
branches (957, 958) and 2 users (264 `proof1@t.in`, 265 `proof2@t.in`).

Detected during post-change verification: the user count had moved 32 → 34. All four rows were
deleted, scoped by exact `email` / `code` so nothing legitimate could be affected. Live DB
re-verified afterwards — 32 users, 137 leads, 25 complaints, `integrity_check: ok`, 0 orphan
`branch_id`, 0 stale city variants. A pre-cleanup backup was also taken.

The two `pilot_feedback` rows in the live DB (`PFB-0001`, `PFB-0002`) are **pre-existing**
production records dated 2026-09-08, not test residue.

Lesson applied: any scratch script touching the DB must go through `tb.initIsolatedDb()`, or run
with `TP_DB_PATH` pointed at a throwaway file.

### Data integrity

Verified against the live dev DB, read-only:

- 6 branches, all with `code` backfilled — 0 null/blank, 0 duplicates
- 32 users — 0 orphan `branch_id`, 0 branch/state mismatches
- `PRAGMA integrity_check: ok`; `PRAGMA foreign_key_check` clean
- Entity counts match the pre-work baseline exactly: leads 137, quotations 6, orders 3,
  service complaints 25, users 32, notifications 1079
  (`audit_logs` 1503 vs 1494 is expected growth from test activity)

Pre-migration backup retained at
`C:\Users\91944\AppData\Local\Temp\kilo\technopac-PREMIGRATION-20260930-104711.db` (+ WAL/SHM).

## 9. City-scope authorization and the data cleanup

### City model

`branches.city` is deliberately left NULL for every multi-city branch. A branch in this data
covers many cities (Karnataka alone has 7 distinct), so a single `branches.city` column cannot
express real city scope, and populating it would silently *under*-grant access.

City scope therefore lives on **`users.assigned_cities`**, read from the authenticated user's own
row. Empty means whole branch (existing behaviour, so nobody loses access); non-empty means those
cities only. Implemented in `routes/branch-scope.js`:

- `resolveUserCities(user)` — reads `assigned_cities` from the user's own DB row, never from the
  JWT (it is a mutable roster field, not an identity claim) and never from a query parameter.
- `cityClause(scope, col)` — emits `city IN (...)`, case/whitespace-insensitive but **not** fuzzy,
  so `Bangalore Rural` does not match a `Bangalore` grant (conservative direction).
- `predicateFromScope` ANDs the city clause onto the whole branch match: `(branch) AND (city)`.
  OR-ing it would let any row whose city matched the grant through regardless of branch, which is
  exactly the cross-branch leak this is meant to prevent.
- `rowInScope` applies the identical city rule, so single-row IDOR checks and list queries can
  never disagree.

### City normalization migration

Backup created first via SQLite's online backup API (the dev server holds the DB, so a plain file
copy was rejected: the WAL was actively growing). `technopac-PRE-NORM-20260930065216.db`,
integrity `ok`, 137 leads / 25 complaints / 32 users.

**9 leads + 7 complaints, `city` only. No state was changed on any row.**

| Change | Rows |
|---|---|
| `Bengaluru` → `Bangalore` | ENQ-0078, 0085, 0133, 0134, 0135, 0136, 0137, 0138; SC-0013, SC-0014 |
| `mysore` → `Mysuru` | ENQ-0118; SC-0005, SC-0006 |
| `Mangalore` → `Mangaluru` | SC-0025 |
| `coiambator` → `Coimbatore` | SC-0016 |
| `Hubballi-Dharwad` → `Hubballi` | SC-0003 |

Deliberately **not** touched: 37 leads with null / `com` / Delhi NCR / Gujarat / Maharashtra, and
all `state` values. **ENQ-0118 remains `state: Andhra Pradesh`** with `city: Mysuru` — the state
misclassification is deferred for separate review, and its child complaints (SC-0005, SC-0016)
were not synchronized.

Post-write verification: 11/11 checks passed — 137 leads, 25 complaints, 0 duplicate IDs, no lead
or complaint `state` changed (verified by comparing the full `id|state` set before and after), 0
collateral city changes, 0 orphaned complaints, `integrity_check: ok`.

## 10. Technical data security fix

`POST /leads/:id/technical-data` previously had **no tier gate at all** — only `isLeadVisible`, so
any user who could see a lead could author an engineer's technical record. Same hole on the file
upload and file delete routes.

Evidence for who legitimately writes it: `technical_data_files.uploaded_by` has exactly one
distinct author across the entire database (user 2, `tier: sales_engineer`), and the audit
vocabulary is only `technical_data_draft_saved` / `technical_data_completed`.

`TECH_DATA_WRITE_TIERS = {super_admin, sales_engineer, service_engineer}`, applied as a targeted
allowlist rather than a blanket block:

- Management tiers (`state_head`, `branch_head`, `sales_manager`, `sales_director`) are **excluded**
  — they may read progress but not author it.
- A sales engineer may write **only for a lead they own** (`lead.owner_id`), so one SE cannot
  overwrite another's technical record.
- `super_admin` and `service_engineer` retain write access, including the correction path.

The guard runs *after* the scope check, so an out-of-scope lead still returns 403 "outside your
access scope" rather than leaking write-permission information.

Frontend mirrors this: `canEnterTechData()` hides the Tech Data affordances, and `openTechData`
puts the modal into a genuinely read-only state (inputs `readOnly`/`disabled`, save buttons
hidden, a visible "Read-only" note) rather than merely hiding a button.

## 11. New panel functionality

Two new scoped endpoints in `routes/state-panel.js`, both following the existing
resolve-scope-then-filter-by-`lead_id` pattern:

- `GET /api/state-panel/pre-sales` — technical progress per enquiry. Exposes only stage metadata
  (stage, who updated, when) and **never the technical field values**, so the management view
  cannot be used as an editing surface or a data dump.
- `GET /api/state-panel/activity` — team actions in the last 7 days plus overdue follow-ups.
  `lead_actions` has no branch column, so it is scoped through its lead.

New management action: `POST /orders/:id/escalate` (`MANAGEMENT_TIERS`, scoped by the same
`visibleOrder` check as `GET /:id`). It is deliberately **not** a stage mutation — it writes an
audit record and notifies the lead's sales owner, so a branch head can raise an order without
being able to move production/dispatch, which belongs to Production.

Panel UI (extending `#view-statepanel`, no duplicate panel, existing SLDS tokens): Quotation
Approve/Reject, Complaint Reassign, Order Escalate, plus the Pre-Sales and Team Activity sections.
Approve/Reject and Reassign call the **existing** scoped endpoints
(`PATCH /quotations/:id/approval`, `PATCH /service-complaints/:id/reassign`) rather than
duplicating business rules.

## 12. Verification

New suite `test/branch-head-authorization-verification.js` — **50/50 passed**, covering
cross-branch and cross-city denial for leads, enquiries, quotations, orders, complaints, AMC,
team, reports and exports; query/URL parameter tampering; the technical-data role matrix;
escalation not mutating order stage; and unauthenticated/forged-token access.

`test/branch-head-panel-verification.js` — 59/59. `role-access` — 137/137.
`export-and-documents` — 165/165.

### Full regression

63 suites, each in an isolated child process with its own DB and dynamic port.
**Result: 55/63 green.** Excluded `jwt-secret-rotation-verification.js` (rotates the live signing
key) and `_bootstrap.js` (shared helper).

The 8 failures are the pre-existing accepted set, unchanged from the pre-work baseline:
exotel-readiness (live config), followup + lead-response + service-complaint-sla (marker-env; each
has a passing `run-*` equivalent), frontend-expenses-pilot (`'Active'` vs `'active'`),
pilot-feedback (`app.js:15631-15636` references missing DOM ids), routing (Karnataka no-product
fallback), smart-service-complaint-routing (3 assertions depending on a lead with phone
`+919876543210` the suite never seeds).

**Zero regressions introduced.**

### Data integrity

Dev DB verified read-only after all changes: 6 branches, all `code` backfilled, 0 orphan
`branch_id`, 0 state mismatches, `integrity_check: ok`, FK clean, entity counts at baseline.

## 13. Known gaps and follow-ups

- **The requirement image was never received.** This is the one open item that could invalidate
  scope: the implementation covers the lifecycle as described in the task text, but has not been
  cross-checked against the diagram itself.
- ENQ-0118 is still `state: Andhra Pradesh` with `city: Mysuru`; its child complaints SC-0005 and
  SC-0016 remain inconsistent with the corrected city. Deferred by decision, needs its own review.
- `pilot-feedback-verification.js` DOM id mismatch at `app.js:15631-15636` — pre-existing, out of
  scope, backend behavior is correct.
- `branches.city` is NULL for all 6 rows by design; city scoping works off `users.assigned_cities`,
  which is currently populated for only one user (Rajesh Kumar → `Bangalore`). Populating it for the
  rest is a data task, not a code one.
- `notifyOrderEvent` has a fixed label vocabulary, so the escalation reuses an existing label and
  records the detail in the audit trail rather than inventing an `'escalated'` event that would
  render as undefined.
- No `products`/`priority` dimension exists, so the panel does not present them; the routing
  fallback failure is a symptom of product-as-free-text.
- Panel aggregates still full-scan; no composite `owner + status + date` index exists.
