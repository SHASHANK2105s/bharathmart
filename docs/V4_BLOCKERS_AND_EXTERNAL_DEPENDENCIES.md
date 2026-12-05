# BharathMart V4 — Blockers & External Dependencies

**Date:** 2026-12-05  
**Environment:** Local development verification complete (`bharathmart_v2_dev`); production external services gated cleanly behind configuration flags.

---

## 1. Critical External Blockers Before Live Production Traffic

| # | Blocker / Dependency | Affected Panels | Required Action by Platform Owner |
|---|---|---|---|
| **BLK-01** | **Payment Gateway Credentials (`RAZORPAY_*` or `CASHFREE_*`)** | Buyer, Seller, Finance, Reconciliation | Provision live `PAYMENT_PROVIDER` keys & webhook secrets in Railway; verify webhook delivery (`/api/orders/webhook/razorpay` or `/api/payments/webhook`). *(If Cashfree is selected over Razorpay as primary UI checkout, wire Cashfree JS Drop-in/redirect SDK in `Checkout.tsx` & mobile).* |
| **BLK-02** | **Shiprocket Courier Credentials (`SHIPROCKET_*`)** | Seller, Buyer Tracking, Admin Orders | Set `SHIPPING_PROVIDER="shiprocket"`, `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_WEBHOOK_SECRET`. Until then, production blocks fake AWB generation and uses seller manual dispatch tracking. |
| **BLK-03** | **Production Email & SMS Providers (`EMAIL_PROVIDER`, `FAST2SMS_API_KEY` / etc.)** | Auth OTP, Order/Support Notifications | Configure real SMTP/Resend/SendGrid + SMS gateway keys in Railway; console transport rejects production silent delivery. |
| **BLK-04** | **Expo EAS `projectId`, Signing Keystore & VAPID Push Keys** | Mobile App, Web/Mobile Push | Replace `REPLACE_WITH_EAS_PROJECT_ID` in `mobile/app.json`, supply Android Play signing keystore + VAPID keys, set `PUSH_PROVIDER="real"`, and execute `eas build` + physical device test. |
| **BLK-05** | **ClamAV Sidecar & Redis Service (`REDIS_URL`, `CLAMAV_HOST`)** | Uploads Security, Multi-Replica Rate Limit & OTP | Deploy ClamAV sidecar with `AV_SCAN_MODE="enforce"` and Railway Redis plugin (`REDIS_URL`). |
| **BLK-06** | **Live Browser & Docker Compose Host Verification** | All Web Panels | Execute final Playwright/Chromium visual smoke check and Docker Compose / Railway deploy smoke check after provisioning secrets above. |
