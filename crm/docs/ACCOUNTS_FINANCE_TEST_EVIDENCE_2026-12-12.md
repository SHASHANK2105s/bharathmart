# Accounts / Finance — test evidence

Panel: 2.14 Accounts / Finance · Prepared 13 Dec 2026
Audience: the owner and the reviewer checking what was tested and how.

All automated tests run on a **throw-away database and server** created for each run, with made-up data. None touched the live database (`db/technopac.db`) or the CRM on ports 4000 / 5000. No e-mail, WhatsApp, SMS, bank, GST portal or payment gateway was contacted.

## 1. Results

- **New Accounts API suite (AV): 56 / 56 pass.** Scenarios A–K, clearances, holds, exceptions, supplier advances, ageing, dashboard, reports, notifications, Control Centre, restart.
- **New Accounts browser suite (AB): 55 / 55 pass.** 15 screens, real actions checked in the database, Super Admin pages, 15 screens × 5 widths. 127 screenshots in `docs/evidence/accounts-finance-panel-2026-12-12/` (screens 15, flows 29, widths 75, super-admin 8).
- **Of the 132 brief checks:** 114 tested, 7 partly tested, 2 not tested, 9 not built (waiting on a decision). Details in section 3.

### Regression (other panels, all on throw-away databases)

| Suite | Result |
|---|---|
| accounts-finance-v2-verification (AV, new) | 56 / 56 |
| accounts-finance-browser (AB, new, headless Chrome) | 55 / 55 |
| finance-panel-verification (FP) | 62 / 62 |
| finance-browser (old Finance screens, updated for the sidebar) | 11 / 11 |
| accounts-books-browser | 25 / 25 |
| accounts-panel-browser | 19 / 19 |
| collections-verification / collections-browser | 32 / 32, 11 / 11 |
| expense-advances-verification | 24 / 24 |
| instalment-payment verification / browser | 11 / 11, 10 / 10 |
| order-release-separation | 28 / 28 |
| payment-workflow | 43 pass, 0 fail |
| payment-call-outcomes / payment-status-gst / payment-terms-templates / pending-payments | 20, 15, 11, 8 — all pass |
| production-advance-gate (§49 fixture) | 16 / 16 |
| production-dispatch | 38 pass, 0 fail |
| production-panel-v2 verification / browser | 86 / 86, 44 / 44 |
| production-panel-browser / production-phase1 (isolated) | 35 / 35, 42 / 42 |
| purchase-panel-v2 verification / browser, purchase-panel-browser | 55 / 55, 42 / 42, 34 / 34 |
| stores-phase2 | 27 / 27 |
| sa-console-verification | 48 / 48 |
| sprint1-security-rbac / security-signin | 40 / 40, 39 / 39 |
| permission-matrix-enforcement (engineer check-in fixture added) | 25 / 25 |
| rbac-discount | all pass |
| approval-notify / notifications-escalations | 17 / 17, exit 0 with no failures |
| sales-engineer-panel / se-data-isolation / se-followup-payments | 29, 7, 29 — all pass |
| calling-roles-browser | 16 / 16 |
| sales-manager | 47 / 47 |
| state-head-scope / state-head-supervision | 8 / 8, 25 / 25 |
| branch-head-panel | 61 / 61 |
| inside-sales-finance-guard | 3 / 3 |
| three-panel backend / journeys / browser | 62 / 62, 43 / 43, 72 / 72 |
| service-manager / service-engineer-dashboard | 57 / 57, 12 / 12 |
| hr-panel-verification / hr-acceptance-browser | 61 / 61, 57 / 57 |
| marketing-team | 16 / 16 |
| dealer-acceptance-browser / dealer-portal / dealer-panel-completion / dealer-admin-browser | 111 / 111, 36 / 36, 26 / 26, 14 / 14 |
| panel-addresses-browser | 13 / 13 |

Not run: `whatsapp-signature-production-isolated-verification` (it does not use a throw-away database) and the live-data phase1 / phase3 / phase2-service-lifecycle suites (they write to the real database). The "cleanup step failed: EPERM" lines some suites print are Windows temp-folder clean-up warnings after the run, not test failures.

Two older suites failed during the first regression run and were corrected in the test, not by weakening the app:
- `finance-browser`: written for the old tab layout. Updated to open sections through the new 15-item Accounts sidebar (Super Admin still uses the tabs). 11 / 11.
- `permission-matrix-enforcement`: one check failed with 423 `SE_NOT_CHECKED_IN` because the test engineer had not checked in (required since 11 Dec). Added `tb.checkInToday` for that fictional user. 25 / 25.

