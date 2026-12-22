# Accounts / Finance — manual testing guide

Panel: 2.14 Accounts / Finance · Prepared 13 Dec 2026
Audience: the owner or a tester checking the panel by hand on the preview.

## Before you start

- **Preview address:** http://localhost:5073/. This is a separate throw-away copy with made-up data. It does not touch the live CRM on ports 4000 / 5000.
- **Password for every login below:** `AccPreview@2026`
- **Start the preview** (if it is not running): in the project folder run `node scripts/accounts-preview.js`. Wait for `PREVIEW READY`. Every restart begins again with fresh data.
- All companies, people, bank accounts and references are fictional. Nothing is sent to anyone.

| Login | Role | Use it for |
|---|---|---|
| accounts.preview@technopac.test | Accounts (default rights) | Most tests |
| accounts2.preview@technopac.test | Second Accounts person (all Finance rights) | Approving and releasing what the first person prepared |
| sa.preview@technopac.test | Super Admin | Control Centre → 2.14, final approvals, exceptions |
| director.preview@technopac.test | Sales Director | Deciding exception requests |
| production.preview@technopac.test | Production | Seeing the dispatch clearance / hold from the Production side |
| se.preview@technopac.test | Sales Engineer | Reporting a payment; checking there is no Accounts access |

### Made-up orders in the preview

| Order | Customer | Situation |
|---|---|---|
| ORD-AC101 | Kaveri Foods | Plan 30 / 60 / 10 %. Advance verified. **Waiting for production clearance** |
| ORD-AC102 | Chennai Snacks | Plan 50 / 50. Machine ready. Dispatch money not paid; ₹50,000 reported, not yet verified |
| ORD-AC103 | Hubli Agro | Approved credit terms: 20 % advance, 80 % in 45 days. Machine ready |
| ORD-AC104 | Royal Spices | Advance cheque reported (not verified). **On commercial hold** |
| ORD-AC105 | Old Mill Foods | Invoice 130 days old, ₹50,000 received. **Over 90 days overdue**, with a follow-up remark |

Other records:
- Supplier invoices: DS/AC/201 (billed for 10 sensors, only 5 accepted, so it is a mismatch sent to Purchase) and ST/AC/301 (approved, payment request of ₹60,000 waiting).
- Two supplier advances: one approved, one requested.
- Expense claims EXP-AC1 / 2 / 3.
- A ₹10,000 employee advance.
- A credit note, a ₹2,000 refund request, and two imported bank statement lines.

## 1. Sign-in and menu

1. Sign in as **accounts.preview**. You land on **Dashboard**.
2. The left menu has exactly 15 items, in this order:
   1. Dashboard
   2. Customer Invoices
   3. Customer Payments
   4. Outstanding (Customers)
   5. Supplier Invoices
   6. Supplier Payments
   7. Expenses
   8. Advances
   9. Credit Notes & Refunds
   10. GST & Tax
   11. Bank & Reconciliation
   12. Approvals
   13. Reports
   14. Notifications
   15. Attendance
3. Long names wrap onto two lines. None is cut off.

**Expected:** dashboard cards show amounts and counts; a 7-day receipts / payments chart; invoice status; receivables ageing; recent transactions; actions waiting. The "Net cash movement" card says it is not a bank balance.

## 2. Customer invoices

1. Customer Invoices → set **Period** to *All time*. You see the invoices for Chennai Snacks, Hubli Agro and Old Mill Foods with the CGST / SGST split.
2. **Generate invoice** → choose ORD-AC101 → HSN `8422` → Save.

**Expected:** a new invoice number appears. Click the number to open the printable tax invoice (company GSTIN, customer, HSN, taxable value, GST, total). Values come from the approved order and cannot be changed here.

## 3. Customer payments: verify and reject

1. Customer Payments → under "Other payments waiting for verification":
   - Chennai Snacks **UTR-AC-PEND-1** → **Verify** → *Verified against the bank* → Save.
   - Royal Spices **CHQ-AC-104** → **Verify** → *Reject*, with a reason → Save.

**Expected:** the first moves to the verified ledger and lowers the balance. The second is rejected and never counts. A reject without a reason is refused.

2. **Record receipt** → amount 10000, method NEFT, reference `UTR-TEST-1`, allocations `<Chennai invoice no> = 10000` → Save.

**Expected:** the receipt shows *pending*. It does not change any balance until **accounts2.preview** verifies it. The person who recorded it cannot verify it.

## 4. Outstanding

1. Outstanding (Customers). Old Mill Foods is in **Over 90 days**, with the last follow-up ("Customer promised the balance next week").
2. Click **Statement** on Old Mill Foods.

