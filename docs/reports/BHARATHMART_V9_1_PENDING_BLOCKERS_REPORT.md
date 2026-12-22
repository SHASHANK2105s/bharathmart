# BHARATHMART V9.1 — PENDING BLOCKERS & LAUNCH READINESS REPORT

**Project:** BharathMart (Unified Amazon B2C + IndiaMART B2B Hybrid Marketplace)  
**Project Directory:** `C:\samp`  
**GitHub Repository:** `https://github.com/SHASHANK2105s/bharathmart`  
**Branch:** `v5-commercial-expansion`  
**Target Production Domain:** `https://bharathmart.in` & `https://www.bharathmart.in`  
**Legacy Reported Deployment URL:** `https://bharathmart.up.railway.app/` *(Verified HTTP 404 Application not found on 2026-12-08)*  
**Final Classification:** **BLOCKED BY EXTERNAL DEPENDENCIES**

---

## 1. Pending Items Matrix (Tasks 1–16)

| Pending Item | Implementation Status | External Access Needed | Test Evidence | Remaining Action |
| :--- | :--- | :--- | :--- | :--- |
| **1. Dependency Remediation** | **Completed** (`0` critical in backend, frontend, mobile) | None for completed non-breaking patches | `npm audit`: backend `53->15`, frontend `19->12`, mobile `21->12`; all builds/tests pass | Schedule future major bumps (`zod 4`, `nodemailer 10`, `exceljs` alt, Expo SDK upgrades) |
| **2. Railway Infrastructure** | **Docker/Nginx configs ready** | Owner Railway Project & billing access | `railway status` shows `Service: None` in linked `confident-caring`; live URL returned `404` | Create/link Backend, Frontend, Postgres (`pgvector`), Redis, ClamAV on Railway |
| **3. Redis Activation** | **Code ready** (PG queue + CronLease + Redis `quit()` shutdown) | Railway Redis plugin (`REDIS_URL`) | Graceful Postgres fallback & shutdown verified in code/tests | Provision Railway Redis 7 & set `REDIS_URL`; re-test live `PONG` |
| **4. Payment Gateway** | **Code ready** (Razorpay + Route + Cashfree + mock guard in prod) | Razorpay Live KYC & Route approval | Webhook HMAC, double-refund lock, UPI atomic ledger pass in Vitest | Provision live `RAZORPAY_*` keys + Route + execute 1 controlled ₹1 live order + refund |
| **5. Logistics / Shiprocket** | **Code ready** (`shippingAdapter.ts`, tracking webhook, mock blocked in prod) | Shiprocket API account & pickup warehouse | Adapter & returns/RMA flows pass local test suites | Provision `SHIPROCKET_*` creds + webhook secret; test 1 sandbox AWB pickup |
| **6. Email & SMS** | **Code ready** (`emailAdapter.ts`, `smsAdapter.ts`, `otp.ts`) | SendGrid/Resend domain auth + India **TRAI DLT** entity/templates | OTP flow passes `otp.test.ts` in local console mode | Publish SPF/DKIM/DMARC DNS records, register DLT templates, unset `DEMO_OTP` |
| **7. Object Storage** | **Implemented in V9** (S3/R2 SigV4 + Cloudinary + private bucket split) | AWS S3 (`ap-south-1`) or Cloudflare R2 bucket & IAM keys | `v9_production_activation.test.ts` verifies S3 SigV4 & private pathing | Provision S3/R2 bucket with `private/*` block-public ACL & wire `AWS_S3_*` env vars |
| **8. ClamAV / File Security** | **Hardened in V9** (private `/api/uploads/private/:filename`, RBAC, `403` static block, prod KYC scanner gate) | Live ClamAV sidecar container (`1.5–2 GB RAM`) | `v9_production_activation.test.ts` `5/5` passed (`403`/`401`/`503`/`200` RBAC/signed) | Deploy `clamav/clamav:stable` sidecar with `AV_SCAN_MODE=enforce` |
| **9. Domain & SSL (`bharathmart.in`)** | **Nginx/CORS/SEO code ready** | Registrar DNS access & Railway Custom Domain binding | `Resolve-DnsName bharathmart.in` returned no live records | Bind domain in Railway, configure registrar CNAME/ALIAS, verify SSL & OAuth URLs |
| **10. Mobile Native Builds** | **Syntax verified (`57/57`)**; `eas.json` present | Expo EAS account, Google Play & Apple Developer accounts | `check_mobile.js` parsed `57/57` JS/JSX cleanly; **no native build executed** | Replace `REPLACE_WITH_EAS_PROJECT_ID` via `eas init`, upload APNs/FCM, run `eas build` |
| **11. Production Env Matrix** | **Documented** in `PENDING_11_ENVIRONMENT_VARIABLES.md` | Railway Dashboard Service Variables | Boot-time checks reject missing `CORS_ORIGIN`/`PAYOUT_ENCRYPTION_KEY`/`JWT_ACCESS_SECRET` | Populate separated Staging & Production Railway variables (names only tracked in git) |
| **12. Database & Backup** | **60 migrations validated**; encrypted backup/restore passes locally | Railway Production PostgreSQL (`pgvector` + `pgcrypto`) | `prisma validate`, `migrate status` (`60` up to date), `v7_launch_assurance` backup drill pass | Provision managed Railway Postgres, enable scheduled backups, run isolated snapshot restore test |
| **13. India Legal / CA / DPDP** | **Compliance/privacy features built** | Qualified Indian CA, Advocate & DPO review | Privacy export/erasure/retention & compliance audit trails pass local tests | Complete GST/TCS (s.52)/TDS (194-O)/E-Invoice/DPDP/Grievance Officer sign-offs |
| **14. Monitoring & Alerting** | **Upgraded in V9** (`ALERT_WEBHOOK_URL` webhook dispatch + SSRF guard) | Slack/PagerDuty webhook + UptimeRobot/BetterStack account | `v9_production_activation.test.ts` verified SSRF guard & status | Set `ALERT_WEBHOOK_URL` & external `/api/health` 1-min uptime monitor |
| **15. Final Regression Tests** | **Executed & Passed** post-all edits | Native mobile build & live external smoke still pending | `19/19` backend (`120/120`), `5/5` BuyBox, `17/17` Media, `4/4` frontend (`16/16`), Vite (`2,442` modules), `57/57` mobile | Re-run live external smoke suite after Railway staging deploy |
| **16. Deployment Runbook** | **Ready** (`PENDING_16_DEPLOYMENT_RUNBOOK.md`) | Explicit owner launch approval & provisioned infra | CLI & runbook commands verified locally | Execute manual staged deploy -> smoke test -> production promotion upon approval |

