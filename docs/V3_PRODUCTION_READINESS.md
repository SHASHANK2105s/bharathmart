# BharathMart V3 — Production Readiness & Operations Checklist

**Repository:** `C:\samp`  
**Date:** 2026-12-05  

---

## 1. Automated & Verified Readiness Status

- **Database Schema**: Forward-only additive migration `20261205120000_bharathmart_v3_ops_automation` verified cleanly against PostgreSQL (`56` migrations applied).
- **Backend API**: Compiled cleanly (`tsc`, 0 errors), `84/84` Vitest tests + `22/22` standalone tests + `38/38` live HTTP/RBAC probes passing.
- **Web Frontend**: Compiled cleanly (`tsc --noEmit` + Vite `npm run build` across `2,428` modules + PWA `sw.js`), `11/11` React Testing Library tests passing.
- **Mobile App**: `56/56` JS/JSX files syntax-checked cleanly (`0` diagnostics) + offline sync queue verified.
- **Backup & Restoration**: Live `pg_dump` + SHA-256 + scratch PostgreSQL restoration test (`123` tables) verified end-to-end.

## 2. Remaining External Environment Configurations (Production Cutover)

Before switching from local/sandbox mode to live production traffic, provision these environment variables in Railway / deployment secrets (never commit to source):

1. **PostgreSQL & Redis**:
   - `DATABASE_URL` (Railway PostgreSQL with `pgvector` & `pgcrypto` extensions enabled; run `npx prisma migrate deploy` on deploy).
   - `REDIS_URL` (Railway Redis plugin for distributed rate limits, caching, and multi-instance OTP sync).
2. **Security & Secrets**:
   - `JWT_ACCESS_SECRET` (strong random 32+ byte secret).
   - `PAYOUT_ENCRYPTION_KEY` (independent 32-byte hex key via `openssl rand -hex 32`).
   - `CORS_ORIGIN` (explicit HTTPS frontend origin(s); backend refuses production boot if unset).
   - `AV_SCAN_MODE="enforce"` with reachable `clamav` sidecar (`CLAMAV_HOST`, `CLAMAV_PORT`).
3. **Payments & Payouts**:
   - Razorpay: `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (webhook URL: `/api/orders/webhook/razorpay`).
   - Cashfree: `PAYMENT_PROVIDER=cashfree`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV=PRODUCTION` (webhook URL: `/api/payments/webhook`).
   - UPI Direct: `MERCHANT_UPI_ID`, `MERCHANT_UPI_NAME`.
4. **Logistics & Verification**:
   - `SHIPPING_PROVIDER=shiprocket`, `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_SECRET` (webhook URL: `/api/shipping/webhook/shiprocket`).
   - `GSTIN_VERIFICATION_PROVIDER=appyflow`, `GSTIN_API_KEY`.
5. **Communications & Mobile**:
   - Email: `EMAIL_PROVIDER=sendgrid|smtp|resend` + verified sender credentials.
   - SMS: `SMS_PROVIDER` + provider API credentials.
   - Push: `PUSH_PROVIDER=real`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and replace `REPLACE_WITH_EAS_PROJECT_ID` in `mobile/app.json`.
6. **AI Microservices & Storage**:
   - Deploy `ai-services/{ai-core,production,recommendation,search}` containers and configure `AI_CORE_URL`, `AI_SERVICE_URL`, `RECOMMENDATION_AI_URL`, `AI_SEARCH_URL`.
   - Mount a persistent volume at `/app/uploads` (and `/app/backups`) or enable external S3/Cloudinary storage before scaling horizontally.

## 3. Known Limitations
- **Docker / Host Network**: Live third-party provider sandboxes (Razorpay/Cashfree/Shiprocket/SMTP/Expo Push/Railway Billing API) and graphical Chromium browser debugging were not connected in this offline/sandboxed environment; all provider adapters and webhooks were verified with signed local payloads and sandbox test harnesses.
- **Railway Billing API**: Variable infrastructure/operation costs are tracked from observed database, storage, AI interaction, and job volumes; exact Railway invoice totals require provisioning a Railway API token if external billing sync is desired.
- **Native Mobile Build**: Mobile screens and offline queue were verified via static TypeScript/JSX compilation and Node unit tests; native Android/iOS builds require `eas build` / emulator execution.
