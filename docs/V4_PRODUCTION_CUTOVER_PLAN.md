# BharathMart V4 — Production Cutover Plan & Railway Checklist

**Target Production Domain:** `https://bharathmart.up.railway.app/`  
**Repository & Branch:** `C:\samp` (`v4-production-readiness`, base `255b386`)  
**Policy:** *No production secrets, database migrations, or live Railway deploys are executed automatically without explicit operator approval.*

---

## 1. Code-Level Cutover Fixes Completed
- `backend/src/lib/prisma.ts`: Refuses dev `localhost:15432` fallback when `NODE_ENV=production` and `DATABASE_URL` is unset.
- `backend/src/utils/jwt.ts` & `encryption.ts`: Enforce strong `JWT_ACCESS_SECRET` (>=32 chars, no placeholders) and explicit `PAYOUT_ENCRYPTION_KEY` in production.
- `backend/src/index.ts`: Enforces explicit `CORS_ORIGIN` in production; fixes admin route mount order (`/api/admin/v2`, `/api/admin/v3/*` before catch-all `/api/admin`).
- `backend/src/routes/auth.routes.ts`, `utils/otp.ts`, `utils/emailAdapter.ts`: Suppresses raw OTP codes in HTTP responses and stdout logs in production; disables `/otp/latest` (`404`) and `ALLOW_DEMO_OTP`; fails explicitly if `EMAIL_PROVIDER=console` in production.
- `backend/src/utils/shippingAdapter.ts` & `routes/shipping.routes.ts`: Refuses fabricating fake `MOCK` AWBs or fake courier scan histories in production when `SHIPPING_PROVIDER!=shiprocket`.
- `backend/src/routes/order.routes.ts`: Disables `/confirm-upi-demo` in production (`403`); normalizes default merchant VPA branding to `bharathmart@upi`.
- `frontend/src/api/client.ts`: Uses `VITE_API_URL || "/api"` (via `nginx.conf` `${BACKEND_ORIGIN}` proxy) instead of forcing legacy `technomart-api.up.railway.app` when served on `bharathmart.up.railway.app`.
- `.railwayignore` & `backend/.railwayignore`: Excludes `.env`, `.env.*`, `node_modules`, `dist`, `pgdata`, `*.zip`.

---

## 2. Step-by-Step Production Cutover Sequence (Requires Operator Approval)

### Step 1: Provision Infrastructure & Required Secrets
Set these environment variables in Railway Backend Service:
1. **Database & Cache**:
   - `NODE_ENV="production"`
   - `DATABASE_URL` — Railway PostgreSQL 16+ (with `pgvector` and `pgcrypto` extensions enabled)
   - `REDIS_URL` — Railway Redis plugin URL (for distributed rate limiters and multi-instance OTPs)
2. **Core Security**:
   - `JWT_ACCESS_SECRET` — high-entropy random string (`openssl rand -hex 32`)
   - `PAYOUT_ENCRYPTION_KEY` — independent 32-byte key (`openssl rand -hex 32`)
   - `CORS_ORIGIN="https://bharathmart.up.railway.app"`
   - `FRONTEND_URL="https://bharathmart.up.railway.app"`
   - `AV_SCAN_MODE="enforce"` with reachable `CLAMAV_HOST` & `CLAMAV_PORT=3310`
3. **Payments & Logistics**:
   - Razorpay: `PAYMENT_PROVIDER="razorpay"`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
   - Or Cashfree: `PAYMENT_PROVIDER="cashfree"`, `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENVIRONMENT="production"`, `CASHFREE_RETURN_URL="https://bharathmart.up.railway.app/checkout?order_id={order_id}"`, `CASHFREE_NOTIFY_URL="https://bharathmart.up.railway.app/api/payments/webhook"`
   - Direct UPI: `MERCHANT_UPI_ID` & `MERCHANT_UPI_NAME`
   - Shiprocket: `SHIPPING_PROVIDER="shiprocket"`, `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_SECRET`
4. **Communications & Verification**:
   - Email: `EMAIL_PROVIDER="resend"` or `"sendgrid"` or `"smtp"` + credentials
   - SMS: `FAST2SMS_API_KEY` / `TWOFACTOR_API_KEY` / Twilio / MSG91
   - Push: `PUSH_PROVIDER="real"`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT="mailto:support@bharathmart.in"`
   - GSTIN: `GSTIN_VERIFICATION_PROVIDER="appyflow"`, `GSTIN_API_KEY`
5. **AI Microservices & Storage**:
   - Internal Railway URLs: `AI_CORE_URL`, `AI_SERVICE_URL`, `RECOMMENDATION_AI_URL`, `AI_SEARCH_URL`
   - Persistent volume mounted at `/app/uploads` & `/app/backups` (or `STORAGE_PROVIDER=s3|cloudinary`)

Set in Railway Frontend Service:
- `BACKEND_ORIGIN` pointing to internal/public backend URL (used by `frontend/nginx.conf`)
- Optional build-time `VITE_API_URL`, `VITE_RAZORPAY_KEY_ID`, `VITE_VAPID_PUBLIC_KEY`

Set in Mobile EAS Build (`mobile/app.json` & `mobile/eas.json`):
- Replace `REPLACE_WITH_EAS_PROJECT_ID` in `mobile/app.json` with real Expo EAS UUID
- Set `EXPO_PUBLIC_API_URL="https://bharathmart.up.railway.app"` & `EXPO_PUBLIC_WEB_URL="https://bharathmart.up.railway.app"`

### Step 2: Database Backup & Migration Deploy
1. Take a pre-cutover snapshot of the target production DB (`pg_dump` or Railway snapshot).
2. Run inside backend deployment: `npx prisma migrate deploy` (applies committed additive migrations, zero reset).
3. Verify schema integrity: `npx prisma migrate status`.

### Step 3: Post-Deploy Verification & Rollback Plan
1. Verify `GET https://bharathmart.up.railway.app/api/health/ready` returns `200` (`database: ok`, `storage: ok`).
2. Sign in as `SUPER_ADMIN` -> open Admin Panel -> `Jobs, Outbox & Health` -> click **Run Live Probes** (`/api/admin/v3/integrations/probe-all`) and confirm configured gateways/email/logistics return `HEALTHY` (not `UNCONFIGURED`).
3. Verify `GET /api/admin/v3/backups` can create a `CONFIG_SNAPSHOT` or `FULL_DB` backup cleanly.
4. **Rollback trigger**: If error rate >5% or DB migration fails, toggle Railway deployment back to previous image (`255b386` / prior release) and restore pre-cutover DB snapshot only if necessary.
