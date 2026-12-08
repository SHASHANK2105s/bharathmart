# PENDING 04 — Payment Provider Production Activation

**Inspected Modules:** `backend/src/utils/paymentAdapter.ts`, `backend/src/routes/order.routes.ts`, `backend/src/routes/payment.routes.ts`, `backend/src/utils/refundHelper.ts`

## 1. Selected Primary Launch Gateway
- **Primary Provider:** **Razorpay** (`PAYMENT_PROVIDER="razorpay"`), with Cashfree (`CASHFREE_*`) and Direct UPI (`MERCHANT_UPI_ID`) implemented as secondary/fallback paths.
- **Verified Production Controls:**
  - `assertMockAllowedInCurrentEnv()` in `paymentAdapter.ts` refuses `PAYMENT_PROVIDER=mock` whenever `NODE_ENV=production`.
  - Raw-body HMAC-SHA256 signature verification enforced on `/api/orders/webhook/razorpay` and `/api/payments/webhook`, with idempotent duplicate protection and atomic ledger entries verified in `final_production_audit.test.ts` and `v7_launch_assurance.test.ts`.
  - Refund double-lock + wallet/credit-note reconciliation tested in `v7_launch_assurance.test.ts` (`Module 3`).

## 2. External Access & Manual Activation Steps Required
1. Complete business KYC approval on **Razorpay Merchant Dashboard** and enable **Razorpay Route** (for automated seller linked-account split payouts).
2. Generate Live API keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) and pass `VITE_RAZORPAY_KEY_ID` to frontend build args.
3. Configure live Webhook `https://bharathmart.in/api/orders/webhook/razorpay` subscribing to `payment.captured`, `payment.failed`, `refund.processed`, and `transfer.processed`; save `RAZORPAY_WEBHOOK_SECRET`.
4. After Railway deployment, execute **one controlled ₹1 live order + refund verification** under owner approval and confirm ledger/webhook reconciliation before public opening.
