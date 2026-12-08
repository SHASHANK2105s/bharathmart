# V9 Payment Gateway Activation Report

**Code Modules Audited:** `backend/src/utils/paymentAdapter.ts`, `backend/src/routes/order.routes.ts`, `backend/src/routes/payment.routes.ts`, `backend/src/utils/refundHelper.ts`, `backend/src/utils/settlement.service.ts`

---

## 1. Verified Implementation State
- **Production Mock Guard:** `paymentAdapter.ts` (`assertMockAllowedInCurrentEnv`) explicitly throws if `NODE_ENV=production` attempts to run `PAYMENT_PROVIDER=mock`.
- **Supported Gateways:**
  - **Razorpay:** Orders API creation, HMAC-SHA256 payment signature verification, Razorpay Route split transfers for verified `SellerPayoutAccount` linked accounts, webhook verification (`/api/orders/webhook/razorpay`) with raw-body HMAC, and automated refund API integration.
  - **Cashfree:** Live & test environment switch (`CASHFREE_ENV=TEST | PRODUCTION`), webhook signature verification (`/api/payments/webhook`).
  - **Direct UPI:** Configurable via `MERCHANT_UPI_ID` and `MERCHANT_UPI_NAME`, with atomic ledger transaction protection tested in `final_production_audit.test.ts`.

## 2. External Blockers Preventing Live Transaction Activation
1. **Live Merchant KYC & Keys Missing:** Production `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (or live `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY`) are not yet provisioned from Razorpay/Cashfree merchant dashboards after business bank/GST KYC approval.
2. **Razorpay Route Marketplace Split Activation:** Live split payouts require Razorpay Dashboard -> **Route** enablement and webhook subscriptions for `payment.captured`, `payment.failed`, `refund.processed`, and `transfer.processed` pointing to `https://bharathmart.in/api/orders/webhook/razorpay`.
3. **Controlled ₹1 Live Verification Pending:** Must be executed post-deploy using authorized non-test live keys and reconciled against Finance ledger before opening public checkout.
