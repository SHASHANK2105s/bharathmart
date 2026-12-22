# Technopac CRM Routing Verification

## Environment

- Node version: v24.18.0
- npm version: available
- database used: temporary SQLite database (C:\Users\91944\AppData\Local\Temp\technopac-routing-AUTOMATED_TEST_1790767271353_21168.db)
- test timestamp: 2026-09-30T11:21:13.239Z
- git commit/hash: 0adcf87

## Build Result

FAIL

## Database Initialization

PASS

## Sales Routing

| Test | Expected | Actual | Result |
|---|---|---|---|
| Karnataka Processing owner | One of Sales Processing A–E; not Sales General | Sales Processing A | PASS |
| Ten Karnataka Processing enquiries | Every owner is Processing A–E and workload is distributed | {"Sales Processing B":2,"Sales Processing C":2,"Sales Processing D":2,"Sales Processing E":2,"Sales Processing A":2} | PASS |

## Team Visibility

| Test | Expected | Actual | Result |
|---|---|---|---|
| Karnataka Processing team visibility | All five Processing members can view one lead; one active owner | all five visible; owner Sales Processing A | PASS |

## SLA Backup

| Test | Expected | Actual | Result |
|---|---|---|---|
| Sales SLA reassignment | Another Karnataka Processing specialist, not general | Sales Processing B → Sales Processing C | PASS |
| SLA assignment history | sla_breach audit entry | 1 | PASS |

## Service Routing

| Test | Expected | Actual | Result |
|---|---|---|---|
| Karnataka Processing complaint | Service Processing A–C; Service General excluded | Service Processing A | PASS |
| No-specialist service fallback | Service General | Service General | PASS |
| Service complaint SLA/overdue backup | Another Karnataka Processing service specialist | Service Processing A → Service Processing B | PASS |

## AMC Routing

| Test | Expected | Actual | Result |
|---|---|---|---|
| AMC Processing visit assignment | Karnataka Service Processing A–C; not Service General | Service Processing C | PASS |
| AMC overdue backup | Another Karnataka Service Processing specialist | Service Processing C → Service Processing A (sweep 1) | PASS |

## State Restriction

| Test | Expected | Actual | Result |
|---|---|---|---|
| Tamil Nadu Processing routing | Tamil Nadu specialist only | Tamil Nadu Processing Specialist | PASS |
| Karnataka specialists excluded from Tamil Nadu | No Karnataka Processing owner | Tamil Nadu Processing Specialist | PASS |

## Product Restriction

| Test | Expected | Actual | Result |
|---|---|---|---|
| Capping is not routed to Processing specialist | No Sales Processing owner | Sales General | PASS |
| Service Processing excludes other-product engineer | No Service Capping Only owner | Service Processing A | PASS |

## Fallback Routing

| Test | Expected | Actual | Result |
|---|---|---|---|
| Karnataka Capping fallback | Sales General | Sales General | PASS |
| Karnataka no-product fallback | Unrestricted Sales General (current implementation) | Sales Capping Only | FAIL |

## User assigned_products Persistence

| Test | Expected | Actual | Result |
|---|---|---|---|
| Create, edit, and independent re-open read | Processing Machine → Processing Machine, Capping Machine persisted | Processing Machine → Processing Machine, Capping Machine; reopened: Processing Machine, Capping Machine | PASS |

## Final Summary

Total tests: 17
Passed: 16
Failed: 1
Skipped: 0

Overall: FAIL

## Failures

### Karnataka no-product fallback

- Expected behavior: Unrestricted Sales General (current implementation)
- Actual behavior: Sales Capping Only
- Relevant API/DB response: Controlled test-database query
- Likely root cause: Routing implementation returned an unexpected candidate.
- File/function responsible: routes/leads.js (stateSalesStaffIds / pickLeastLoadedStaff)

## Cleanup

PASS — the isolated temporary database and all AUTOMATED_TEST data were removed after this report was generated.