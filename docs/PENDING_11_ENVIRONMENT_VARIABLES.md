# PENDING 11 — Production Environment Variables Matrix

*(Names & Validation Status ONLY — zero secret values exposed; Staging vs Production kept strictly separated.)*

## 1. Backend Service Variables
| Variable Name | Staging Value / Policy | Production Requirement & Status |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` (recommended parity) | `production` (**Mandatory** — enables strict fail-closed boot assertions) |
| `PORT` | Managed by Railway | Managed by Railway |
| `DATABASE_URL` | Isolated Staging Postgres URL | Dedicated Production Postgres (`pgvector` + `pgcrypto`) (**Missing on Railway**) |
| `JWT_ACCESS_SECRET` | Dedicated Staging >=32 char random secret | Dedicated Production >=32 char random secret (**Missing on Railway**) |
| `PAYOUT_ENCRYPTION_KEY` | Dedicated Staging 64-hex AES key | Dedicated Production 64-hex AES key (**Missing on Railway**) |
| `CORS_ORIGIN` | Staging Railway Frontend URL | `https://bharathmart.in,https://www.bharathmart.in` (**Missing**) |
| `FRONTEND_URL` | Staging Railway Frontend URL | `https://bharathmart.in` |
| `PRODUCTION_DOMAIN_URL` / `PRODUCTION_DOMAIN_HOST` | Staging domain | `https://bharathmart.in` / `bharathmart.in` |
| `PAYMENT_PROVIDER` | `razorpay` (Test Keys) | `razorpay` (**Live KYC Keys Missing**) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Razorpay Test Mode | Razorpay Live Mode + Route (**Missing**) |
| `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY` / `CASHFREE_ENV` | `TEST` | `PRODUCTION` (optional backup PG) |
| `SHIPPING_PROVIDER` / `SHIPROCKET_*` | Shiprocket API Test Mode | `shiprocket` Live Creds + Webhook Secret (**Missing**) |
| `EMAIL_PROVIDER` / `SENDGRID_API_KEY` / `SENDGRID_FROM_EMAIL` | Sandbox / Staging domain | Verified `bharathmart.in` domain (**Missing**; ensure `DEMO_OTP` is UNSET in Prod) |
| `FAST2SMS_API_KEY` / `MSG91_*` | Test OTP | Approved DLT Entity + Header + Templates (**Missing**) |
| `PUSH_PROVIDER` / `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | `real` (staging VAPID) | `real` + prod VAPID keys + `mailto:support@bharathmart.in` |
| `REDIS_URL` | Staging Railway Redis | Production Railway Redis private URL (**Missing**) |
| `STORAGE_PROVIDER` / `AWS_S3_BUCKET` / `AWS_REGION` / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | Staging S3/R2 Bucket | Dedicated Production Private Bucket (`ap-south-1`) (**Missing**) |
| `AV_SCAN_MODE` / `CLAMAV_HOST` / `CLAMAV_PORT` | `enforce` | `enforce` + live `clamav:3310` (**Missing**) |
| `ALERT_WEBHOOK_URL` | Staging Slack test webhook | Dedicated Ops Paging Webhook (**Missing**) |
| `RECOMMENDATION_AI_URL` / `AI_SEARCH_URL` / `AI_SERVICE_URL` / `AI_CORE_URL` | Internal Railway URLs or unset | Internal Railway private URLs (`http://<svc>.railway.internal:<port>`) if deployed |

## 2. Frontend & Mobile Build Variables
| Variable Name | Service | Production Requirement |
| :--- | :--- | :--- |
| `BACKEND_ORIGIN` | Frontend Nginx Runtime | Internal/public URL of Production Backend service |
| `VITE_SITE_URL` | Frontend Build Arg | `https://bharathmart.in` |
| `VITE_API_URL` | Frontend Build Arg | Leave empty for same-origin Nginx `/api/` proxy, or `https://api.bharathmart.in/api` |
| `VITE_RAZORPAY_KEY_ID` / `VITE_VAPID_PUBLIC_KEY` | Frontend Build Arg | Live public Razorpay ID & matching VAPID public key |
| `VITE_GOOGLE_CLIENT_ID` / `VITE_FACEBOOK_APP_ID` | Frontend Build Arg | OAuth client IDs authorized for `https://bharathmart.in` |
| `EXPO_PUBLIC_API_URL` / `extra.eas.projectId` | Mobile (`eas.json` / `app.json`) | `https://bharathmart.in/api` + real EAS Project UUID |
