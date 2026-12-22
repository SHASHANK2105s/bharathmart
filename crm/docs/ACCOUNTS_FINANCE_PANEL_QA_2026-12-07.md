# Accounts / Finance Panel QA — 7 Dec 2026

## Result

The existing Accounts / Finance panel workflows remain implemented. This pass connects their detailed rights to Super Admin Panel-wise Controls without rebuilding the transaction panel. Tests use disposable databases; no live financial data or owner server was touched.

## Verified workflows

- Accounts-only access and restricted access for Sales and Purchase users.
- Invoice creation from confirmed orders, GST split, due dates, duplicate prevention, and state scope.
- Customer receipts, advances, idempotency, duplicate references, partial and split allocations, rejection, and two-person verification.
- Receivable balance updates, ageing, collection notes, and production advance gate.
- Supplier invoice entry, PO/GRN matching, mismatch clarification, approval limits, escalation, no self-approval, payment requests, and payment execution.
- Vendor bank detail restrictions and MFA checks for privileged actions.
- Credit/debit notes, customer/vendor refunds, and expense verification, approval, and payment controls.
- Bank statement import, duplicate and unmatched lines, suggested/manual matches, reconciliation, and history.
- GST summaries, all 19 report types, export permissions, audit events, and notification sweep idempotency.
- Finance UI: invoice and receipt dialogs, dashboard-card navigation, all 14 tabs, role-specific menus, and 390 px phone layout.

## Original Finance workflow baseline

- `node test/finance-panel-verification.js`: **50/50**.
- `node test/finance-browser.test.js`: **11/11**.
- `node scripts/agent/crawl.js --who accounts --port 5055`: **8 screens, 0 problems**.
- Browser check: **390 px width, no page-level horizontal scrolling**.

The prior screen crawl used the safe preview, which copied the dev database read-only to a temporary location and disabled email and WhatsApp. It was stopped after the crawl.

## Super Admin integration

The Finance API now resolves its existing rights through the central Finance feature actions, with the existing Finance Settings rights retained as a fallback. A one-time migration imports only explicit per-user Finance rights and does not overwrite existing central feature rows. Finance Settings and Panel-wise Controls synchronize to the same feature store; changes require an audit reason and have old/new values recorded. Central access changes also require confirmation.

Existing per-user Finance grants from before the integration retain their former authorization, including compatibility-origin entries that predate or bypass a matching broad module-matrix grant. New central edits are governed by the existing `accounts_payments` module gate. The compatibility exception is limited to Finance-origin rows so the migration does not silently remove previous access.

Branch/state/all-India scope is enforced by the Finance API and can only narrow existing Finance and CRM scope. Bank-account scopes are assigned explicitly; unassigned accounts are hidden from restricted users. The Receivables “Verify receipts and reconcile bank statements” action enforces the existing `verify_payments` right for statement import, matching, reconciliation and history; the separate Bank & Sensitive Data “View bank details” action controls unmasked account details. Finance approval limits are shown read-only in Panel-wise Controls from the live approval matrix and recent decision log; edits remain in Finance Settings and are marked Not Connected in the central editor.

### Connected central features

| Central feature | Effective Finance rights |
|---|---|
| Customer Invoices | View and create/issue paths |
| Receivables | Record receipts and verify payments |
| Supplier Payables | Prepare and approve supplier payments |
| Payments | Execute supplier payment requests |
| Expenses | Manage expenses |
| Financial Reports | View and export |
| Bank & Sensitive Data | Unmasked bank/vendor bank details |
| Adjustments & Refunds | Post adjustments and approve refunds |

The current API does not have separate invoice create/edit/issue/cancel permissions, nor separate tax feature permissions. Those controls are not fabricated. See [Super Admin Panel-wise Controls](SUPER_ADMIN_CONTROL_CENTRE.md) for the full precedence and scope rules.

### Integration verification

- Finance API: **62/62** (isolated database), including legacy access preservation, direct invoice/payment/export/bank API enforcement across both current Finance routes and legacy Accounts/Books/Collections routes, employee and role precedence, migration audit old/new values, state and branch scope, approval limits and two-person controls.
- Finance browser: **11/11**.
- Control Centre API: **18/18**, including missing-confirmation rejection and audited permission changes.
- Super Admin browser: **21/21**, including a real approval rule shown read-only with state, branch and amount limit.
- Role access: **142/142**.
- Existing role-permission editor browser: **9/9**.
- Safe-preview crawl at 1440 px: Accounts **8 screens, 0 problems**; Super Admin **38 screens, 0 problems**.
- Safe-preview crawl at 390 px: Super Admin **38 screens, 0 problems**. Accounts **8 screens**, with no page-level horizontal scroll; the existing horizontally scrollable bottom menu has a trailing “Expense advances” item extending past the viewport and is reported by the menu checker.

All test suites used disposable databases. The safe preview used a read-only clone at port 5055, with email and WhatsApp disabled, and was stopped after the crawl. The integration is local, uncommitted, and not deployed.

## Release note

This verifies the checked-in implementation against isolated scenarios. It is not a live financial-data acceptance run and does not replace owner review of company-specific approval limits, GST identity, or account setup. The work is local and uncommitted; it has not been deployed.
