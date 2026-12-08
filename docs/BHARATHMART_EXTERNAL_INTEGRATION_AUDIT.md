# BharathMart External Integrations Audit

*Strict Distinction Applied: No uncredentialed or unprobed integration is reported as active in live production.*

## Integration Readiness & Mode Matrix
| Integration | Runtime Mode Observed | Production Code Status | Verified / Missing Credentials & Next Action |
| :--- | :--- | :--- | :--- |
| **Razorpay PG + Route** | Local Mock/Disabled | **Production-ready code** (`paymentAdapter.ts`, raw webhook HMAC verified; mock throws in prod) | Missing live `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` + Route KYC approval & 1 ₹1 live smoke check |
| **Cashfree PG** | Partial Wire / Standby | **Implemented only on `/api/payments/*`; P0 gap on `/api/orders/checkout`** | `/orders/checkout` falls through to mock check (`paymentAdapter.ts:92`). Wire Cashfree into `paymentAdapter.ts` OR keep Razorpay as primary launch PG |
| **Shiprocket Logistics** | Local Mock Fallback | **Production-ready code** (`shippingAdapter.ts` w/ new 10s–12s timeouts; mock blocked in prod) | Missing `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_SECRET` & wallet recharge |
| **Transactional Email** | Console Dev Fallback | **Production-ready code** (`emailAdapter.ts`: SMTP / Resend / SendGrid w/ timeouts) | Missing `SENDGRID_API_KEY` or `RESEND_API_KEY`, DNS SPF/DKIM/DMARC verification, and removal of `DEMO_OTP` |
| **Indian SMS OTP** | Console Fallback | **Production-ready code** (`smsAdapter.ts`: Fast2SMS, 2Factor, Twilio, MSG91; `integrationHealth` SMS check fixed) | Missing **TRAI DLT Entity ID / Sender Header / Approved Content Templates** + SMS API key |
| **Push (Expo + VAPID)** | Console Fallback | **Code present** (`pushAdapter.ts`) | Missing production `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` (`PUSH_PROVIDER=real`) & EAS APNs/FCM credentials |
| **Object Storage (S3/R2 & Cloudinary)** | Local Disk (`uploads/` + `uploads/private/`) | **Production-ready in V9** (`storageAdapter.ts`: zero-dep AWS SigV4 + presigned GET + Cloudinary SHA-1) | Missing production S3 (`ap-south-1`) or Cloudflare R2 private bucket & IAM keys (`STORAGE_PROVIDER=s3`) |
| **Malware Scan (ClamAV)** | `disabled` locally | **Production-ready** (`clamd` `zINSTREAM` fail-closed + prod KYC `503` guard) | Missing deployed Railway ClamAV sidecar (`AV_SCAN_MODE=enforce`) |
| **Redis** | Unconfigured (PG fallback) | **Graceful PG queue & CronLease active** | Missing Railway Redis plugin (`REDIS_URL`) for multi-replica rate-limit/OTP sync |
| **GSTIN Registry Lookup** | Mock Format Only | **Code present** (`gstinAdapter.ts` -> AppyFlow) | Missing `GSTIN_API_KEY` (`GSTIN_VERIFICATION_PROVIDER=appyflow`) |
| **Railway & Custom Domain** | **OFFLINE (`404` & Empty DNS)** | `Dockerfile`s & `nginx.conf` verified | Linked project `confident-caring` has `Service: None`; `bharathmart.up.railway.app` -> `404`; `bharathmart.in` has no DNS records |
