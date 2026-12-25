# BHARATHMART — REMAINING EXTERNAL BLOCKERS & MANUAL ACTIONS

All code-level commercial, service-marketplace, catalogue, B2B/B2C, UI, mobile-wiring, CRM, and backend/frontend regression work verified inside `C:\samp` passes on local isolated databases (`bharathmart_qa` PostgreSQL + local test adapters). The following **external, infrastructure, and legal prerequisites** remain outside local control:

1. **Deployment & Environment Synchronization (Render / Staging / Production):**
   - **Live Render Inspection (`https://bharathmart-frontend.onrender.com/`):** Verified via Chrome DevTools (`2026-12-23`) that fresh isolated requests, direct URL routes (`/services`, `/suppliers`), uncached `/api/*`, and `/videos/*` currently return **HTTP 502 Bad Gateway (`x-render-routing: no-deploy`)**.
   - Current changes on local branch `v5-commercial-expansion` (`764fa65` + uncommitted parity, HTTPS catalog URLs, and QA updates) have **not** been pushed or deployed per explicit rule. Before cloud cutover, deploy updated `backend/dist`, `frontend/dist`, run `npx prisma migrate deploy` (including `20261223133000_master_commercial_parity_extensions`), and provision managed PostgreSQL (`pgvector` + `pgcrypto`), Redis, and ClamAV.
2. **External Production Credentials & Sandbox Webhook Verification:**
   - **Payments:** Configure live Razorpay or Cashfree merchant keys & webhook secrets (`PAYMENT_PROVIDER=mock` is active locally as surfaced by `npm run doctor`).
   - **Logistics:** Configure `SHIPPING_PROVIDER=shiprocket` credentials (`SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, pickup location) & funding float.
   - **Messaging OTP / Email:** Configure TRAI DLT `BHMART` SMS sender/template + verified SMTP / Resend / SendGrid API keys.
   - **Persistent Storage & Malware Scan:** Configure AWS S3 / Cloudflare R2 / Cloudinary + `AV_SCAN_MODE=enforce` with reachable ClamAV daemon (`AV_SCAN_MODE=disabled` warning in `npm run doctor`).
   - **Redis Cache:** Provision reachable `REDIS_URL` (`npm run doctor` notes local Redis connection unreachable -> in-memory fallback active).
   - **Secrets:** Provision distinct high-entropy `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `PAYOUT_ENCRYPTION_KEY`.
3. **Physical Android Device / Expo EAS Release (`mobile/`):**
   - Set a valid Expo `eas.projectId` in [app.json](file:///C:/samp/mobile/app.json), migrate auth token persistence from `AsyncStorage` to `expo-secure-store` for hardened mobile credential storage, compile a signed `.apk`/`.aab` with EAS/Android SDK, and run physical-device hardware/push/offline tests.
4. **Formal Indian Legal Counsel Review (Pre-Jan 1, 2027):**
   - Have qualified Indian legal counsel review the Consumer Protection (E-Commerce) Rules & 2026 Amendment checklist in `AdminPanel -> Service Ops & 2027 Compliance`, B2B credit/payment terms, and GST SAC tax structures for commercial services before production go-live.