One Accounts browser run gave 5 "screen did not settle" time-outs while a 111-check Dealer browser run was going at the same time on the same machine. Run on its own it passed 55 / 55; the screenshots in the evidence folder are from that run.

## 2. Suites and short names used below

| Short | Suite | What it covers |
|---|---|---|
| **AV** | `test/accounts-finance-v2-verification.js` (new) | Scenarios A–K through the real API, clearances, holds, exceptions, supplier advances, ageing, dashboard against the DB, reports, notifications, Control Centre, restart |
| **AB** | `test/accounts-finance-browser.test.js` (new) | Headless Chrome: 15-item sidebar, every screen, real actions checked in the DB, Super Admin pages, 15 screens × 5 widths, console errors |
| FP | `test/finance-panel-verification.js` | Finance core (62 checks): invoices, receipts, supplier invoices, approval matrix, GST, notes, refunds, expenses, bank, reports, export, audit |
| CV | `test/collections-verification.js` | Payment plans, Sales Engineer payment reports, verification, rejection, reminders |
| EA | `test/expense-advances-verification.js` | Employee advances, claims against advances, returns, settlement |
| OR | `test/order-release-separation-verification.js` | Production financial clearance, release separation |
| PG | `test/production-advance-gate-verification.js` | Verified advance gate before production (§49 fixture) |
| PV | `test/production-panel-v2-verification.js` | Production side of dispatch clearance / commercial hold |
| PT | `test/payment-terms-templates-verification.js` | Payment term templates |
| IP | `test/instalment-payment-verification.js` | Payment against an instalment, template snapshot |
| PS | `test/payment-status-gst-verification.js` | Paid / partial status, GST basis, dealer balances |
| DA | `test/dealer-acceptance-browser.test.js` | Dealer panel (frozen) acceptance |

Status words: **Tested** (an automated check asserts it), **Partial** (part of the behaviour is built and tested; the rest is listed), **Not built** (needs an owner decision or business rules; see the configuration decisions document), **Not tested** (built but no automated check yet).

## 3. The brief's 132 checks (§48)

### Authentication and permissions
| # | Check | Status | Evidence |
|---|---|---|---|
| 1 | Accounts employee login | Tested | AV 1 (real password login), AB |
| 2 | Unauthorised role denied | Tested | AV 2 (SE, Production, Purchase, Dealer, IT Admin, Inside Sales: 403), AB (SE) |
| 3 | Financial record scope | Tested | FP 8, 22, 46 |
| 4 | Bank detail masking | Tested | AV 4, FP 45 |
| 5 | Export restrictions | Tested | AV 5 / 124, FP 53 |
| 6 | Direct API permission bypass prevention | Tested | AV 6 (9 direct calls by other roles refused), FP 58–61 |
| 7 | Self-approval prevention | Tested | AV 7, AV 46, FP 31 |
| 8 | Separate payment release permission | Tested | AV 8 / 64, FP 32 |

### Customer invoicing
| # | Check | Status | Evidence |
|---|---|---|---|
| 9 | Create invoice from approved order | Tested | FP 7, AB invoice flow |
| 10 | Approved rates preserved | Tested | FP 7 (values from the order; no editable rate), AB |
| 11 | Correct invoice calculations | Tested | FP 7 |
| 12 | Correct tax calculation | Tested | FP 7 (CGST + SGST intra-state, IGST inter-state) |
| 13 | Invoice numbering | Tested | FP 7, AB (number listed and printed) |
| 14 | Duplicate invoice prevention | Tested | FP 7 (one invoice per billing event) |
| 15 | Partial invoicing | Partial | One invoice per billing event; per-instalment invoicing is decision A6 |
| 16 | Invoice PDF generation | Partial | AB opens the printable tax invoice (browser print / save as PDF); no server-made PDF file |
| 17 | Unauthorised invoice editing denied | Tested | FP 21, FP 58 |
| 18 | Issued invoice correction workflow | Tested | FP 39 (credit note with tax adjustment), FP 58 (cancel follows rights) |

