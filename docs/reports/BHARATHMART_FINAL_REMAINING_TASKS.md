# BHARATHMART — FINAL REMAINING TASKS & DEPLOYMENT READINESS

**Audit Verdict:** **NO-GO for Immediate Production Cutover** until external infrastructure dependencies (live Railway hosting, Razorpay/Cashfree, Shiprocket, SMTP/DLT-SMS, S3/Cloudinary, ClamAV, Android device runtime) are configured and verified with live sandbox/production credentials (**CONDITIONAL GO for Staging** — 100% of local isolated PostgreSQL 18, backend, frontend, Chrome CDP browser, and Expo bundle suites PASS).

---

## 1. Panel Verification Summary (Post-Final-Edit + Isolated PG18 + Chrome CDP)

### 1.1 Panels Verified Locally (Backend DB E2E + Live Chromium CDP + RBAC/Unit Tests)
All **10 core panels + Mobile JS bundle** have been executed end-to-end against isolated PostgreSQL 18 (`127.0.0.1:15432`, 60 migrations applied & seeded) and live Vite/Express servers:
1. **Admin Panel** (`/admin`, `37 / 37` unique tabs verified live in Chrome CDP `task-869`, live Category create, RBAC parity across all specialized staff roles in `panel_rbac_parity.test.ts` + `ADM-01`/`ADM-02`).
2. **Seller Panel** (`/dashboard/seller`, `16 / 16` tabs verified live in Chrome CDP `task-869`, live `locationPrices` UI add, KYC upload, bank encryption `SEL-03`, cross-seller IDOR block `SEC-02`, bulk CSV validation `SEL-05`).
3. **Buyer Dashboard & B2C Storefront** (`/dashboard/buyer` `7 / 7` tabs, `/` -> `/search` -> `/products/:id` -> `/cart` -> `/checkout` verified live in Chrome CDP `task-869`, plus `B2C-01..B2C-08` live API/DB tests including pre-dispatch paid cancel refund + ledger, GST Credit Note, and `CONC-01` parallel checkout stock race).
4. **B2B Procurement Dashboard** (`B2B-01..B2B-04`: Contract > Offer > Variant > Location > Volume Slab > Catalog precedence, zero contract price leak, RFQ -> Quote -> Accept -> Order + Proforma PDF, plus live `UI-DISTRIBUTOR-FORM` & `UI-SUPPLIER-BID-FORM`).
5. **Agent & Field Service Dashboards** (`/dashboard/agent`, `/dashboard/service`, `/fat-portal` — routed cleanly, profile/ticket tests passing in `panel_completion_regression.test.tsx`, `AGT-01` pending/approved agent API enforcement, plus `UI-SERVICE-PM-CHECKLIST` & `UI-FAT-SIGNOFF` live Chrome CDP pass).
6. **Finance Panel** (`/admin?tab=financeSummary|reconciliation|payoutAccounts|returns|teamApprovals` — ledger balance, GST/TDS, refund reversal, `FINANCE_OFFICER` scoped access verified).
7. **Logistics Panel** (`/admin?tab=orders|returns|logisticsV6` — `LOGISTICS_MANAGER` scoped access, RMA pickup & stock restock verified with mock courier adapter; live Shiprocket pending credentials).
8. **Security & Compliance Panels** (`/admin?tab=securityRiskV6|complianceV6`, `/privacy` — AES-256-GCM encryption, HS256 JWT, DSR/breach/retention, OWASP top-10 checks in `v7_launch_assurance.test.ts`).
9. **Support Panel** (`/admin?tab=supportTickets|disputes|reports`, `/support` — triage RBAC parity & private evidence viewer `openProtectedFile` verified).
10. **DevOps & Integrations Panel** (`/admin?tab=devopsV6|integrationsV6|jobsIntegrations|commandCenter` — `DEVOPS_ENGINEER` / `INTEGRATION_MANAGER` RBAC parity + `DevOpsV6Panel` null-safety verified).
11. **Mobile App (`mobile/src`)** — `36 / 36` screens wired in `AppNavigator.js` (`MenuScreen` registered), `57 / 57` JS syntax valid, `offlineQueue` idempotency verified, and `1,003`-module Expo Android Hermes `.hbc` bundle built (`task-788`). Physical Android APK/emulator runtime blocked locally.

---

