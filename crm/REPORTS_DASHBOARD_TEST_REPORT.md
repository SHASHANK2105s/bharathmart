# Reports & Management Dashboards Lifecycle Verification Report

**Run ID**: `AUTOMATED_REPORTS_1791800559725_8752`  
**Database**: `C:\Users\91944\AppData\Local\Temp\technopac-reports-AUTOMATED_REPORTS_1791800559725_8752.db`  
**Total Tests**: 95  
**Passed**: 95  
**Failed**: 0  
**Pass Rate**: 100%

## Test Results

| # | Test Name | Expected | Actual | Result |
|---|---|---|---|---|
| 1 | Auth: Unauthenticated request to /executive rejected (401) | `401` | `401` | **PASS** |
| 2 | Auth: Sales Engineer forbidden from /executive (403) | `403` | `403` | **PASS** |
| 3 | Scoping: Karnataka State Head sees only Karnataka leads (2) | `2` | `2` | **PASS** |
| 4 | Scoping: Karnataka State Head sees won order revenue of ₹5,00,000 | `500000` | `500000` | **PASS** |
| 5 | Security: Cross-state filter ?state=Tamil Nadu returns 0 leads for KA Head | `0` | `0` | **PASS** |
| 6 | Executive: Super Admin sees company-wide total leads (3) | `3` | `3` | **PASS** |
| 7 | Executive: Super Admin sees total order revenue ₹8,00,000 | `800000` | `800000` | **PASS** |
| 8 | Executive: Total collections is ₹6,00,000 | `600000` | `600000` | **PASS** |
| 9 | Executive: Total outstanding balance is ₹2,00,000 | `200000` | `200000` | **PASS** |
| 10 | Executive: Fully paid count is 1 | `1` | `1` | **PASS** |
| 11 | Executive: Partially paid count is 1 | `1` | `1` | **PASS** |
| 12 | Executive Operations: In production count is >= 1 | `true` | `1` | **PASS** |
| 13 | Executive Operations: Dispatched count is >= 1 | `true` | `1` | **PASS** |
| 14 | Executive Operations: Scheduled installation count is >= 1 | `true` | `1` | **PASS** |
| 15 | Executive Service: Total complaints count is 1 | `1` | `1` | **PASS** |
| 16 | Executive Service: SLA compliance rate is 100% | `100` | `100` | **PASS** |
| 17 | Executive AMC: Active contracts count is 1 | `1` | `1` | **PASS** |
| 18 | Executive Marketing: Active campaigns count is 1 | `1` | `1` | **PASS** |
| 19 | Executive Marketing: Actual spend is ₹80,000 | `80000` | `80000` | **PASS** |
| 20 | Executive Marketing: Attributed won revenue is ₹5,00,000 | `500000` | `500000` | **PASS** |
| 21 | Executive Marketing: Blended ROAS is 6.25x | `6.25` | `6.25` | **PASS** |
| 22 | Executive Dealers: Active partners count is 1 | `1` | `1` | **PASS** |
| 23 | Executive Dealers: Attributed won revenue is ₹5,00,000 | `500000` | `500000` | **PASS** |
| 24 | Executive Dealers: Commission earned is ₹50,000 (10%) | `50000` | `50000` | **PASS** |
| 25 | Sales Report: Status 200 | `200` | `200` | **PASS** |
| 26 | Sales Report: Total orders is 2 | `2` | `2` | **PASS** |
| 27 | Sales Report: Total revenue is ₹8,00,000 | `800000` | `800000` | **PASS** |
| 28 | Sales Report: Paid revenue is ₹6,00,000 | `600000` | `600000` | **PASS** |
| 29 | Sales Report: Pending revenue is ₹2,00,000 | `200000` | `200000` | **PASS** |
| 30 | Sales Report: Win rate is 66.7% | `66.7` | `66.7` | **PASS** |
| 31 | Sales Report: Has branch breakdown array | `true` | `2` | **PASS** |
| 32 | Pipeline Funnel: Returns 6 standard stages | `6` | `6` | **PASS** |
| 33 | Lead Sources: Returns sources breakdown | `true` | `3` | **PASS** |
| 34 | State Performance: Lists Karnataka and Tamil Nadu | `true` | `true` | **PASS** |
| 35 | Branch Performance: Returns branch aggregation | `true` | `2` | **PASS** |
| 36 | Product Performance: Returns product rows | `true` | `3` | **PASS** |
| 37 | Employee Performance: Lists staff members with metrics | `true` | `14` | **PASS** |
| 38 | Forecast Pipeline: Status 200 | `200` | `200` | **PASS** |
| 39 | Forecast Pipeline: Open deals count is 1 | `1` | `1` | **PASS** |
| 40 | Forecast Pipeline: Raw pipeline value is ₹1,50,000 | `150000` | `150000` | **PASS** |
| 41 | Forecast Pipeline: Weighted forecast calculated | `true` | `75000` | **PASS** |
| 42 | Accounts Report: Status 200 for Accounts tier | `200` | `200` | **PASS** |
| 43 | Accounts Report: Total order value is ₹5,00,000 for KA accounts | `500000` | `500000` | **PASS** |
| 44 | Accounts Report: Total collected is ₹3,00,000 | `300000` | `300000` | **PASS** |
| 45 | Accounts Report: Balance pending is ₹2,00,000 | `200000` | `200000` | **PASS** |
| 46 | Accounts Report: Payment methods breakdown includes bank_transfer | `300000` | `300000` | **PASS** |
| 47 | Accounts Report: Has recent payments ledger array | `true` | `1` | **PASS** |
| 48 | Service Report: Accessible to Service Engineer (200) | `200` | `200` | **PASS** |
| 49 | Service Report: Total complaints is 1 | `1` | `1` | **PASS** |
| 50 | Service Report: Open complaints is 1 | `1` | `1` | **PASS** |
| 51 | Service Report: SLA breaches is 0 | `0` | `0` | **PASS** |
| 52 | Service Report: SLA compliance rate is 100% | `100` | `100` | **PASS** |
| 53 | Service Report: Engineer workload lists assigned ticket for KA engineer | `true` | `true` | **PASS** |
| 54 | Service Report: By Priority breakdown has high | `1` | `1` | **PASS** |
| 55 | Service Report: By Product breakdown includes Auto Pouch Packing Machine | `true` | `true` | **PASS** |
| 56 | AMC Report: Status 200 | `200` | `200` | **PASS** |
| 57 | AMC Report: Total contracts is 1 | `1` | `1` | **PASS** |
| 58 | AMC Report: Active contracts is 1 | `1` | `1` | **PASS** |
| 59 | AMC Report: Total contract value is ₹5,00,000 | `500000` | `500000` | **PASS** |
| 60 | AMC Report: Visits scheduled count is >= 1 | `true` | `4` | **PASS** |
| 61 | Marketing Report: Accessible to Sub Marketer (200) | `200` | `200` | **PASS** |
| 62 | Marketing Report: Total campaigns is 1 | `1` | `1` | **PASS** |
| 63 | Marketing Report: Total actual spend is ₹80,000 | `80000` | `80000` | **PASS** |
| 64 | Marketing Report: Attributed leads is 1 | `1` | `1` | **PASS** |
| 65 | Marketing Report: Attributed won revenue is ₹5,00,000 | `500000` | `500000` | **PASS** |
| 66 | Marketing Report: Blended ROAS is 6.25x | `6.25` | `6.25` | **PASS** |
| 67 | Marketing Report: Has Channel comparison table | `true` | `1` | **PASS** |
| 68 | Marketing Report: Has individual campaigns array | `1` | `1` | **PASS** |
| 69 | Dealer Report: Status 200 | `200` | `200` | **PASS** |
| 70 | Dealer Report: Total partners is 1 | `1` | `1` | **PASS** |
| 71 | Dealer Report: Active partners is 1 | `1` | `1` | **PASS** |
| 72 | Dealer Report: Attributed leads is 1 | `1` | `1` | **PASS** |
| 73 | Dealer Report: Won revenue is ₹5,00,000 | `500000` | `500000` | **PASS** |
| 74 | Dealer Report: Paid is ₹3,00,000 | `300000` | `300000` | **PASS** |
| 75 | Dealer Report: Balance is ₹2,00,000 | `200000` | `200000` | **PASS** |
| 76 | Dealer Report: Commission earned is ₹50,000 | `50000` | `50000` | **PASS** |
| 77 | Dealer Report: Has partners comparison array | `1` | `1` | **PASS** |
| 78 | Filtering: Executive filtered by product returns 1 lead | `1` | `1` | **PASS** |
| 79 | Filtering: Executive filtered by date range returns leads | `true` | `3` | **PASS** |
| 80 | Export: leads.csv returns text/csv (200) | `true` | `200` | **PASS** |
| 81 | Export: leads.csv contains customer name | `true` | `true` | **PASS** |
| 82 | Export: orders.csv returns text/csv (200) | `true` | `200` | **PASS** |
| 83 | Export: quotations.csv returns text/csv (200) | `true` | `200` | **PASS** |
| 84 | Export: amc.csv returns text/csv (200) | `true` | `200` | **PASS** |
| 85 | Export: dealers.csv returns text/csv (200) | `true` | `200` | **PASS** |
| 86 | Export: payments.csv accessible to accounts user (200) | `200` | `200` | **PASS** |
| 87 | Export: payments.csv contains reference number | `true` | `true` | **PASS** |
| 88 | Export: service-complaints.csv returns text/csv (200) | `200` | `200` | **PASS** |
| 89 | Export: service-complaints.csv contains complaint description | `true` | `true` | **PASS** |
| 90 | Export: campaigns.csv returns text/csv (200) | `200` | `200` | **PASS** |
| 91 | Export: campaigns.csv contains campaign title | `true` | `true` | **PASS** |
| 92 | Export: executive-summary.csv returns text/csv (200) | `200` | `200` | **PASS** |
| 93 | Export: executive-summary.csv contains Total Leads metric | `true` | `true` | **PASS** |
| 94 | Export Security: Non-management staff forbidden (403) | `403` | `403` | **PASS** |
| 95 | Backup Security: State Head cannot trigger hot backup (403) | `403` | `403` | **PASS** |
