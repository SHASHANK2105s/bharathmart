# Accounts / Finance panel: IT monitoring requirements

For the IT Admin. These are the things to watch once the Accounts / Finance panel (spec 2.14) is live.

The panel uses **no new external service**:
- It sends no e-mail, WhatsApp or SMS to customers or suppliers.
- It does not connect to a bank, a payment gateway, the GST portal or Tally.
- Bank statements come in as uploaded CSV text.

## 1. Background job

| Item | What to watch | Source |
|---|---|---|
| Hourly sweep `finance` | Last run time, error text, runs in the last 24 h | `recordSweep('finance')` in `server.js` (sweep status store); console `[Finance Sweep Error]` |
| Reminder volume | Notices created per run. A sudden jump suggests a loop | `notifications` rows titled "Overdue payment:", "Payment due soon", "Supplier invoice due", "Unmatched bank lines", "waiting for approval" |

The sweep sends in-CRM notices for:
- invoices due soon
- overdue invoices (to the sales owner and the people who verify receipts)
- payments waiting too long for verification
- supplier invoices falling due
- unmatched bank lines
- approvals waiting past the escalation time

Each notice is sent once per item per stage (dedupe key, for example `od:<invoice>:<bucket>`). A second run in the same stage creates nothing. Duplicates mean the dedupe key is broken.

## 2. API failures

Routes:
- `/api/finance/*`, including `/api/finance/v2/*` (18 routes, added 12–13 Dec 2026)
- `/api/collections/*` (payment plans and Sales Engineer payment reports)
- `/api/orders/:id/financial-clearance` and `/api/orders/:id/dispatch-clearance`
- `/api/accounts-panel/orders/:id/credit-hold`
- `/api/expense-advances`

| Code | Meaning | Action |
|---|---|---|
| 403 | Wrong role or missing Finance right; self-approval (`SELF_APPROVAL`, `FIN_SELF_APPROVAL`); only the Super Admin may change Finance rules (`FIN_SUPER_ADMIN_ONLY`) | Normal, unless many appear for one user: check their rights in Control Centre → 2.14 |
| 409 | A business rule stopped the action: `EXCEEDS_OUTSTANDING`, `ALLOCATION_MISMATCH`, duplicate reference, `CREDIT_HOLD`, `COMMERCIAL_HOLD`, `DISPATCH_CLEARANCE_PENDING`, `STALE_CLEARANCE` (two people decided at once), `BILL_NOT_APPROVED`, `BILL_NOT_MATCHED`, already paid / already decided | Normal. A spike after a settings change suggests a wrong rule |
| 400 | Missing reason, amount out of range, `ALLOCATION_OTHER_CUSTOMER`, `BANK_ACCOUNT_NOT_CONFIGURED` | Normal. Repeated `BANK_ACCOUNT_NOT_CONFIGURED` means no company bank account is active: tell the Super Admin |
| 500 | Server error | Alert. Collect the console line and the request path |

## 3. Daily data checks (read-only SQL)

1. **No double posting.** No `order_payments` reference appears twice for the same order. No `payment_reports` row is `verified` without a matching ledger entry.
2. **Unverified money never counts.** Receivables totals must equal invoice totals minus verified receipts and approved credit notes. The Accounts dashboard "Outstanding receivables" must equal `GET /api/finance/receivables` total.
3. **Dispatch state.** No order has `dispatch_status = 'dispatched'` while `dispatch_clearance_status = 'hold'` and the dispatch clearance rule is on. An order on credit hold after dispatch must have an audit row `financial_exception_after_dispatch`.
4. **Supplier advances.** For every row in `fin_supplier_advances`, `adjusted + recovered ≤ amount`. Status `settled` only when nothing is left. Every `ADV-ADJ SADV-nnnn` supplier payment has a matching row in `fin_supplier_advance_moves`.
5. **Exceptions.** No `fin_clearance_exceptions` row has `decided_by = requested_by`.
6. **Bank lines.** No `fin_bank_txns` line is `reconciled` with `reconciled_by = matched_by`. Duplicate imports are marked `duplicate`, not added twice.

## 4. Security events to review weekly

These audit actions are in the audit log (Control Centre → 2.14 → Activity & Audit):
- `finance_settings_changed`: rights, scopes and limits, with the reason and old / new values
- `finance_rule_added`, `finance_rule_changed`: approval matrix
- `bank_account_added`, `vendor_bank_details_viewed`
- `finance_override`: the Super Admin approved a mismatched supplier invoice, with a reason
- `finance_report_exported`: who downloaded which report
- `dispatch_clearance_reevaluated`, `financial_exception_after_dispatch`
- `finance_exception_requested`, `finance_exception_approved`, `finance_exception_rejected`

## 5. Backups and data

No new database file. New tables (created automatically on start):
- `fin_supplier_advances`
- `fin_supplier_advance_moves`
- `fin_clearance_exceptions`

They are in the normal SQLite backup. Uploaded proofs and finance documents stay in the existing upload folders.

## 6. Performance

The clearance queues and the dashboard read all confirmed orders on each request. At the current size this takes well under a second. Re-check response times when confirmed orders pass a few thousand.
