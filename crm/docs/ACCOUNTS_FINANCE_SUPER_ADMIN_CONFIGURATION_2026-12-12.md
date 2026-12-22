# Accounts / Finance — Super Admin configuration guide

Panel: 2.14 Accounts / Finance · Prepared 13 Dec 2026 (brief dated 12 Dec 2026)
Audience: the Super Admin who sets up the Accounts team.

Everything below is in **Control Centre → Panels → 2.14 Accounts / Finance**. Every save asks for a reason. The reason, the old value and the new value go to the audit log. Only the Super Admin can make these changes. An Accounts user who calls the same address directly gets "403 refused".

Nothing here is pre-filled with amounts, percentages, tax rates or bank details. The CRM uses only what you enter.

---

## 1. Overview page

Shows the queues waiting for Accounts and the rules currently in force:

- Payments waiting for verification
- Orders waiting for production clearance
- Orders waiting for dispatch clearance
- Commercial holds
- Supplier invoices to check or approve
- Supplier advances to approve

Click a tile to open that queue in the Accounts panel. **Open the Accounts panel** opens the panel itself.

## 2. Finance Rights & Scope

A table of Finance users with the 13 Finance rights as tick boxes:

| Right | What it allows |
|---|---|
| View invoices | See customer invoices, outstanding, statements |
| Create invoices | Generate invoices from approved orders, set due dates |
| Record receipts | Record customer receipts and advances |
| Verify payments | Verify or reject payments reported by Sales / Service; import bank statements |
| View bank information | See full bank account numbers; add company bank accounts |
| Prepare supplier payments | Record supplier invoices, prepare payment requests, request supplier advances |
| Approve supplier payments | Approve supplier invoices, payment requests and supplier advances (within the approval matrix) |
| Execute payments | Record that a payment was actually made (UTR / cheque). Kept separate on purpose |
| Approve refunds | Approve customer and vendor refunds |
| Post adjustments | Credit notes, debit notes, bank review decisions |
| Manage expenses | Verify and pay expense claims |
| View reports | Open the Reports section |
| Export data | Download reports as CSV |

**Default for a new Accounts user:** view invoices, create invoices, record receipts, verify payments, prepare supplier payments, manage expenses, view reports, export data. **Not** given by default: bank information, approving supplier payments, executing payments, approving refunds, posting adjustments.

**Separation of duties.** Where possible, give Verify payments, Approve supplier payments, Execute payments and Approve refunds to different people. The server always refuses anyone approving their own entry.

**State scope.** Optional. A person with states listed sees and acts only on those states' invoices, payments, bank accounts and suppliers. Leave it empty for all India.

## 3. Approval Matrix

Without any rule, **only the Super Admin gives final approval** of:
- supplier invoices
- supplier payments and supplier advances
- refunds
- credit and debit notes
- adjustments

To let an Accounts approver decide, add a limit:

- **Approver:** the person.
- **Transaction:** a type such as Supplier payment or Customer refund, or "Any finance transaction".
- **Maximum amount (₹):** the most this person approves.
- **Above the limit, escalate to:** the next approver (default Super Admin).
- **Only for these states:** optional.
- **Final authority:** optional.

Above the limit the item is escalated, not approved. Use **Switch off / Switch on** to retire or restore a rule without deleting it.

## 4. Credit, Reminder & Matching Rules

| Setting | Range | Default |
|---|---|---|
| Default credit days on a new invoice | 0–365 | 30 |
| Reminder this many days before an invoice is due | 1–30 | 3 |
| Escalate an approval waiting longer than (hours) | 1–720 | 48 |
| Supplier invoice matching tolerance (%) | 0–10 | 1 |
| Every supplier payment needs an approved payment request | on / off | on |
| Two-step sign-in for bank details, payment release and refunds | on / off | off |

Reminders are in-CRM notices only (the bell and Accounts → Notifications). Nothing is sent to customers or suppliers.

**Rules kept on their existing pages (one place each):**
- Payment follow-up rules, the verified-advance gate, the production clearance switch, payment-term templates and discount limits: the link opens the existing Setup page.
- Dispatch clearance by Accounts: **Production / Project Team → Workflow Rules**. One switch governs both panels.

## 5. Company Bank Accounts

Lists the company accounts customers pay into, with numbers masked.

**Add a company bank account:** label, bank name, account number (6–20 digits), IFSC (optional), state (optional). Enter the company's real details only.

Until at least one active account exists, Sales Engineers **cannot report bank or UPI payments**. The screen tells them why.

There is no live bank connection. Bank statements are imported as files in Accounts → Bank & Reconciliation.

## 6. Feature access (existing)

The panel's features and how access is checked (feature check, module check). Use **Edit feature access in Employees & Roles** for role-wide changes.

## 7. Activity & Audit

All Accounts configuration changes and key actions, searchable:
- settings and rights changes
- approval rules
- bank accounts
- clearances, holds and exceptions
- supplier advances
- report exports

---

## Exception approvals (no setting needed)

When Accounts asks for an exception (for example, dispatch with money still due):
- Only the **Super Admin or the Sales Director** decides it, never the person who asked.
- A reason is needed both to request and to decide.

## Checklist before go-live

1. Add the company bank account(s) (section 5).
2. Review each Accounts user's rights and give Execute payments to the person who actually releases money (section 2).
3. Decide the approval limits, if any (section 3). Until then, every approval comes to you.
4. Confirm the credit days, reminder days and matching tolerance (section 4).
5. Confirm the dispatch clearance switch (Production → Workflow Rules) and the payment follow-up rules.
