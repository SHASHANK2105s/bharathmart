# BharathMart — Final Railway & Production Infrastructure Report

**Audit Date:** 2026-12-08  
**Deployment Files Audited:** `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `.railwayignore`, `backend/.env.example`, `frontend/.env.example`, `ai-services/*/Dockerfile`

---

## 1. Architecture & Configuration Fixes Applied
- **`frontend/nginx.conf`**: Updated `listen 80;` -> `listen ${PORT};` paired with `ENV PORT=80` in `frontend/Dockerfile` so the Nginx container serves local Docker (`80`) and honors Railway's dynamic `$PORT` automatically. Added `Strict-Transport-Security` header and `https://sdk.cashfree.com` to CSP `script-src` & `frame-src`.
- **`frontend/Dockerfile`**: Added build-time `ARG` declarations (`VITE_API_URL`, `VITE_SITE_URL`, `VITE_GOOGLE_CLIENT_ID`, `VITE_FACEBOOK_APP_ID`, `VITE_VAPID_PUBLIC_KEY`, `VITE_SUPPORT_WHATSAPP_NUMBER`, `VITE_RAZORPAY_KEY_ID`, `VITE_FREE_SHIPPING_THRESHOLD`) so Vite builds receive production variables cleanly.
- **`backend/Dockerfile`**: Verified non-root `USER node`, local pinned `prisma` CLI copy avoiding startup registry fetches, and safe startup command `sh -c "npx prisma migrate deploy && node dist/index.js"`.
- **Persistent Upload Storage Warning**: Local `STORAGE_PROVIDER="local"` stores uploaded product/KYC files on container disk (`/app/uploads`), which is ephemeral on container redeploys unless a Railway persistent volume is mounted at `/app/uploads` OR `STORAGE_PROVIDER` is configured for S3/Cloudinary (`AWS_S3_BUCKET` / `CLOUDINARY_URL`).
- **Docker CLI Note**: `docker 29.6.2` and `railway 5.64.2` are present on host, though local Windows `.docker\config.json` returned permission warnings and live Railway deployment was intentionally NOT executed without explicit user authorization.

## 2. Production Environment Variable Checklist (Names & Validation Status Only)

| Variable Name | Service | Validation Status / Requirement |
| :--- | :--- | :--- |
| `NODE_ENV` | Backend | Set `"production"` — triggers strict boot checks |
| `PORT` | Backend / Frontend | Auto-injected by Railway (`80` default in Nginx) |
| `DATABASE_URL` | Backend / `ai-search` | **Required** (throws at boot if unset in prod; pgvector extension needed for `ai-search`) |
| `JWT_ACCESS_SECRET` | Backend | **Required** (>= 32 chars high-entropy secret; refuses weak/default values in prod) |
| `PAYOUT_ENCRYPTION_KEY` | Backend | **Required** (64-hex independent secret for seller bank details & encrypted backups) |
| `CORS_ORIGIN` | Backend | **Required** (comma-separated exact HTTPS origins e.g. `https://bharathmart.in,https://www.bharathmart.in`; fails closed if unset in prod) |
| `FRONTEND_URL` | Backend | **Required** (`https://bharathmart.in`; used for password reset & payment redirects) |
| `PRODUCTION_DOMAIN_URL` / `PRODUCTION_DOMAIN_HOST` | Backend | Set `https://bharathmart.in` & `bharathmart.in` for SSL checks & `sitemap.xml` |
| `PAYMENT_PROVIDER` | Backend | Must be `"razorpay"` or `"cashfree"` (mock refused in prod) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Backend | Required when `PAYMENT_PROVIDER=razorpay` |
| `CASHFREE_CLIENT_ID` / `CASHFREE_CLIENT_SECRET` / `CASHFREE_ENVIRONMENT` | Backend | Required when `PAYMENT_PROVIDER=cashfree` |
| `SHIPPING_PROVIDER` / `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` / `SHIPROCKET_PICKUP_LOCATION` / `SHIPROCKET_WEBHOOK_SECRET` | Backend | `shiprocket` required for live bookings & authenticated tracking webhooks |
| `EMAIL_PROVIDER` / `SENDGRID_API_KEY` or `RESEND_API_KEY` or `SMTP_*` | Backend | Required for OTP, registration, reset, and order emails (`console` fails in prod) |
| `FAST2SMS_API_KEY` / `TWOFACTOR_API_KEY` / `TWILIO_*` | Backend | Required for cellular SMS OTP |
| `PUSH_PROVIDER` / `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Backend | Required for Web/Mobile push |
| `REDIS_URL` | Backend | Strongly recommended (distributed OTP & rate-limit enforcement) |
| `AV_SCAN_MODE` / `CLAMAV_HOST` / `CLAMAV_PORT` | Backend | Set `AV_SCAN_MODE="enforce"` with reachable ClamAV sidecar |
| `STORAGE_PROVIDER` / S3 or Cloudinary vars or persistent volume | Backend | Required to avoid ephemeral upload loss across deploys |
| `BACKEND_ORIGIN` | Frontend (Nginx) | **Required** on separate Railway frontend service (e.g. `https://<backend-service>.up.railway.app`) |
| `VITE_SITE_URL` / `VITE_API_URL` / `VITE_VAPID_PUBLIC_KEY` | Frontend (Build) | Optional/Recommended (`VITE_SITE_URL=https://bharathmart.in` for canonicals) |
| `RECOMMENDATION_AI_URL` / `AI_SEARCH_URL` / `AI_SERVICE_URL` / `AI_CORE_URL` | Backend | Internal Railway private URLs if Python AI sidecars deployed (graceful TS fallback if offline) |
