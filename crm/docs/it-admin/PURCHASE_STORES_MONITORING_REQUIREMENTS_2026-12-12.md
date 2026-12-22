# Purchase / Stores / Spare Parts: IT monitoring requirements

- **Date:** 12 Dec 2026
- **Status:** requirements only. These views will be built later in the IT Admin panel.
- **Access:** monitoring gives IT no business approval rights.

## 1. Background job

| Item | What to watch | Source |
|---|---|---|
| Hourly sweep `purchase_panel` | Last run time, error text, runs in the last 24 h | `recordSweep('purchase_panel')` in server.js (sweep status store); console `[Purchase Sweep Error]` |
| Reminder volume | Reminders sent per run; a sudden jump means a loop | sweep result count |

Alert if:

- the sweep has not run for 3 hours, or
- it fails 3 times in a row.

## 2. API failures

Count the 4xx and 5xx responses on `/api/purchase-panel/*` and `/api/purchase-panel/v2/*`, per endpoint, per hour.

Expected business refusals are normal and should be counted, not alerted:

| Code | Meaning |
|---|---|
| 403 | Wrong role, or no edit / approve / export right |
| 409 | Duplicate PR (`PR_DUPLICATE`), receipt before the PO is issued, not enough stock, a second receipt confirmation |
| 400 | Missing reason, out-of-range value |

Alert on:

- any 5xx, or
- a sharp rise in 403s from one user (possible probing).

## 3. Data consistency checks (daily)

1. **Stock ledger chain.** For each item, the running balance must equal `spare_parts.stock_qty`, and no balance may be negative. The test suite has the same check: "ledger chains and matches every balance".
2. **Reserved stock.** Reserved quantity must be ≤ stock plus incoming.
3. **Transfers.** Any transfer *in transit* for more than 7 days.
4. **Receipts.** GRNs with `client_key` must be unique per PO. The server enforces this; the check confirms it.
5. **Dispatches.** `stores_dispatches` must have one row per (ref_type, ref_id). A unique index enforces this.

## 4. Audit events to show

- **Purchasing:** `purchase_request_*`, `purchase_order_*` (including `purchase_order_amended`), `vendor_*`
- **Receipts:** `goods_received`, `goods_received_excess`, `grn_excess_kept`, `goods_inspected`, `grn_discrepancy_resolved`
- **Stock:** `stock_adjusted`, `stock_adjustment_requested`, `stock_adjustment_rejected`, `stock_transfer_sent`, `stock_transfer_received`, `stock_issued_to_job`
- **Dispatch:** `spare_request_dispatched`, `dealer_spare_dispatched`, `stores_dispatch_recorded`, `stores_dispatch_updated`, `stores_receipt_acknowledged`
- **Documents:** `purchase_order_pdf`, `goods_receipt_pdf`, `issue_slip_pdf`, `purchase_report_exported`, `stores_report_exported`, `stores_document_uploaded`
- **Rules:** `purchase_panel_rules_updated`, `stores_rules_updated`, `ops_rules_changed`, `purchase_request_duplicate_confirmed`

## 5. Documents and exports

- **PDF failures.** PO, GRN and slip PDFs that fail to generate return 5xx. Watch the error log for `pdf`.
- **Exports.** Every CSV export is audited with the user and the report kind. Flag more than 20 exports per user per day.
- **Uploads.** Uploaded files go to the existing upload folder. Watch disk usage and failed uploads.

## 6. Backups

- **Database.** The panel uses the main database only. There is no separate store.
- **Daily backup.** The existing daily backup covers it. Check that the backup ran and that the file size did not drop.

## 7. Outbound messages

- **Current setting.** Supplier e-mail and WhatsApp are off unless SMTP / WhatsApp credentials are set.
- **When credentials are added:**
  - Log each send attempt and its result.
  - Never write the credentials into logs.