## 2. External Dependencies Required Before Production Cutover
(Consistent with `BHARATHMART_V9_1_PENDING_BLOCKERS_REPORT.md` and current runtime config audit):
1. **Managed PostgreSQL Database & Migrations (`DATABASE_URL`)** — Start Postgres (`localhost:15432` for local staging tests or provisioned cloud Postgres) and run `npx prisma migrate deploy`.
2. **ClamAV Antivirus Sidecar (`AV_SCAN_MODE=clamav`, `CLAMAV_HOST`, `CLAMAV_PORT`)** — Required in `NODE_ENV=production` so `/api/uploads/verification-doc` KYC uploads do not fail closed with HTTP `503`.
3. **Cloud Object Storage (`STORAGE_PROVIDER=s3` or `cloudinary`)** — Configure AWS S3 / Cloudflare R2 or Cloudinary credentials so uploaded product photos, catalogs, KYC docs, and dispute evidence survive container restarts cleanly.
4. **Live Payment Gateways (`PAYMENT_PROVIDER=razorpay` or `cashfree`)** — Supply live merchant API keys and webhook secrets (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, or `CASHFREE_*`), since `mock` provider is rejected in `NODE_ENV=production`.
5. **Live Courier Partner (`SHIPPING_PROVIDER=shiprocket`)** — Supply `SHIPROCKET_EMAIL` and `SHIPROCKET_PASSWORD` (mock courier is rejected in `NODE_ENV=production`).
6. **Transactional Email, DLT SMS OTP & VAPID Push (`EMAIL_PROVIDER`, `SMS_PROVIDER`, `VAPID_*`)** — Configure Resend/SMTP/SendGrid and Fast2SMS/Twilio/MSG91 DLT templates (console fallback is rejected in `NODE_ENV=production`).
7. **Managed Redis (`REDIS_URL`) & Secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PAYOUT_ENCRYPTION_KEY`)** — Set 32+ char high-entropy production secrets; configure Redis for shared distributed rate limits/cache (PG fallback works single-node).
8. **Optional AI Sidecar Services (`AI_SERVICE_URL`, `AI_CORE_URL`) & Hosting/DNS** — Configure active deployment domain + CORS `FRONTEND_URL` and mobile `app.json` EAS project ID.

---

## 3. Remaining Manual & Environment Work (External / Hardware Only)
1. **Deploy / Repair Live Railway Hosting:** `https://bharathmart.up.railway.app/` currently returns `404 Application not found`. Deploy backend + frontend + managed Postgres (`pgvector` + `pgcrypto`) + Redis + ClamAV, then run smoke checks against the deployed staging URL.
2. **Execute Live Sandbox Gateway & Courier Verification:** Run sandbox Razorpay/Cashfree webhook signature & refund checks, Shiprocket AWB label generation, transactional SMTP/Resend & DLT SMS OTP delivery, and S3/R2 upload persistence with real credentials.
3. **Android APK & Device Testing:** Set `eas.projectId` in `mobile/app.json`, build APK via `npx eas build`, and verify hardware back button, keyboard layout, OTP flow, push notifications, and offline queue sync on an Android device/emulator.
4. **Optional P2 Accessibility Cleanup:** Address remaining Chrome DOM `a11yChecks` icon button `aria-label`s (`/` `7`, `/search` `1`, `/login` `1`, `/checkout` `1`), unlabelled inputs (`/` `2`, `/search` `1`), and `<h1>` landmarks on `/login` & `/checkout`, plus full axe-core contrast sweep.

---

## 4. GO / NO-GO Decision
- **Decision:** **CONDITIONAL GO (Staging)** / **NO-GO (Immediate Production Cutover until external infrastructure, Railway hosting, live payment/courier/SMS/S3/ClamAV credentials, and Android device testing are completed).**
- **Evidence Basis:**
  - All **15 confirmed code bugs** across P0–P2 have been repaired and verified post-final-edit: backend `130 / 130` Vitest (`21/21` files), `22 / 22` BuyBox/Media checks, `40 / 40` live API/DB/concurrency assertions (`PG18`), frontend `24 / 24` Vitest (`6/6` files), Vite PWA build (`2,443` modules), Chrome CDP (`35/35` pages, `37/37` Admin tabs, `16/16` Seller tabs, `7/7` Buyer tabs, `12/12` interactive workflows, `0` overflows, `0` bugs), and mobile `36/36` screens wired + `1,003`-module Expo Android Hermes `.hbc` bundle.
  - Production cutover stays **NO-GO** strictly due to missing external credentials/infrastructure (`bharathmart.up.railway.app` 404, Razorpay/Cashfree, Shiprocket, SMTP/DLT-SMS, S3/Cloudinary, ClamAV, Android hardware runtime).
