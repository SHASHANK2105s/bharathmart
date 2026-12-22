# Accounts / Finance — cross-panel integration

Panel: 2.14 Accounts / Finance · Prepared 13 Dec 2026
Audience: the owner and whoever maintains the other panels. Shows how money flows between Accounts and each of the 18 roles, what was changed outside Accounts, and how it was tested.

**One ledger.** Every panel reads the same records:
- Verified payments: `order_payments`
- Reported payments: `payment_reports`
- Invoices: `invoices`
- Supplier invoices: `supplier_bills`

No panel keeps its own money totals.

## 1. Changes made outside the Accounts screens (§40, minimal)

| File | Change | Why | Who else is affected |
|---|---|---|---|
| `services/order-release.js` | Dispatch clearance decision is a guarded update (second simultaneous decision gets 409 `STALE_CLEARANCE`); Production users are notified of every decision | §15, scenario K | Production (Dispatch Readiness shows the decision; notices) |
| `services/accounts-panel.js` | A commercial / order hold placed after dispatch clearance puts the clearance back to hold and tells Production; on a dispatched order it is recorded as a financial exception (shipment not reversed) | §15 | Production (dispatch blocked again with `COMMERCIAL_HOLD`) |
| `services/finance-panel.js` | Receipt excess can go to another open order of the **same** customer as an advance; settings changes keep the reason and old / new values for every field | Scenario F; §30 audit | None (Accounts only) |
| `routes/finance.js` | 18 `/api/finance/v2/*` routes; Control Centre reason header accepted on settings | New Accounts features | None |
| `services/sa-console.js`, `public/js/sa-console-ui.js` | Control Centre panel 2.14 marked built, 7 pages | §45 | Super Admin |
| `public/js/sh-nav-ui.js` | Accounts sidebar (15 items) for the `accounts` role only | §5 | None (other roles' menus unchanged) |
| `public/css/svm.css` | Accounts layout rules; Accounts sidebar labels wrap | Layout | None (rules scoped to Accounts) |
| `test/production-advance-gate-verification.js` | Fictional company bank account fixture (isolated test database only) | §49 | Production test suite |
| `test/sa-console-verification.js` | Built-panel count 8 → 9 | Accounts now built | Super Admin test suite |
| `test/finance-browser.test.js` | Opens sections through the new Accounts sidebar instead of tabs | Accounts layout changed | Finance test suite only |
| `test/permission-matrix-enforcement-verification.js` | Fictional engineer checks in before the run (isolated database) | Check-in rule from 11 Dec | Test suite only |
| `public/css/svm.css` (`.fin-dialog`) | Pop-up colour variables defined for Finance pop-ups | Save / OK button was invisible (white on white) | HR and Dealer-admin pop-ups use the same class: colour only, their suites re-run green (57/57, 14/14, 111/111) |

No change was made to the Dealer panel (frozen), the Sales Engineer call screens or any other panel's screens.

## 2. Integration matrix (all 18 roles)

| Panel | Financial workflow | Existing functionality | New integration | Changed files | Permission | Test result | Remaining dependency |
|---|---|---|---|---|---|---|---|
| 2.1 Super Admin | Final approvals without a limit; exceptions; Finance rights, limits, bank accounts | Finance settings, approval matrix | Control Centre 2.14 (7 pages); exception decisions; supplier advance final approval | sa-console.js, sa-console-ui.js, routes/finance.js | Super Admin only, reason required | sa-console 48/48; AB Super Admin pages; AV Control Centre checks | Owner to set limits (A2) |
| 2.2 CRM / IT Administrator | Monitoring only | Sweep status | IT monitoring document | docs/it-admin | No Finance access (403 tested) | AV 2 / 6 | — |
| 2.3 State Head | Approves orders within limit; scope-limited finance view where granted | Order approval limits, payment verification right | Clarification / exception notices reach the sales chain | — | Finance rights only if granted | state-head-scope 8/8, state-head-supervision 25/25 | — |
| 2.4 Branch / Regional Head | Collections follow-up; disputes | Collections disputes notify Branch Head | — | — | No verification of own reports | branch-head-panel 61/61 | — |
| 2.5 Sales Manager | Sees team collections | Pending payments list | — | — | View only | sales-manager 47/47 | — |
| 2.6 Sales Engineer | Reports customer payments with proof; payment plan; follow-up reminders | Collections, pending payments | Clarification requests from Accounts reach the order owner; overdue reminders | — | Cannot verify, clear or see the Accounts panel (403 tested) | sales-engineer-panel 29/29, se-data-isolation 7/7, collections 32/32, se-followup-payments 29/29 | 6 SE decisions untouched |
| 2.7 Inside Sales | None (no financial access) | — | — | — | Refused (403 tested) | AV 2 / 6, three-panel-backend 62/62, inside-sales-finance-guard 3/3 | — |
| 2.8 Service Manager | Service charges (future) | — | — | — | Finance rights only if granted | service-manager 57/57 | Service billing rules (A8) |
| 2.9 Service Engineer | Expense claims; spare usage | Expenses, advances | Expenses verified / paid in Accounts | — | Own claims only | service-engineer-dashboard 12/12, expense-advances 24/24 | Service billing (A8) |
| 2.10 Support / Service Coordinator | None directly | — | — | — | No Finance access | three-panel backend 62/62, journeys 43/43, browser 72/72 | — |
| 2.11 AMC Coordinator | AMC billing (future) | AMC records | — | — | No Finance access | three-panel backend 62/62, journeys 43/43, browser 72/72 | AMC billing / activation rules (A8) |
| 2.12 Production / Project Team | Waits for production clearance; dispatch blocked by pending clearance or commercial hold | Release separation, dispatch checks | Accounts clearance queues; hold after clearance re-checks dispatch; Production notified of every decision | order-release.js, accounts-panel.js | Production cannot clear or verify (403 tested); Accounts cannot dispatch (403 tested) | production-v2 86/86, production browser 44/44, advance-gate 16/16, order-release 28/28, dispatch 38 pass | — |
| 2.13 Purchase / Stores | Supplier invoice discrepancy goes to Purchase; GRN / PO matching | Supplier invoice matching | Supplier advances against POs; corrected-invoice flow | — | Purchase cannot see Accounts (403 tested) | purchase-v2 55/55, purchase browser 42/42, stores-phase2 27/27 | Tax-difference rule (A7) |
| 2.14 Accounts / Finance | All of the above | Finance core | This brief | see section 1 | 13 Finance rights | AV 56/56, AB 55/55, FP 62/62 | Decisions A1–A11 |
| 2.15 HR / Attendance | Employee reimbursement status; attendance | Expense advances, attendance | Accounts sidebar opens Attendance | — | HR has no Finance rights by default | hr-panel 61/61, hr-acceptance 57/57 | — |
| 2.16 Digital Marketing Manager | Campaign budgets | Marketing budget warning | — | — | No Finance access | marketing-team 16/16 | Marketing spend to Accounts (A9) |
| 2.17 Digital Marketing Executive | Campaign expenses (future) | — | — | — | No Finance access | marketing-team 16/16 | A9 |
| 2.18 Dealer / Distributor | Sees own order balances only | Dealer portal balances | — | — (frozen) | Finance API refused for dealers (403 tested) | dealer-acceptance 111/111, dealer-portal 36/36, dealer-panel-completion 26/26, dealer-admin 14/14 | — |

## 3. How the clearance works end to end (§15)

1. The Sales Engineer reports a payment with proof. Accounts verifies or rejects it; only verified money counts.
2. **Production clearance.** Accounts clears the order once the advance rule is met. Production then releases it. Accounts never moves the order stage.
3. Production builds, tests and packs the machine.
4. **Dispatch clearance.** The queue shows what the payment plan asks by dispatch. With approved credit terms this may be only the advance; it is never a fixed 100 %. Accounts clears, holds, asks for clarification or requests an exception.
5. The dispatch team dispatches. It is refused with `DISPATCH_CLEARANCE_PENDING` or `COMMERCIAL_HOLD` until Accounts clears.
6. A hold placed later:
   - **before dispatch:** the clearance goes back to hold and Production is told;
   - **after dispatch:** it is recorded as a financial exception and the shipment stays as it is.