### Customer payments
| # | Check | Status | Evidence |
|---|---|---|---|
| 19 | Payment reporting from Sales Engineer | Tested | CV, AV scenario A (multipart report with proof) |
| 20 | Payment verification queue | Tested | CV, AB |
| 21 | Payment verification | Tested | CV, AV A/B, AB |
| 22 | Payment rejection | Tested | CV, FP 18, AB |
| 23 | Clarification and resubmission | Partial | Reject with reason, then a new report (CV); clarification state on payments is decision A10. Clearance clarification: AV |
| 24 | Partial payment | Tested | FP 16, CV |
| 25 | Multiple payments against one invoice | Tested | FP 17 |
| 26 | One payment against multiple invoices | Tested | FP 17 |
| 27 | Duplicate payment prevention | Tested | FP 13, CV |
| 28 | Concurrent payment verification | Tested | AV 28 [K] |
| 29 | Overpayment | Tested | AV 29 / 30 [F] (refused on the invoice; excess kept as an advance on the same customer's order; never another customer's) |
| 30 | Unallocated advance | Tested | FP 10 / 12, AV [F] |
| 31 | Payment reversal | Not built | Decision A4 |
| 32 | Allocation correction | Partial | Reject before verification and record again (FP 18); edit-with-approval is decision A5 |
| 33 | Outstanding balance recalculation | Tested | FP 16, AV [A] (balance 0 after the last instalment) |
| 34 | Unverified payment excluded from collections | Tested | FP 14, AV 120 / 33 |

### Payment schedules and clearance
| # | Check | Status | Evidence |
|---|---|---|---|
| 35 | Percentage-based payment schedule | Tested | CV (40 / 50 / 10 %), AV A |
| 36 | Fixed-amount payment schedule | Tested | AV 36 / 37 |
| 37 | Invalid schedule rejected | Tested | CV, PT, AV 36 / 37 |
| 38 | Payment template version preserved | Tested | IP (instalment name snapshot), PT |
| 39 | Production release conditions | Tested | AV 39, OR, PG |
| 40 | Production clearance approved | Tested | AV 40, AB |
| 41 | Production clearance denied | Tested | OR (no verified advance 409, credit hold 409) |
| 42 | Dispatch clearance approved | Tested | AV 42, AB |
| 43 | Dispatch clearance denied | Tested | AV 44 (hold), AV (CREDIT_HOLD refused) |
| 44 | Commercial hold imposed | Tested | AV 44, AB |
| 45 | Commercial hold released | Tested | AV 45 |
| 46 | Approved credit exception | Tested | AV 46 (requested, no duplicate, decided by Sales Director, not by Accounts or the requester) |
| 47 | Payment reversal after clearance | Partial | Hold after clearance re-evaluates it and blocks dispatch (AV 47, AB); a reversal itself is decision A4 |
| 48 | Production status updated | Tested | AV 48, PV |
| 49 | Actual dispatch blocked without required clearance | Tested | AV 49 |
| 50 | Accounts cannot mark machine physically dispatched | Tested | AV 50 |
| 51 | Remaining payment follow-up owner | Tested | CV (reminders to the order owner), AV 128 |

### Supplier invoices and payments
| # | Check | Status | Evidence |
|---|---|---|---|
| 52 | Supplier invoice linked to purchase order | Tested | FP 23 |
| 53 | Supplier invoice linked to GRN | Tested | FP 23 |
| 54 | Correct three-way matching | Tested | FP 26, AV [D] |
| 55 | Quantity discrepancy | Tested | FP 24, AV [D] |
| 56 | Rate discrepancy | Partial | Caught as a value mismatch against accepted goods (FP 24); no separate per-line rate comparison |
| 57 | Tax discrepancy | Not built | Decision A7 |
| 58 | Duplicate supplier invoice | Tested | FP 23, AV [D] |
| 59 | Partial goods receipt | Tested | AV [D] (5 of 10 accepted) |
| 60 | Partial supplier invoice | Tested | AV [D] (corrected invoice for the 5 accepted) |
| 61 | Approved non-stock supplier invoice | Not tested | An invoice without a PO is flagged "No purchase order"; the Super Admin override with a reason exists in the code, but no non-stock case is tested |
| 62 | Supplier payment proposal | Tested | FP 28 |
| 63 | Supplier payment approval | Tested | FP 27 / 30, AB |
| 64 | Supplier payment release permission | Tested | FP 32, AV 8 / 64 |
| 65 | Partial supplier payment | Tested | FP 28, AV [D] / AB (₹60,000 of ₹1,18,000) |
| 66 | Duplicate supplier payment prevention | Tested | AV 66 [K] (two sessions, one succeeds), AV 8 / 64 (paid once) |
| 67 | Supplier advance adjustment | Tested | AV 67, AB |
| 68 | Supplier payable recalculation | Tested | AV 68 |

