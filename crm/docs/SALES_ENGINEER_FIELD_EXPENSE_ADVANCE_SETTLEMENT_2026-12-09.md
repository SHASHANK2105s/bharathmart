# Field expense and advance settlement

## Decision

Treat an office advance as money already given for a specific field trip. The employee submits the actual expenses after the visit and links each claim to that advance. The company pays only any approved balance above the trip funds. If the advance covers the approved expenses, Finance closes the claims against the advance without paying the same money a second time. Any unused money remains visible as a balance with the employee until Accounts records its return.

## Who does what

1. **State Head:** In **Expense advances**, select an active Sales Engineer or Service Engineer in the State Head's own state. Enter the amount, actual payment date and method/reference, visit purpose, and the trip start/end dates. A State Head cannot create an advance for themself, another state, or record a return or reimbursement.
2. **Employee:** In **Expenses**, submit each actual cost with its visit date and proof. Select the advance for that trip. The same advance can be selected for travel, meals, tolls, lodging, and other lines from that visit. A claim on a date covered by a dated advance cannot be submitted without linking it to that advance. The server also rejects a claim outside the selected trip dates or before the advance was paid.
3. **Sales Head / Super Admin:** Continue to approve or reject the claims under the existing approval process. No approval authority was added to State Heads.
4. **Accounts:** Verify every receipt for the visit, then use **Pay** on one of its claims. The system checks the whole visit group. It blocks settlement while a claim is awaiting a decision or a bill is unverified.
5. **Accounts / Finance:** If approved actual expenses exceed the remaining trip funds, enter the real payment reference. Finance records only the net balance paid, links a settlement ledger entry to the original advance, and marks the group's claims settled. If trip funds cover the approved expenses, confirm the zero-cash settlement; no payment reference or cash payment is recorded. Accounts can link money returned by the employee to the original advance.

## Calculation

`Trip funds available = original advance + later linked settlement payments - linked returns`

`Finance pays = max(0, approved and verified trip expenses - trip funds available)`

Example: State Head pays ₹6,000. The employee submits two claims totalling ₹11,000. After both are approved and Finance verifies both receipts, Finance pays ₹5,000 and records ₹11,000 as the actual expense. The ledger then shows ₹6,000 advance + ₹5,000 later payment - ₹11,000 approved expenses = ₹0 due.

If a ₹10,000 advance covers ₹4,000 of approved costs, Finance records a ₹0 cash settlement. The remaining ₹6,000 stays as money with the employee until the return is recorded. If ₹3,000 of that advance was already returned before the ₹9,000 visit cost is settled, only ₹7,000 remains available and Finance pays ₹2,000.

## Records and safeguards

- Existing claims and old advances remain unchanged. Claims without an explicit trip advance keep the existing individual claim payment behavior for backward compatibility.
- Claims store an optional `advance_id`; field visit advances store their date range and purpose; related returns and settlement payments store `related_advance_id`.
- `payment_amount` records the actual cash reimbursed per claim line. The expense report distinguishes actual expense from cash paid. Cash/bank reporting and bank matching use the cash-paid amount, so advance-covered portions are not represented as cash outflow.
- Advances, cancellations, claims, approvals, Finance verification, reimbursements and linked settlements keep their existing audit trail. Wrong advance entries are cancelled with a reason, not deleted.
- State Head access is enforced in the API by employee tier and matching state; hiding the menu is not the security control. Expense approvers and Finance rights retain their existing controls.

## Verification

- Isolated `expense-advances-verification.js`: **24/24 passed**. Covers existing advance behavior, State Head state boundaries, self/role restrictions, trip claim linkage/date checks, verification gating, over-spend net payment, no-cash under-spend, linked returns, and net cash/bank reporting.
- Isolated `finance-panel-verification.js`: **62/62 passed**.
- Repository screenshot helper verified the Sales Engineer claim list and claim dialog at desktop and 390px phone width; it also verified the State Head advance form/roster and Accounts Finance Expenses screen.
- Browser flow on the disposable preview: State Head records a dated advance; the Sales Engineer sees it appear in the claim selector for the matching visit date, the field becomes required, and the trip/date/amount are displayed. The preview-only test record was discarded when the preview process stopped.
- Repository crawl on isolated preview: Sales Engineer **11 screens, 0 problems**; State Head **14 screens, 0 problems**; Accounts **8 screens, 0 problems**.
- `node --check` passed for changed server/client/test JavaScript.

## Delivery state

Local working-tree changes only. Nothing committed or deployed. No live database was modified; API tests used isolated disposable databases and the screen crawl used the read-only preview copy on port 5055.
