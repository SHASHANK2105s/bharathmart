# Sales Engineer Call Flow — Part 4: Negotiation and Discount Approval

**Date:** 10 December 2026  
**Status:** Core discount-routing integration implemented locally; broader negotiation workflow remains partial. Not committed or deployed.

## Existing workflow retained

The CRM already stores customer objections and responses in the lead action history, schedules follow-up through the shared task service, creates and revises quotations through the quotation lifecycle, and records discount decisions and prior quote revisions. Discount limits, approval status, GST recalculation, self-approval checks, scoped approver queues, audit events and SLA reminders remain in those existing services. This work did not add a second quotation or discount-approval system.

## Changes in this handoff

- Replaced the discount engine's hardcoded role ladder with the active policy's configured `next_approver_tier`, `further_escalation_tier` and `final_approver_tier` links. The resolver checks actual approver authority and continues along the configured chain when a role has no eligible approver in scope.
- Added the optional `mandatory_intermediate` policy setting. When enabled, the request first reaches the configured next role even if the request is above that role's limit; that approver can approve a lower amount or forward it using the existing approval action.
- Manual and automatic overdue escalation now follow the configured chain. They stop safely when configuration has no valid next tier; no role or discount limit is invented.
- Extended the existing Super Admin discount policy form and table to edit and display further escalation and mandatory intermediate review.
- Extended policy validation and persistence, and added regression coverage for the configured manual/automatic escalation chain and intermediate review.

## Compatibility and data

- Existing `discount_approval_policies` databases receive an additive `mandatory_intermediate INTEGER NOT NULL DEFAULT 0` column. Existing policies keep their prior routing unless an administrator enables the new setting or changes their route fields.
- The migration runs through the existing discount engine's schema initializer. No live database was opened or migrated during this work.
- The new UI continues to use current role/user, branch/state, transaction type, effective date and final-approver fields. Existing employee delegation records continue to be evaluated by the discount authority service; this work did not add a separate delegation editor.
- Quote revisions, approved base prices, existing approval history, notifications, RBAC and audit storage are preserved.

## Verification

All suites below use disposable databases. The focused run on 10 December completed **8/8 suites**:

| Suite | Result |
|---|---:|
| Configured escalation and approval reminder API | 21/21 |
| Quotation approval workflow API | 26/26 |
| Discount policy settings browser | 11/11 |
| Quotation approval browser | 15/15 |
| Quotation journey browser | 11/11 |
| Quotation response and PO workflow API | Passed (suite exit code 0; suite emits no aggregate count) |
| Customer PO API regression, including order confirmation gate | 20/20 |
| Order release separation API regression | 28/28 |

Part 1–3 regressions also completed **7/7 suites**: call outcomes 14/14; expected-price API 15/15; payment call outcomes 20/20; price requests 13/13; quotation-to-order journey 40/40; My Day browser 18/18; Sales Engineer quick-quote browser 56/56. JavaScript syntax checks passed for the changed server, browser and test files; `git diff --check` passed.

## Remaining gaps

- Customer changes to machine configuration, quantity, capacity, installation, delivery, payment terms or warranty do not yet feed a single typed technical/commercial review queue with reviewer assignment, decisions and history. Existing notes, quotation revisions and technical approval screens do not provide that complete Part 4 workflow.
- Discount policy has transaction-level controls, not a verified product-category discount authority model. No category limits were invented.
- A dedicated browser journey for recording a price objection, submitting a multi-level discount request, revising the approved quote and recording the customer's response has not been added. Existing approval and quotation browser suites cover their respective current screens.

**Conclusion:** The configurable discount escalation and Super Admin controls are implemented and regression-tested. Part 4 as a whole remains partial until the typed technical/commercial change review, category-specific policy model (if approved by the business), and complete negotiation browser journey are supplied and implemented.

## Release state

Local working tree only. No commit, push, deployment, live financial data edit, or owner server restart was performed.
