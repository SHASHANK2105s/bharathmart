# Accounts / Finance — employee guide (Panel 2.14)

For new Accounts staff of the TECHNOPAC CRM. Pictures and recordings use fictional demo data only.

## What this panel is for

Goal: no machine leaves without the agreed money, and every rupee in or out is checked and recorded.

- **Verify receipts:** Payments reported by Sales are matched to the bank.
- **Clear orders:** Production and dispatch clearance by payment plan.
- **Invoices & GST:** Customer invoices, credit notes, GST data.
- **Pay suppliers:** Match bills, approve, pay, record UTR.
- **Follow up:** Outstanding ageing, statements, reminders.

**Accounts never…** marks a machine manufactured, tested, dispatched or installed, changes machine specs or approved quotation rates, or approves its own exception. Releasing payments and bank details are separate rights.

## Your day

1. **Punch in** — Attendance
2. **Check the Dashboard** — Pending actions
3. **Verify payments** — Customer Payments
4. **Clear or hold orders** — Approvals
5. **Supplier bills** — Supplier Invoices / Payments
6. **Follow up overdue** — Outstanding
7. **Punch out** — Attendance

Meanwhile the CRM recalculates outstanding and ageing, sends payment reminders once, and tells Production the moment an order is cleared or held.

## What you do by hand

1. **Verify customer payments.** Match amount and UTR to the bank; reject with a reason.
2. **Clear or hold orders.** Production and dispatch clearance; hold needs a reason.
3. **Generate invoices.** For orders that are ready; credit notes and refunds by approval.
4. **Supplier bills and payments.** Match the bill, request payment, record the UTR.
5. **Follow up outstanding.** Remarks, statements, reminders to customers via Sales.
6. **Reconcile the bank.** Import, confirm suggested matches.

## What the CRM does for you

- Calculates outstanding, overdue and ageing
- Shows what each order needs by dispatch
- Bell notices to Production on clearance or hold
- Payment reminders once — no duplicates
- Suggests bank matches for reconciliation
- Refuses duplicate supplier invoices
- Blocks self-approval of refunds and advances
- GST figures from invoices
- Audit history with who, when and why
- Reports and statements from the same data

## Screens

### Screen 1 — Dashboard

Picture: `screenshots/01-dashboard.png`
1. 16 live cards: invoiced, received, outstanding, overdue, payables…
2. Payments reported by Sales Engineers, waiting for you to verify
3. Orders waiting for production / dispatch clearance
4. Net cash movement in the CRM (not a bank balance)
5. Receivables ageing
6. Pending actions: one click opens the queue

### Screen 2 — Customer Payments and Verify

Picture: `screenshots/02-customer-payments.png`
1. Record a receipt yourself
2. Verify a payment the Sales Engineer reported (proof attached)
3. Verified payments ledger

Picture: `screenshots/03-verify-payment.png`
1. Decision: verified against the bank, or reject
2. Note (a reason is required to reject)

### Screen 3 — Approvals: production and dispatch clearance

Picture: `screenshots/04-approvals-dispatch.png`
1. Queues: production clearance, dispatch clearance, holds, exceptions
2. Orders on commercial hold
3. Clear for dispatch (plan amount verified)
4. Commercial hold, clarification or exception request

Tip: Each order shows the plan, what is needed by dispatch, verified, still due, terms and holds.

### Screens 4 & 5 — Outstanding and Customer Invoices

Picture: `screenshots/05-outstanding.png`
1. Ageing buckets: not due, 1–30, 31–60, 61–90, over 90 days
2. Over 90 days overdue
3. Record a follow-up remark
4. Customer statement

Picture: `screenshots/06-customer-invoices.png`
1. Generate invoices for orders that are ready
2. Overdue customer payments

### Screens 6–8 — Supplier Payments, Advances, Expenses

Picture: `screenshots/07-supplier-payments.png`
1. Payments due to suppliers
2. Request payment (approval, then a separate person pays)

Picture: `screenshots/08-advances.png`

Picture: `screenshots/13-expenses.png`

### Screens 9–12 — GST, Bank, Reports, Notifications

Picture: `screenshots/09-gst.png`

Picture: `screenshots/10-bank.png`

Picture: `screenshots/11-reports.png`

## Recordings (captioned, no sound)

- **Verify a customer payment** — `recordings/ACC-REC-01_Verify_customer_payment.mp4` (34 s)
- **Clear an order for dispatch** — `recordings/ACC-REC-02_Clear_order_for_dispatch.mp4` (40 s)
- **Put an order on commercial hold** — `recordings/ACC-REC-03_Commercial_hold.mp4` (36 s)

## Who to ask

- Business rules (limits, approvals, timings): **Super Admin**.
- Login, access or system problems: **IT Administrator** (the ? button in the header).