---

## 2. Detailed Consolidation Summary

### Issues Identified & Fixed Across V9 / V9.1
1. Replaced S3/R2 & Cloudinary `"not implemented"` stubs in `backend/src/utils/storageAdapter.ts` with working AWS SigV4 + pre-signed GET URLs and signed Cloudinary uploads.
2. Closed private document leakage (`verificationDoc`, `disputeEvidence`, `requirementDoc`): moved sensitive uploads out of public `/uploads/` into isolated `/api/uploads/private/:filename` with strict RBAC + timing-safe HMAC signed tokens and `403` static blocks in Express & Nginx.
3. Enforced fail-closed `AV_SCAN_MODE` gate (`503`) on `/verification-doc` when `NODE_ENV=production` and scanning is disabled.
4. Fixed `fileValidation.ts` ESM dynamic-import interop fallback for Vitest VM runners.
5. Added SSRF-checked external webhook forwarding (`ALERT_WEBHOOK_URL`) in `observability.service.ts`.
6. Remediated all Critical npm advisories across `backend` (`53 -> 15`), `frontend` (`19 -> 12`), and `mobile` (`21 -> 12`) — **`0` critical advisories** across all three workspaces without `--force` breaking downgrades.
7. Audited real Railway CLI (`confident-caring` workspace has `Service: None`), live URL (`https://bharathmart.up.railway.app/` returns `404 Application not found`), and DNS (`bharathmart.in` has no live records) rather than assuming previously reported deployment claims.

### Security Vulnerabilities Remaining
- **0 Critical** across Backend, Frontend, and Mobile.
- **High/Moderate Deferred (Non-Breaking Policy):**
  - Backend (`5` High, `10` Moderate): `exceljs`/`unzipper` (upstream fix downgrades ExcelJS `4.4 -> 1.7`, breaking XLSX imports), `zod` (`3 -> 4`), `nodemailer` (`9 -> 10`), `brace-expansion`.
  - Frontend (`1` High, `10` Moderate, `1` Low): `brace-expansion` (`<=5.0.11` tooling chain).
  - Mobile (`7` High, `5` Moderate): Expo SDK ~57 & `socket.io-client` major-locked transitive packages (`@expo/cli`, `@react-navigation/core`, `decode-uri-component`, `image-size`, `node-forge`, `query-string`, `zod`).

