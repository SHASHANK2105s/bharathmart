# BHARATHMART — PAYMENT AND LOGISTICS TEST REPORT

Every gateway, courier, messaging, and storage adapter was audited against both unit tests and live server behavior. **Mock/sandbox results are explicitly labeled and never presented as production passes.**

---

## 1. Classification Matrix

| Integration | Runtime Mode Configured Locally | What Was Executed & Verified | Production Evidence Status | Classification |
|---|---|---|---|---|
| **Payment Gateway (`PAYMENT_PROVIDER`)** | `mock` (`backend/.env`) | Checkout capture, mock ONLINE order creation, pre-dispatch cancel refund (`mock_refunded`), Razorpay HMAC webhook signature check & Cashfree SigV4 build tests (`payment-provider.test.ts`) | Mock mode blocked in `NODE_ENV=production` (`paymentProviderFactory.ts`). Live Razorpay / Cashfree merchant keys absent in local `.env`. | **Passed with Mock / Unit Guards; Blocked for Live Gateway by Missing Credentials** |
| **Direct UPI (`UPI_DIRECT`)** | Active (`MERCHANT_UPI_ID=technomart@upi`) | UPI VPA validation & deep-link tests (`upi.test.ts` 6/6), duplicate UTR rejection `409` & atomic capture ledger (`final_production_audit.test.ts`, `v9_audit_hardening.test.ts`) | N/A — Direct P2B VPA flow uses manual UTR verification; automated bank webhook not present. | **Passed in Local DB Simulation** *(manual UTR reconciliation by Seller/Finance)* |
| **Courier & Shipping (`SHIPPING_PROVIDER`)** | `mock` (`MOCK*` tracking IDs) | Order confirm auto-shipment creation (`MOCK659Q5XU4Y4 (Blue Dart)`), tracking timeline retrieval, prod guard refusal of `mock` (`v4_rbac_and_readiness.test.ts`) | Live Shiprocket `SHIPROCKET_EMAIL`/`PASSWORD` unset in local `.env`. | **Passed with Mock; Blocked for Shiprocket Live/Sandbox by Missing Credentials** |
| **Email & OTP (`EMAIL_PROVIDER`)** | `smtp` configured without `SMTP_PASS` -> auto console dev fallback | Email dev console fallback, `otp.test.ts` + `authIdentifyAndOtp.test.ts`, prod refusal of console mode (`v4_rbac_and_readiness.test.ts`) | Live `SMTP_PASS` / SendGrid / Resend keys unset; zero real emails sent. | **Passed with Console Fallback; Blocked for Live Email by Missing Secrets** |
| **SMS & OTP (`SMS_PROVIDER`)** | Unconfigured -> console code | 10-digit Indian mobile OTP flow tested (`authIdentifyAndOtp.test.ts`); zero real SMS dispatched | Live Fast2SMS / Twilio / MSG91 DLT keys unset. | **Passed with Console Fallback; Blocked for Live SMS by Missing DLT Credentials** |
| **Push Notifications (`PUSH_PROVIDER`)** | `console` | Token registration routes & console dispatch logs verified on order lifecycle (`[push:console]`) | VAPID keys unset locally; device push not tested on physical phone. | **Passed with Console Fallback** |
| **Storage & Malware Scan (`STORAGE_PROVIDER`, `AV_SCAN_MODE`)** | `local`, `disabled` | Private KYC PNG upload & RBAC (`SEC-01`), S3 SigV4 presigned GET URL generation + ClamAV prod 503 block (`v9_production_activation.test.ts`) | Docker ClamAV sidecar & S3/R2 bucket / Cloudinary unset locally. | **Passed Local / SigV4 Unit; Blocked for Live S3 & ClamAV Daemon** |
| **PostgreSQL & Redis (`DATABASE_URL`, `REDIS_URL`)** | Isolated PG18 (`127.0.0.1:15432`) / Redis offline (PG & Map fallback) | Full `60`-migration PG18 cluster tested end-to-end (`130/130` Vitest + `40/40` live API/concurrency); durable job queue & DLQ (`v3_reliability_and_ops.test.ts`); PG fallback rate limiter worked cleanly offline | Managed prod PG & Redis unconfigured locally. | **PostgreSQL Passed in Isolated Local Cluster; Redis Fallback Verified** |