### Expenses and advances
| # | Check | Status | Evidence |
|---|---|---|---|
| 69 | Employee expense submission | Tested | EA 9 |
| 70 | Manager expense approval | Tested | FP 44 (approval limit escalates) |
| 71 | Expense rejection | Tested | EA 7 |
| 72 | Partial expense approval | Not built | Claims are approved or rejected whole |
| 73 | Accounts expense verification | Tested | FP 44, AB |
| 74 | Expense reimbursement | Tested | FP 44, AB |
| 75 | Duplicate reimbursement prevention | Tested | EA 10b (difference paid once); server refuses a second payment ("already settled") |
| 76 | Employee advance approval | Partial | Recorded as paid by Accounts / Super Admin; request → approve step is decision A3 |
| 77 | Employee advance disbursement | Tested | EA 2 |
| 78 | Expense adjustment against advance | Tested | EA 3, 10 |
| 79 | Unused advance return | Tested | EA 4, 12 |
| 80 | Advance settlement | Tested | EA 4c, 11 |

### Credit notes and refunds
| # | Check | Status | Evidence |
|---|---|---|---|
| 81 | Credit note request | Tested | FP 39 |
| 82 | Credit note approval | Tested | FP 39 |
| 83 | Receivable adjustment | Tested | FP 39 |
| 84 | Refund eligibility calculation | Tested | AV 85–89 (excess refused), FP 42 |
| 85 | Refund approval | Tested | AV, FP 41, AB |
| 86 | Refund payment recording | Tested | AV, FP 41 |
| 87 | Duplicate refund prevention | Tested | AV (second "paid" refused) |
| 88 | Excess refund prevention | Tested | AV |
| 89 | Self-refund approval denied | Tested | AV |
| 90 | Original transaction history retained | Tested | AV 29 / 30 (receipt lines kept), FP 50 |

### GST and bank reconciliation
| # | Check | Status | Evidence |
|---|---|---|---|
| 91 | Applicable CGST and SGST calculation | Tested | FP 7, 37 |
| 92 | Applicable IGST calculation | Tested | FP 7, 37 |
| 93 | GST report totals | Tested | FP 37 |
| 94 | Credit-note tax adjustment | Tested | FP 39 |
| 95 | Company bank account configuration | Tested | FP 45, AV (Control Centre), AB (SA bank page) |
| 96 | Missing bank account handled safely | Tested | CV (bank / UPI report refused with a fix-it message), PG (§49) |
| 97 | Bank statement import | Tested | FP 47 |
| 98 | Duplicate bank import prevention | Tested | FP 47, AV 97–99 [I] |
| 99 | Exact transaction matching | Tested | FP 47 / 48, AV [I] |
| 100 | Ambiguous match requires review | Tested | FP 49 |
| 101 | Partial reconciliation | Tested | FP 47 (split receipts add up) |
| 102 | Unmatched transaction queue | Tested | FP 47, 51 |
| 103 | Reconciliation reversal with audit reason | Not built | A reconciled line cannot be reopened from the screen |

### Cross-panel integration
| # | Check | Status | Evidence |
|---|---|---|---|
| 104 | Sales Engineer payment status | Tested | CV, pending-payments suite |
| 105 | Production release integration | Tested | OR, AV 39–40 / 48 |
| 106 | Dispatch clearance integration | Tested | AV 42 / 49, PV |
| 107 | Purchase / Stores invoice discrepancy integration | Tested | FP 25, AV [D] |
| 108 | Supplier payment status integration | Tested | FP 34 |
| 109 | Chargeable service billing | Not built | Decision A8 |
| 110 | Warranty-covered service creates no charge | Not built | Decision A8 (no service charge is created by Accounts today) |
| 111 | AMC billing and payment verification | Not built | Decision A8 |
| 112 | AMC activation condition | Not built | Decision A8 |
| 113 | Dealer invoice visibility | Tested | PS (vi) dealer order view and report balances |
| 114 | Cross-dealer financial access denied | Tested | dealer-portal-verification ("Isolation: dealer A lists only its own … orders"; "Firewall: … finance … refuse a dealer with 403"), AV 2 / 6 |
| 115 | HR expense reimbursement status | Tested | EA |
| 116 | Marketing expense integration | Not built | Decision A9 |
| 117 | State and branch financial scope | Tested | FP 8, 22, 46 |
| 118 | Management approval integration | Tested | AV 46 (Sales Director decides exceptions), FP 30 |