**Expected:** Reports opens the customer statement (invoice, verified payment, running balance).

## 5. Production clearance, dispatch clearance and commercial hold (§15)

1. Approvals → **Production clearance** tab → ORD-AC101 → **Clear for production** → Save.
   **Expected:** it leaves the queue. The order stage is *not* changed by Accounts; Production releases it.
2. Approvals → **Dispatch clearance** tab. Ready machines are listed first.
   - ORD-AC103 (credit terms): "Required by dispatch" is only the 20 % advance, so it shows **Met** → **Clear for dispatch**.
   - ORD-AC102: still due by dispatch → **Commercial hold** → reason → Save.
3. Sign in as **production.preview** → Production → Dispatch Readiness.
   **Expected:** ORD-AC103 is cleared; ORD-AC102 shows the commercial hold. Dispatching ORD-AC102 is refused.
4. Back as Accounts: Approvals → **Commercial holds** → **Payment history** on ORD-AC102.
   **Expected:** the plan, verified and reported payments, and the decisions (including the hold).
5. **Request exception** on ORD-AC104 (reason of at least 10 characters).
   - Sign in as **director.preview** (or Super Admin) → Approvals → Exception requests → Decide.
   - **Expected:** the person who asked cannot decide it.
6. **Hold after clearance:** clear an order for dispatch, then place an order hold (**Commercial hold** on the Production clearance tab, or the order hold).
   **Expected:** the dispatch clearance goes back to *hold* and Production is told. If the order was already dispatched, the hold is recorded as a financial exception; the shipment is not reversed.

Accounts never sees a button to mark anything manufactured, tested, dispatched, delivered or installed.

## 6. Supplier side

1. Supplier Invoices: **DS/AC/201** shows the quantity / value mismatch and *Clarification* (with Purchase). It cannot be approved.
2. Sign in as **accounts2.preview** → Supplier Payments → the ₹60,000 request on ST/AC/301 → **Decide**.
   **Expected:** without an approval limit it is refused: only the Super Admin approves. Set a limit for this person in Control Centre → 2.14 → Approval Matrix, or decide as the Super Admin.
3. After approval, **Record payment** (needs the Execute payments right) with a UTR.

## 7. Advances

1. Advances → **Supplier** tab:
   - The approved advance (Steel Traders): **Record payment** (as accounts2, needs a UTR).
   - Then **Adjust against invoice** → ST/AC/301 → 20000.
   **Expected:** the advance becomes *settled*; the invoice balance drops by ₹20,000. An adjustment larger than the advance, or against another supplier's invoice, is refused.
2. **Customer** tab: verified advances per order. **Employee** tab: the ₹10,000 advance with its open balance.

## 8. Expenses, credit notes and refunds

1. Expenses: **Verify** EXP-AC1 (as accounts.preview). **Pay** EXP-AC3 with a voucher number (as accounts2).
2. Credit Notes & Refunds → Refunds: the ₹2,000 refund for Old Mill Foods.
   - The person who requested it cannot approve it.
   - After approval, **Record paid** needs a bank reference.
   - A refund above what was paid is refused.

## 9. GST and bank

1. GST & Tax: output tax from invoices, input from supplier invoices, net. It never says a return was filed.
2. Bank & Reconciliation: UTR-AC-OLD-1 is *Suggested* → **Reconcile** with a note. UNKNOWN-AC-1 stays unmatched. Importing the same line again is marked *Duplicate*.

## 10. Reports, notifications, attendance

1. Reports: pick *Dispatch clearance*, *Commercial holds*, *Supplier advances*, *Customer statement*. **Export** downloads a CSV. A user without the Export right does not see it, and the server refuses.
2. Notifications: tabs All / Unread / Actions / Approvals / Reminders / Updates. **Mark read** and **Mark all as read**.
3. Attendance opens the normal attendance screen.

## 11. Access checks

1. Sign in as **se.preview**: there is no Accounts menu. Opening `/api/finance/v2/dashboard` returns *refused*.
2. Production, Purchase, Dealer, IT Admin and Inside Sales users are also refused. This is covered by the automated test.

## 12. Super Admin (Control Centre → Panels → 2.14 Accounts / Finance)

Sign in as **sa.preview**. Seven pages:
1. Overview
2. Finance Rights & Scope
3. Approval Matrix
4. Credit, Reminder & Matching Rules
5. Company Bank Accounts
6. Feature access
7. Activity & Audit

Each save asks for a reason. Check that the change and the reason appear in Activity & Audit. See the Super Admin configuration guide for details.
