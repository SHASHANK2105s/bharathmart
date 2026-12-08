# V9 Security Hardening Report

## 1. Verified Security Controls in Codebase
- **Authentication & Secret Hygiene (`backend/src/utils/jwt.ts`, `encryption.ts`):** `JWT_ACCESS_SECRET` requires `>= 32` high-entropy chars in production; `PAYOUT_ENCRYPTION_KEY` is mandatory in production (AES-256-GCM encryption at rest for payout/bank secrets and backups).
- **CORS (`backend/src/index.ts`):** Production fails closed at startup if `CORS_ORIGIN` is unset or wildcarded (`*`).
- **SSRF & URL Validation (`backend/src/utils/urlValidator.ts`):** Blocks loopback, private RFC1918 CIDRs, carrier-grade NAT, link-local cloud metadata (`169.254.0.0/16`), IPv6 local scopes, IPv4-mapped IPv6 bypasses, and internal Docker/K8s hostnames via both static validation and `dns.lookup` async resolution (`isSafeRemoteUrlAsync`).
- **Private Document RBAC (`backend/src/routes/upload.routes.ts`):** Implemented in V9 to stop anonymous enumeration of KYC documents, dispute evidence, and RFQ specs.
- **Webhook Integrity:** Raw-body HMAC verification enforced for Razorpay (`/api/orders/webhook/razorpay`) and Cashfree (`/api/payments/webhook`), plus secret header validation for Shiprocket.
- **Security Headers (`helmet` + `nginx.conf`):** HSTS (`max-age=31536000; includeSubDomains`), `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and strict CSP.
- **External Alert SSRF Gate (`backend/src/services/observability.service.ts`):** V9 webhook alert forwarding checks `ALERT_WEBHOOK_URL` via `isSafeRemoteUrlAsync` before dispatching outbound HTTP requests.

## 2. Pre-Launch Operational Checks Remaining (External)
- Ensure `NODE_ENV=production`, `AV_SCAN_MODE=enforce`, `DEMO_OTP` unset, `PAYMENT_PROVIDER != mock`, `SHIPPING_PROVIDER != mock`, and `CORS_ORIGIN` restricted strictly to `https://bharathmart.in,https://www.bharathmart.in`.
- Confirm Railway HTTPS edge TLS termination and HSTS header response after custom domain binding.
