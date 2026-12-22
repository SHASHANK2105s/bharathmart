# Accounts / Finance — decisions needed from the owner

Panel: 2.14 Accounts / Finance · Prepared 13 Dec 2026
Audience: the owner / management. Each item says what the CRM does today and what needs deciding. Nothing here was decided by the developer. Where a choice was needed to build, the safest option was used and is marked "current behaviour".

## A. Business rules (need your decision)

| # | Question | Current behaviour | Options |
|---|---|---|---|
| A1 | Dispatch with money still due: must an approved exception exist first? | Accounts may clear dispatch with money still due only if they write a reason (approved credit terms, exception reference). Requesting an exception is available; it is decided by the Super Admin or Sales Director and shown on the order, but it is **not** required before clearing. | (a) keep; (b) require an approved exception whenever money is still due by dispatch |
| A2 | Approval limits per Accounts approver | None set. Every supplier invoice, supplier payment, supplier advance, refund and credit / debit note comes to the Super Admin for final approval. | Set limits per person / type in Control Centre → 2.14 → Approval Matrix |
| A3 | Employee advances: request → approve → pay? | Accounts / Super Admin record an advance as already paid (with reference); no request or approval step. | (a) keep; (b) add employee request + manager approval before payment |
| A4 | Reversing a verified payment (for example, a cheque bounces after verification) | Not built. A verified payment cannot be reversed from the screen. A commercial hold can be placed, and that blocks dispatch and re-checks any clearance. | Who may reverse, with what approval, and whether a reversal reopens production / dispatch clearance |
| A5 | Correcting a wrong allocation of a receipt | Not built as an edit. The receipt is rejected (with a reason) before verification and recorded again. | (a) keep; (b) allow a correction with approval and audit |
| A6 | Invoicing per milestone (partial invoices) | One invoice per billing event from the approved order. | Confirm whether each instalment needs its own tax invoice |
| A7 | Tax mismatch on supplier invoices | The match checks quantity / value against the PO and goods receipt within the tolerance; tax amount is not separately compared. | Confirm the rule for a GST difference (tolerance, who approves) |
| A8 | Service / AMC / spare-part billing | Not built in Accounts. Chargeable service, warranty (no charge) and AMC invoices need rules: who raises the charge, when the AMC becomes active (on payment or on order). | Provide the billing rules for service visits, AMC contracts and spares |
| A9 | Marketing expenses in Accounts | Not connected. Marketing campaign budgets stay in Marketing. | Confirm whether campaign spend should come to Accounts for verification / payment |
| A10 | Payment clarification for Sales Engineers | Accounts rejects a report with a reason; the Sales Engineer reports it again. No "ask for clarification and resubmit" step on the same report. Clarification exists for clearances (production / dispatch). | (a) keep; (b) add a clarification state on payment reports |
| A11 | Customer Invoices default period | Opens on "This month" (existing behaviour); "All time" is one click away. Outstanding always shows everything still owed today. | (a) keep; (b) open on "All time" |

## B. Settings to confirm (exist, with defaults)

| Setting | Default | Where |
|---|---|---|
| Default credit days | 30 | Control Centre → 2.14 → Credit, Reminder & Matching Rules |
| Reminder before due date | 3 days | same |
| Approval escalation time | 48 hours | same |
| Supplier invoice matching tolerance | 1 % | same |
| Supplier payment needs an approved request | On | same |
| Two-step sign-in for bank details / payment release / refunds | Off | same |
| Dispatch clearance by Accounts required | Off unless switched on | Production → Workflow Rules |
| Production clearance by Accounts | On (unless switched off) | Setup (opened from 2.14 → Rules) |
| Verified advance before production | As set on the existing Setup page | same |
| Payment follow-up rules (overdue days, reminders, escalation) | 7 / 3 / 7 and 15 days | Setup (opened from 2.14 → Rules) |

## C. Business data needed before go-live

- Company bank account(s) that customers pay into. Until one exists, Sales Engineers cannot report bank / UPI payments.
- Company billing details for invoices: legal name, address, GSTIN.
- Which person releases payments (Execute payments right), which person approves supplier payments and refunds, and their limits.
- The final price list (still interim, see the price list note) — invoices take values from approved orders.

## D. External connections (not built, outside this brief)

- Live bank feed: statements are imported as CSV files.
- GST portal: GST figures are prepared for review only; no return is filed and no acknowledgement is generated.
- Tally / accounting software sync: the existing Tally export tab only.
- Payment gateway / UPI collection links: not connected.
- E-mail / WhatsApp reminders to customers or suppliers: not sent from Accounts (in-CRM notices only).

## E. Not decided here (outside the Accounts brief)

- The six open Sales Engineer decisions (3 % discount, provider keying, accepted-no-PO, In-Meeting incoming, and the others in the Sales Engineer report) are untouched.
