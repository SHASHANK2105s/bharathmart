# V9 Production Environment Variables Checklist

All secret values below MUST be injected solely in Railway Service Variables (never committed to git).

## 1. Backend Required Core & Security
| Variable | Requirement | Production Target Example / Rule |
| :--- | :--- | :--- |
| `NODE_ENV` | Mandatory | `production` (activates strict boot assertions) |
| `PORT` | Managed by Railway | Injected automatically (`4000` local fallback) |
| `DATABASE_URL` | Mandatory | Managed Railway PostgreSQL connection string (`pgvector` required for `ai-search`) |
| `JWT_ACCESS_SECRET` | Mandatory | High-entropy random secret (`>= 32` chars; server refuses weak defaults) |
| `PAYOUT_ENCRYPTION_KEY` | Mandatory | Independent 64-hex AES-256-GCM key (`openssl rand -hex 32`; mandatory in prod) |
| `CORS_ORIGIN` | Mandatory | Exact origin list: `https://bharathmart.in,https://www.bharathmart.in` |
| `FRONTEND_URL` | Mandatory | `https://bharathmart.in` |
| `PRODUCTION_DOMAIN_URL` | Recommended | `https://bharathmart.in` |
| `PRODUCTION_DOMAIN_HOST` | Recommended | `bharathmart.in` |

## 2. Payments, Logistics & Communications
| Variable | Requirement | Purpose |
| :--- | :--- | :--- |
| `PAYMENT_PROVIDER` | Mandatory | `razorpay` or `cashfree` (`mock` throws in prod) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Required if Razorpay | Live checkout, Route splits, webhook verification |
| `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY` / `CASHFREE_ENV` | Required if Cashfree | `CASHFREE_ENV=PRODUCTION`, live PG & webhook HMAC |
| `SHIPPING_PROVIDER` | Mandatory for real couriers | `shiprocket` |
| `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` / `SHIPROCKET_PICKUP_LOCATION` / `SHIPROCKET_WEBHOOK_SECRET` | Required if Shiprocket | Live AWB creation & signed tracking webhooks |
| `EMAIL_PROVIDER` | Mandatory | `sendgrid` / `resend` / `smtp` (`console` fails in prod) |
| `SENDGRID_API_KEY` + `SENDGRID_FROM_EMAIL` (or `RESEND_API_KEY` / `SMTP_*`) | Conditional | Verified `bharathmart.in` sender domain |
| `FAST2SMS_API_KEY` / `TWOFACTOR_API_KEY` / `MSG91_*` / `TWILIO_*` | Mandatory for SMS OTP | Indian DLT-registered OTP & order alerts |
| `PUSH_PROVIDER` + `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` + `VAPID_SUBJECT` | Required for Web Push | `PUSH_PROVIDER=real`, valid `mailto:` contact |
| `GSTIN_VERIFICATION_PROVIDER` + `GSTIN_API_KEY` | Recommended | `appyflow` for live GST registry checks |

## 3. Storage, Caching, Malware Scan & Monitoring
| Variable | Requirement | Purpose |
| :--- | :--- | :--- |
| `STORAGE_PROVIDER` | Mandatory on stateless containers | `s3` (with `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, optional `AWS_S3_ENDPOINT`) or `cloudinary` |
| `REDIS_URL` | Strongly recommended | Multi-replica OTP & rate-limit synchronization |
| `AV_SCAN_MODE` / `CLAMAV_HOST` / `CLAMAV_PORT` | Mandatory for prod KYC | `AV_SCAN_MODE=enforce` with live ClamAV sidecar |
| `ALERT_WEBHOOK_URL` | Recommended | Slack/PagerDuty HTTPS webhook for `OpsAlert` forwarding |

## 4. Frontend Service Build/Runtime Variables
| Variable | Purpose |
| :--- | :--- |
| `BACKEND_ORIGIN` | Internal/public Railway URL of backend service for `nginx.conf` `/api/` proxy |
| `VITE_SITE_URL` | `https://bharathmart.in` |
| `VITE_API_URL` | Leave empty if same-domain Nginx `/api/` proxy is used, or `https://api.bharathmart.in/api` |
| `VITE_RAZORPAY_KEY_ID` | Live public Razorpay key ID for checkout widget |
| `VITE_VAPID_PUBLIC_KEY` | Matching Web Push public VAPID key |
| `VITE_GOOGLE_CLIENT_ID` / `VITE_FACEBOOK_APP_ID` / `VITE_SUPPORT_WHATSAPP_NUMBER` | OAuth & support widget |
