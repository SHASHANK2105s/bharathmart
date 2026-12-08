# BharathMart — Final Email, SMS & Notification Readiness Report

**Audit Date:** 2026-12-08

---

## 1. Notification Channels Audited
- **Transactional Email (`backend/src/utils/emailAdapter.ts`, `utils/otp.ts`)**:
  - Supports `smtp` (Nodemailer pooled transport), `resend`, `sendgrid`, and `console` (dev-only; `v4_rbac_and_readiness.test.ts` verified console fails closed in `NODE_ENV=production`).
  - **Hardened in this audit**: Removed `rejectUnauthorized: !isGmail` TLS bypass so certificate verification stays strictly enabled (`rejectUnauthorized: true`).
  - **Reset Link Safety (`auth.routes.ts`)**: Fixed `FRONTEND_URL` resolution to split comma-separated `CORS_ORIGIN` values so forgot-password reset links remain valid under multi-origin production configs.
- **Cellular SMS OTP (`backend/src/utils/smsAdapter.ts`)**:
  - Supports Fast2SMS, 2Factor.in, Twilio, and MSG91 with Indian 10-digit TRAI validation (`isValidIndianMobile`), 5-attempt brute-force lockout, and Redis-backed rate limits (`otpVerifyLimiter`).
  - `ALLOW_DEMO_OTP` override strictly blocked in `NODE_ENV === "production"`.
- **Push & In-App Notifications (`backend/src/utils/pushAdapter.ts`, `lib/notify.ts`, `services/outbox.service.ts`)**:
  - In-app `Notification` + Socket.IO push triggers across orders, quotes, returns, disputes, tickets, and boost expiry.
  - Web Push (`web-push` VAPID) and Mobile Expo Push (`expo-server-sdk`) degrade cleanly to console logging when `PUSH_PROVIDER=console`; dead Expo tokens auto-disable on `DeviceNotRegistered`.

## 2. External Requirements Remaining
- Production domain-authenticated email sender (`SENDGRID_API_KEY` + `SENDGRID_FROM_EMAIL` or `RESEND_API_KEY` + `RESEND_FROM_EMAIL` on `bharathmart.in`, with SPF/DKIM/DMARC DNS records configured).
- DLT-registered Indian SMS sender & template approvals (`FAST2SMS_API_KEY` / `MSG91_*` / `TWOFACTOR_API_KEY`).
- Generated Web Push VAPID key pair (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VITE_VAPID_PUBLIC_KEY`, `VAPID_SUBJECT="mailto:support@bharathmart.in"`) + `PUSH_PROVIDER="real"`.
- Minor branding polish noted: `smsAdapter.ts` Twilio message / `order.routes.ts` status email subjects reference legacy `"TechnoMart"`.