### Reports and system behaviour
| # | Check | Status | Evidence |
|---|---|---|---|
| 119 | Dashboard totals match database | Tested | AV 119, AB (every card equals the server figure), FP 57 |
| 120 | Receivables report accuracy | Tested | AV 120 / 33, FP 19 |
| 121 | Payables report accuracy | Tested | AV 68, FP 52 |
| 122 | Advance report accuracy | Tested | AV 122 |
| 123 | Expense report accuracy | Tested | FP 52, EA 13 |
| 124 | Financial report export permissions | Tested | AV 5 / 124, FP 53 |
| 125 | Notification generation | Tested | AV 125, FP 9 / 15 |
| 126 | Duplicate notification prevention | Tested | AV 128, FP 55 |
| 127 | Reminder stops after settlement | Not tested | The sweep only looks at open invoices (code); no time-travel test |
| 128 | Background reminder execution | Tested | AV 128, FP 55 |
| 129 | Super Admin configuration | Tested | AV 129, AB (7 pages) |
| 130 | Mandatory audit reason | Tested | AV 130 |
| 131 | Data persistence after refresh | Tested | AV 131 / 132, AB |
| 132 | Data persistence after application restart | Tested | AV 131 / 132 (server restarted) |

**Tally of the 132 checks:** Tested 114 · Partial 7 · Not tested 2 · Not built 9 (all 9 wait on decisions A4, A7, A8, A9 or a reconciliation-reopen rule).

## 4. Defects found and fixed during this work (extra checks added)

| Defect | Fix | Check |
|---|---|---|
| Clearance queues returned 500: the machine serial was read from a column that does not exist on enquiries | Serial now read from Production's machine units | AV [A] (serial TPX-AC-0101 shown) |
| Outstanding screen showed ₹0 / 0 invoices: the screen's "All" tab was passed on as an invoice filter | Ageing ignores its own tab / page when reading invoices | AV "Outstanding screen query" |
| Outstanding total was overwritten by the row count | Grand total renamed (`grand`) in service and screen | AV 120 / 33 |
| A commercial hold placed after dispatch clearance did not re-check the clearance | Hold now puts the clearance back to hold and tells Production; after dispatch it is a financial exception | AV 47, AB "hold after clearance" |
| No screen button to hold an order already cleared or dispatched | "Commercial hold" / "Record financial hold" on Completed clearances | AB "hold after clearance" |
| Two people could decide the same dispatch clearance at once | Guarded update, the second gets 409 | AV [K] |
| Finance settings changed from the Control Centre lost the reason | Reason header accepted; old / new values audited for every change | AV 130 |
| Long sidebar names cut off | Accounts labels wrap | AB "no sidebar label is cut off" |
| Dispatch queue showed machines still in production first | Ready machines first | AV "ready machines first" |
| Test data never imported the bank statement (the add-account answer is a list) | Seed reads the account id from the list | AV 97–99 |
| Save / OK button in every Finance pop-up was invisible (white text on white): its colour variable was only defined inside the Production screen. Also affected HR and Dealer-admin pop-ups | `.fin-dialog` now defines the colour (svm.css, colour only) | AB dialogs; re-run HR 57 / 57, dealer-admin 14 / 14, dealer-acceptance 111 / 111 |
| Old finance-browser test expected the old tab layout | Test opens sections through the sidebar | finance-browser 11 / 11 |
| Permission-matrix test: fictional engineer not checked in (423) | Check-in fixture in that isolated test | 25 / 25 |
| §49: production-advance-gate failed 3 checks | Fictional company bank account fixture in that isolated test (root cause below) | PG 16 / 16 |

## 5. §49 — production advance gate root cause

- **Symptom:** `test/production-advance-gate-verification.js` failed 3 of 16 checks.
- **Cause:** since 5 Dec 2026, a bank / UPI payment report needs an active company bank account (`BANK_ACCOUNT_NOT_CONFIGURED`). This is the approved workflow, so the validation is correct. The old test never created one.
- **Classification:** missing fictional test fixture. Not an application regression, not an invalid configuration.
- **Correction:** the test now adds a fictional company bank account (`Advance gate test account`, `Test Bank`, `000011112222`) to its own throw-away database before the server starts. No live record was touched, and the validation was not weakened.
- **Result:** 16 / 16 pass.

## 6. Screenshots

Folder: `docs/evidence/accounts-finance-panel-2026-12-12/`
- `screens/`: the 15 sections at 1366 wide
- `flows/`: each real action (dialog filled, and the result)
- `widths/`: 15 screens at 1280, 1366, 1440, 1600 and 1920
- `super-admin/`: the 7 Control Centre pages and the panel opened by the Super Admin