### Required External Accounts & Infrastructure Status
- **Required Accounts:** Railway Production Project (Postgres + Redis + Backend + Frontend + ClamAV), Razorpay Live + Route (and/or Cashfree), Shiprocket Live, AWS S3 (`ap-south-1`) or Cloudflare R2, SendGrid/Resend, Fast2SMS/MSG91 + India TRAI DLT Portal, Domain Registrar (`bharathmart.in`), Expo EAS + Google Play Console + Apple Developer Account, Slack/PagerDuty + BetterStack/UptimeRobot.
- **Missing Production Env Vars (Tracked by Name Only):** `DATABASE_URL`, `JWT_ACCESS_SECRET`, `PAYOUT_ENCRYPTION_KEY`, `CORS_ORIGIN`, `FRONTEND_URL`, `RAZORPAY_*` (or `CASHFREE_*`), `SHIPROCKET_*`, `SENDGRID_*`/`RESEND_*`, `FAST2SMS_API_KEY`, `VAPID_*`, `REDIS_URL`, `STORAGE_PROVIDER`/`AWS_S3_*`, `AV_SCAN_MODE=enforce`, `CLAMAV_HOST`/`CLAMAV_PORT`, `ALERT_WEBHOOK_URL`, `BACKEND_ORIGIN`, `VITE_RAZORPAY_KEY_ID`, `VITE_VAPID_PUBLIC_KEY`.
- **Service Status Snapshot:**
  - Payment Activation: Code ready; blocked on live merchant KYC keys.
  - Logistics Activation: Code ready; blocked on Shiprocket account & warehouse pickup setup.
  - Email / SMS Status: Code ready; blocked on domain SPF/DKIM/DMARC & India TRAI DLT registration.
  - Storage Status: Code ready (`local` + `s3`/R2 + `cloudinary` + private isolation); blocked on live bucket/keys.
  - Redis Status: Graceful PostgreSQL fallback active locally; live Railway Redis missing.
  - ClamAV Status: Production guard active (`503` if disabled for KYC); live ClamAV container missing on Railway.
  - Domain & SSL Status: DNS unconfigured (`bharathmart.in` empty; Railway app returns `404`).
  - Mobile Native Build Status: `57/57` JSX AST OK; placeholder `REPLACE_WITH_EAS_PROJECT_ID` remains; **no `.aab`/`.apk`/`.ipa` built**.
  - Legal / CA Approval Status: Unapproved (requires formal GST/TCS/TDS/DPDP/Consumer Rules sign-off).
  - Database Backup Status: Local dev DB (`60` migrations) validated + encrypted backup/restore test passes; production DB not yet provisioned on Railway.

### Latest Regression Test Results (Observed)
- `npx prisma validate` & `npx prisma migrate status`: **Passed** (`60` migrations up to date)
- `npx prisma generate`: **Passed** (`v5.22.0`)
- Backend `npm run build` (`tsc`): **Passed** (0 errors)
- Backend `npx vitest run`: **19/19 suites, 120/120 tests passed**
- Backend `npm run test:buybox`: **5/5 passed**
- Backend `npm run test:media`: **17/17 passed**
- Frontend `npx tsc --noEmit`: **Passed** (0 errors)
- Frontend `npm test`: **4/4 suites, 16/16 tests passed**
- Frontend `npm run build`: **Passed** (`2,442` modules, PWA `179` precache entries)
- Mobile JSX AST check (`check_mobile.js`): **57/57 files passed**

### Exact Deployment & Rollback Commands
See [PENDING_16_DEPLOYMENT_RUNBOOK.md](file:///C:/samp/docs/PENDING_16_DEPLOYMENT_RUNBOOK.md) for the exact step-by-step Railway link, `railway up`, health checks, DNS binding, and `railway rollback` / snapshot restore procedure.

---

## 3. Final Classification
**`BLOCKED BY EXTERNAL DEPENDENCIES`**  
All application code, dependency security patches (criticals = 0), private upload access controls, and automated regression suites pass locally; live commercial launch cannot proceed until Railway services (`bharathmart` is currently absent from linked workspace and `bharathmart.up.railway.app` returns `404`), payment/logistics/SMS DLT/storage/ClamAV external accounts, DNS/SSL (`bharathmart.in`), EAS native builds, and Indian CA/Legal/DPDP sign-offs are completed.
