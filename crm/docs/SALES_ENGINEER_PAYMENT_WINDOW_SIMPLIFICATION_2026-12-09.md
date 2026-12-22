# Payment window simplification — 9 Dec 2026

## What changed

- Put the payment amount first, with clear quick choices: **This instalment**, **Full balance**, or **Other amount**.
- Grouped the payment method, transaction number, and date under **Payment details**.
- Marked the receipt and note as optional.
- Shortened the schedule labels and action buttons; on phones, payment stages display as readable cards instead of a wide table.
- Kept the same payment submission, Accounts verification, and order balance rules.

## Verification

- Desktop and 390 px phone screenshots captured and visually checked using the isolated preview database.
- Full-balance choice updated the amount to ₹4,95,600 and showed that the full balance would be cleared.
- Isolated suites: `collections-verification` 29/29, `instalment-payment-verification` 11/11, `pending-payments-verification` 8/8, `collections-browser` 10/10, `instalment-payment-browser` 10/10, and `payment-workflow-verification` passed. Overall: 6/6 suites passed.
- `node --check public/js/app.js` and `git diff --check` passed.
- No live financial data was modified.

Screenshots:

- Desktop: `agent-shots/simple-payment-window-final/01-js_window_openOrderPayments_ORD_DEMO_T7_.png`
- Phone: `agent-shots/simple-payment-window-phone/01-js_window_openOrderPayments_ORD_DEMO_T7_.png`

