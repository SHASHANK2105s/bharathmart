# Inside Sales Batch 1 — Structured Sales Engineer Coverage

**Date:** 10 December 2026  
**Status:** Implemented locally; isolated backend verification passed. Not committed or deployed.

## What changed

Super Admin can now configure each Sales Engineer's supported states, cities within each state, state-specific **All Cities**, and supported product families. The state/city and product settings are persisted in dedicated tables. The editor also displays the employee's active/availability state and unresolved legacy coverage issues.

Both automatic assignment and manual reassignment now use the same strict structured eligibility check. An enquiry is eligible only when its state and verified city are covered and its product (or product family) matches. Existing activity, state, product, attendance, active-status, availability, and workload rules still apply. An ineligible or unavailable employee cannot be assigned through a direct API request. If there is no eligible employee, the enquiry stays unassigned.

Eligible staff are sorted by open-enquiry workload, then pending calls, then least-recently assigned fair rotation. Base city, GPS, map links, and distance do not widen coverage or cause reassignment. The old `nearest` assignment setting is normalized to `least_busy` for compatibility.

## Files changed for this batch

- `services/sales-engineer-coverage.js` — structured schema, legacy migration, option lists, validation, and shared eligibility check.
- `routes/auth.js` — Super Admin-only read/options/save API endpoints; saves are audited with before/after coverage.
- `routes/leads.js` — automatic/manual assignment now requires structured state/city/product coverage; removes territory/distance fallback for Sales Engineers and prevents map-location updates from silently moving an owner.
- `services/auto-assign.js`, `routes/settings.js` — align routing behavior and comments with coverage-first, workload ordering and legacy setting normalization.
- `public/index.html`, `public/js/app.js` — Super Admin employee editor for state, dependent city selection, per-state All Cities, products, and migration issue feedback. Legacy free-text coverage inputs are hidden for Sales Engineers; existing values are not deleted.
- `package.json` — adds `test:sales-engineer-coverage`.
- `test/sales-engineer-coverage-verification.js` — direct API and service-level coverage tests.
- `test/nearest-salesman-assignment-verification.js`, `test/routing-verification.js`, `test/employee-break-routing-verification.js`, `test/inside-sales-exception-workflow-verification.js` — adjust fixtures/expectations to exercise explicit structured coverage and retain availability/assignment regressions.

The working tree already contained many changes from earlier CRM tasks. This batch did not revert or clean up unrelated changes. No migration modified the live database during testing.

## Database and migration details

The coverage service adds these tables at runtime using idempotent `CREATE TABLE/INDEX IF NOT EXISTS` statements:

- `sales_engineer_state_coverage`: employee, canonical state, either a city or `all_cities=1`, with constraints and uniqueness indexes.
- `sales_engineer_product_coverage`: employee and product family; `*` represents All Products.
- `sales_engineer_coverage_migrations`: per-employee migration status.
- `sales_engineer_coverage_migration_state`: one-time migration marker.
- `sales_engineer_coverage_migration_issues`: unresolved legacy state/city values, reason, and resolution timestamp.

The migration runs once, before new employee assignments can use the new policy. It reads the legacy `users.state`, `assigned_cities`, and `assigned_products` fields and does not delete or rewrite them.

- A legacy blank city list is translated to All Cities only because the previous Super Admin field explicitly documented blank as whole-state coverage.
- A legacy blank product list is translated to All Products only because the previous field explicitly documented blank as every product.
- Explicit city aliases are mapped only when they resolve to a curated, verified city for that state. Unknown cities and invalid/missing states are recorded as review issues and grant no territory.
- A nonblank legacy product list is copied as exact product-family strings; it does not grant broad access. It should be checked against the product catalogue during employee review.
- The one-time marker means newly created employees do not inherit a blank legacy default. They must be explicitly configured by Super Admin.
- Saving a corrected configuration marks that employee's migration issues resolved. The old free-text values remain intact for audit/history.

The city catalogue uses curated `C` city-centre entries from `data/geo/india-places.tsv`, canonicalized to operating states. Postal towns/taluk entries and arbitrary typed localities are not silently treated as verified cities. Therefore **All Cities means all cities currently present in this verified catalogue for that state**, not every village or locality in India. Add a reviewed master-data import/update process before claiming exhaustive nationwide city coverage.

## Test and verification results

All API suites used isolated disposable databases. The preview used a temporary database copy. No customer messages were sent and no production records were changed.

| Verification | Result |
|---|---:|
| Structured coverage API/service: migration, options, RBAC, multi-state, multi-city, All Cities, product matching, invalid combinations, inactive/unavailable users, automatic/manual assignment, audit, no eligible employee | **19 passed, 0 failed** |
| Assignment policy regression: strict city, workload ordering, map/GPS non-interference, unknown city, settings compatibility, no broad base-city fallback | **20 passed, 0 failed** |
| Inside Sales exception workflow and API role boundaries | **29 passed, 0 failed** |
| Inside Sales desk | **11 passed, 0 failed** |
| Language handover | **11 passed, 0 failed** |
| Employee break and availability routing | **24 passed, 0 failed** |
| General routing and service/AMC regression | **Passed** |
| Role access and data-scope regression | **142 passed, 0 failed** |
| State Head reassignment/scope regression | **26 passed, 0 failed** |
| `node --check` on changed JavaScript files | **Passed** |
| Super Admin UI preview | **Passed:** state selection displayed matching state city choices; per-state All Cities toggled; no production database used |

The role-access test emitted a Windows temporary-directory cleanup `EPERM` warning after its 142 assertions passed; the isolated rerun exited successfully. An earlier concurrent run of the employee-break test also exited with a Windows native cleanup error after all 24 assertions passed; rerunning that suite alone exited successfully. These were test-temp cleanup issues, not assertion failures.

## Controlled manual verification

Use a test Sales Engineer and fake enquiries only:

1. Sign in as Super Admin and open **User Access & Roles**. Edit a Sales Engineer.
2. Select two states. Verify each state's city choices update independently. Pick two cities in one state and **All Cities** in the other; select one product family and save.
3. Reopen the employee. Confirm saved selections, active/availability indicators, and any unresolved migration issue message are shown.
4. Try to submit a city under the wrong state through the API; expect HTTP 400 and the old saved coverage to remain unchanged.
5. Create a fake enquiry for each configured state/city/product combination. Confirm only covered active, available staff enter the candidate list.
6. Try an unconfigured city, a noncovered product, an inactive engineer, and an unavailable engineer. Confirm each is excluded. If no eligible engineer exists, confirm the enquiry remains unassigned.
7. Try manual assignment to an ineligible employee through the UI and direct API. Confirm rejection. Assign to an eligible employee with a reason and confirm assignment history is written.
8. Add a map URL or GPS coordinates to a fake lead; confirm location updates do not change its owner.

## Remaining gaps and limitations

- The curated city-centre catalogue is not a complete village/locality master. A location verification workflow and governed catalogue import remain necessary for broader coverage.
- Legacy raw product-family values are migrated exactly rather than guessed. Super Admin should inspect employee coverage and explicitly resave values that no longer match the active product catalogue.
- Concurrency/load testing of simultaneous assignments was not part of this batch.
- The editor saves the user profile and coverage in separate requests. If the coverage request fails after the profile request succeeds, the profile may already be saved; the API still fails closed for assignment. A single transactional employee-and-coverage save would improve this flow.
- No live provider integration, deployment, commit, or push was performed.

## Readiness

**Ready for controlled local manual testing with test accounts and fake enquiries.** Do not treat this as production acceptance until the city master is reviewed for the operating footprint, current legacy product strings are checked, and assignment concurrency has been exercised.
