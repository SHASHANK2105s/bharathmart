# BharathMart — Payment, Commission & Financial Readiness

**Date:** 2026-12-08

- **Channels**: Razorpay Orders/Route (`paymentAdapter.ts`), Cashfree PG (`CashfreePaymentProvider.ts`), Direct UPI (`upi.ts` + UTR seller/admin `verify-upi`), COD (capped), Approved B2B terms.
- **Critical Hardening Verified**:
  - `paymentAdapter.ts` & `paymentProviderFactory.ts` fail closed if `PAYMENT_PROVIDER=mock` or mismatch occurs in `NODE_ENV=production` — unsigned/mock checkouts, signature checks, or mock refunds cannot execute in prod.
  - `POST /api/orders/:id/verify-upi` enforces atomic single-claim verification and posts `ORDER_CAPTURE` ledger entries + payment record idempotently.
  - Server-side `order.routes.ts` checkout resolves `NegotiatedContractPrice > Offer > Variant > LocationPrice > VolumeSlab > Catalog` with integer-paise arithmetic (`money.ts`), double-entry `FinancialLedgerEntry`, `AccountingPeriod` locks, and GST Credit/Debit Notes (`GstCreditDebitNote`).
- **External Blockers**: Live Razorpay/Cashfree merchant secrets, webhook secrets, independent `PAYOUT_ENCRYPTION_KEY`, and Chartered Accountant verification of GSTR-8 TCS / TDS 194-O compliance remain external prerequisites.
