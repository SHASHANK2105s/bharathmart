# BharathMart — Final Payment & Financial Readiness Report

**Audit Date:** 2026-12-08  
**Supported Channels:** Razorpay (`paymentAdapter.ts`), Cashfree (`CashfreePaymentProvider.ts`), Direct UPI (`upi.ts` + UTR manual seller/admin verification), Cash on Delivery (`COD`).

---

## 1. Payment Lifecycle & Security Verification
- **Signature & Webhook Verification**:
  - Razorpay webhook (`POST /api/orders/webhook/razorpay`) receives raw bytes (`express.raw`) BEFORE `express.json()` and verifies `X-Razorpay-Signature` via `crypto.timingSafeEqual`.
  - Cashfree webhook (`POST /api/payments/webhook`) receives raw bytes, validates `x-webhook-signature` + `x-webhook-timestamp` replay window (5 min in prod) in `CashfreePaymentProvider.ts`, and rejects inactive providers in production (`403`).
  - Both webhooks call `recordWebhookEventLog()` (`WebhookEventLog` unique deduplication) so duplicate deliveries return `{ received: true, duplicate: true }` cleanly.
- **Atomic State Transitions & Idempotency**:
  - `confirmRazorpayPaymentForGroup` and `confirmCashfreePaymentForGroup` use conditional `updateMany` claims preventing duplicate notifications, duplicate stock commits, or duplicate transfers.
  - `POST /api/orders/checkout` supports `idempotencyKey` and atomic inventory decrement (`stock: { gte: quantity }`).
  - `POST /api/orders/:id/verify-upi` was hardened during this audit to require `ONLINE` + `upi_` state, reject `CANCELLED` orders, claim atomically (`notIn: ["upi_verified", "upi_rejected"]`), upsert `Payment`, commit reservations, and record `ORDER_CAPTURE` in the immutable ledger.
- **Refund & Settlement Ledger**:
  - `refundHelper.ts` routes refunds safely by original payment channel (`COD`, `upi_`, `CASHFREE`, `RAZORPAY`) without firing Razorpay refunds on COD/UPI/Cashfree orders.
  - `returns.routes.ts` & `dispute.routes.ts` guard against concurrent over-claims and double-refunds.
  - `ledger.service.ts` posts paise-exact double-entry entries (`ORDER_CAPTURE`, `COMMISSION`, `TCS_WITHHOLDING`, `SELLER_PAYABLE`, `REFUND`) guarded by `AccountingPeriod` (`LOCKED` periods reject new postings).
- **Production Fail-Closed Guarantee**:
  - Added explicit production guards in `paymentAdapter.ts` & `paymentProviderFactory.ts` preventing `"mock"` checkouts, `"mock"` refunds, or bypassed signature checks when `NODE_ENV=production`.

## 2. External Credentials & Approvals Still Required
1. Live Razorpay Account (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) + Razorpay Route marketplace split activation (optional) + test transactions against Razorpay Sandbox.
2. Or Live Cashfree Account (`CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENVIRONMENT="production"`, `CASHFREE_RETURN_URL`, `CASHFREE_NOTIFY_URL`) + Sandbox UAT verification.
3. Dedicated `PAYOUT_ENCRYPTION_KEY` (64-hex random key) configured independently from `JWT_ACCESS_SECRET`.
4. Production merchant VPA (`MERCHANT_UPI_ID`) & KYC verification for `bharathmart.in` PG onboarding.
