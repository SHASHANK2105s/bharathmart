# BHARATHMART — REMAINING EXTERNAL BLOCKERS & MANUAL ACTIONS

All code-level commercial, service-marketplace, catalogue, B2B/B2C, UI, and regression gaps within `C:\samp` have been implemented and verified against isolated PostgreSQL 18 (`127.0.0.1:15432`) and local mocks/adapters. The following **external / manual dependencies** remain outside local control:

1. **Live Cloud Deployment (`https://bharathmart.up.railway.app/`):** Currently returns HTTP `404 Application not found`. Must deploy updated backend (`dist/index.js`), frontend (`dist/`), apply Prisma migrations (`npx prisma migrate deploy`), and configure production Postgres (`pgvector` + `pgcrypto`), Redis, and ClamAV sidecars.
2. **External Production Credentials & Sandbox Webhook Verification:**
   - **Payments:** Configure live/sandbox Razorpay or Cashfree keys & webhook secrets (mock mode is automatically disabled in `NODE_ENV=production`).
   - **Logistics:** Configure `SHIPPING_PROVIDER=shiprocket` credentials (`SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, pickup location) & funding float.
   - **Messaging OTP:** Configure TRAI DLT `BHMART` SMS sender/template + verified SMTP / Resend / SendGrid API keys (`console` OTP/email fallback is refused in production).
   - **Persistent Storage & Malware Scan:** Configure AWS S3 / Cloudflare R2 / Cloudinary + `AV_SCAN_MODE=clamav` ClamAV daemon.
   - **Secrets:** Provision distinct high-entropy `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `PAYOUT_ENCRYPTION_KEY`.
3. **Physical Android Device / Play Console Release (`mobile/`):** Set a valid Expo `eas.projectId` in [app.json](file:///C:/samp/mobile/app.json), compile a signed `.apk`/`.aab` with EAS/Android SDK, and execute physical-device hardware back-button, push notification, and offline queue tests.
4. **Formal Indian Legal Counsel Review (Pre-Jan 1, 2027):** Have qualified Indian legal counsel review the Consumer Protection (E-Commerce) Rules & 2026 Amendment checklist in `AdminPanel -> Services & 2027 Compliance`, B2B payment terms, and GST SAC tax structure for commercial services before go-live.
