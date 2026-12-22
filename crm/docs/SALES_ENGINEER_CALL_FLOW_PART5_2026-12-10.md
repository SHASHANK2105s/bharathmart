# Sales Engineer Call Flow — Part 5: Acceptance, Customer PO and Order Handover

**Date:** 10 December 2026  
**Status:** Existing order, PO and production-release workflows integrated with safer acceptance capture and a PO release gate; full Part 5 remains partial. Not committed or deployed.

## Existing CRM workflows reused

- Customer response and quotation revisions use the existing quotation lifecycle and revision history.
- The Customer POs panel records the customer PO number, date, value, channel, document, payment terms, delivery date, notes and PO history. The first PO creates the order record; it does not itself confirm or release the order.
- Existing PO issue handling routes open discrepancies to the Super Admin and the State Head for the customer's state.
- Existing order management handles management confirmation, technical Stage 6A approvals, Accounts' verified advance and financial clearance, and Production release. Existing technical handoff carries the quotation/technical snapshot forward. No duplicate order, accounts or production module was created.

## Changes in this handoff

- Customer response outcomes now include **Accepted**, **Accepted subject to clarification**, **Revision requested**, **Negotiation required**, **Decision pending** and **Rejected**, alongside the existing compatibility outcomes. Only an exact **Accepted** response sets quotation status to accepted; the other outcomes do not create an accepted order.
- The response form defaults to **Decision pending** for a quote without a recorded response, avoiding a preselected acceptance.
- An acceptance records response date, the accepted quotation revision, optional confirming customer contact and acceptance remarks. Reopening a negotiation after acceptance clears the active accepted revision and returns the quote to a non-accepted status; audit history remains.
- Acceptance, sharing and sending are blocked when the quote is past its validity date or already expired, in addition to the existing approval gate.
- The Customer POs panel now says the first PO creates an order record. It no longer tells the Sales Engineer that the order is already confirmed.
- Management order confirmation and Production release now consult a customer-PO gate. A recorded PO must have a number, date, document and positive value. A PO amount that differs from the accepted quotation cannot pass confirmation without a corrected matching PO or an authorized State Head / Super Admin decision to accept the PO. An open PO issue always blocks confirmation and release. The release-check endpoint shows the PO gate explicitly.
- The PO exception retains the existing scoped issue workflow and audit record; it does not grant Sales Engineers authority to verify payments, confirm orders, clear Accounts checks or release production.

## Additive data changes

- The quotation schema initializer adds nullable `acceptance_contact` and `acceptance_remarks` fields when first used. Existing response date and accepted-revision fields remain authoritative.
- The order release service uses the existing PO fields and `po_issues` records. No new order or financial tables were introduced by this handoff.
- All tests used disposable databases. No live database was migrated or financial record changed.

## Verification

Focused tests on 10 December used disposable databases and passed:

| Suite | Result |
|---|---:|
| Customer acceptance, accepted-revision guard, PO history, mismatch review, confirmation/release block and authorized exception API | 22/22 |
| Order release separation, now including customer PO check | 28/28 |
| Quotation-to-order journey | 40/40 |
| Quotation response and PO workflow API | Passed (suite exit code 0; suite emits no aggregate count) |
| Quotation journey browser | 11/11 |
| Quotation approval browser | 15/15 |
| Sales Engineer quick-quote browser | 56/56 |
| Customer POs browser workflow | **Not available as a dedicated browser suite** |

Part 4 discount-policy browser and API suites also passed (11/11 policy browser; 21/21 configured escalation; 26/26 quotation approvals). Syntax checks passed for the changed server, browser and test files; `git diff --check` passed.

## Remaining gaps and limitations

- PO amount is compared automatically to quotation net and GST-inclusive totals. Quantity, machine/specification, payment terms, delivery, GST and billing differences need an employee to raise a typed PO issue; the CRM does not parse and compare those fields from uploaded PO documents.
- Order confirmation is the existing commercial confirmation step. There is no separate structured PO verification signature/role stage beyond the existing authorized mismatch decision and order confirmation.
- A separate customer acceptance document/correspondence attachment is not stored on the acceptance response. The existing customer PO document is retained in PO history when supplied.
- Existing technical questionnaire and Stage 6A approval workflow is reused, but the Part 5 brief's complete handover bundle to Technical, Production/Project, Purchase/Stores and Installation/Service is not a single routed package with acknowledgements. Existing notification/handover coverage is not proof of that complete workflow.
- Sales Engineer does not yet have a dedicated consolidated tracker with every Part 5 state (acceptance, PO verification, technical/commercial/Accounts review, advance and handover). Existing My Day, Customer POs and order progress surfaces remain separate.
- No dedicated browser end-to-end test currently covers Customer POs upload, mismatch decision and final order confirmation in one browser journey. API isolation tests exercise those transitions and the existing quotation/order browsers remain green.
- Acceptance contact and remarks are optional because the CRM has no approved business rule requiring them. Verbal confirmations must not be treated as a substitute for a required customer PO or other company-required evidence. Any such requirement needs an approved policy.

**Conclusion:** This handoff adds clearer acceptance capture and prevents incomplete or unresolved mismatched customer POs from passing order confirmation and Production release. Part 5 remains partial until the structured PO comparison/verification, complete multi-team handover, unified Sales Engineer order tracker, acceptance evidence policy and Customer POs browser E2E suite are completed.

## Release state

Local working tree only. No commit, push, deployment, live data edit, or port 5000 server restart was performed.
