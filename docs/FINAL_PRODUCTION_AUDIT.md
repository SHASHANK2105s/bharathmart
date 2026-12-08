# BharathMart — Final Production Readiness Audit

**Date:** 2026-12-08  
**Repository:** `C:\samp` (`https://github.com/SHASHANK2105s/bharathmart`)  
**Branch audited:** `v5-commercial-expansion`  
**Final Classification:** `BLOCKED BY EXTERNAL DEPENDENCIES`

---

## 1. Executive Summary
A comprehensive 20-phase end-to-end production readiness audit was performed across backend (`backend/`), frontend (`frontend/`), mobile (`mobile/`), Python AI microservices (`ai-services/`), PostgreSQL + Prisma schema/migrations, Docker/Nginx/Railway configurations, security controls, payment/logistics/notification adapters, CI/CD workflows, and test suites.

All genuine **code-level Critical and High defects** discovered during the audit were fixed in place without adding duplicate dashboards or rewriting V3–V7 modules, and verified via updated automated tests (`18/18` backend Vitest files / `114/114` tests passing, `4/4` frontend Vitest files / `16/16` tests passing, `5/5` BuyBox, `17/17` Media Filtration, and `57/57` mobile JS/JSX syntax checks). Commercial launch remains **`BLOCKED BY EXTERNAL DEPENDENCIES`** pending live provider secrets, managed Redis/ClamAV/object storage, DNS/SSL cutover for `bharathmart.in`, native mobile EAS builds, `npm audit` dependency upgrades, and Indian CA/Legal sign-offs.

---

## 2. Issue Classification & Remediation Log

| Severity | Finding | Location | Status |
| :--- | :--- | :--- | :--- |
| **CRITICAL** | Mock payment path had no `NODE_ENV === "production"` guard (`verifyPaymentSignature()` returned `true` unconditionally when `PAYMENT_PROVIDER !== "razorpay"`, and `createPaymentOrder`/`createRefund` ran mock flow in prod) | `backend/src/utils/paymentAdapter.ts` | **FIXED** — Refuses mock transactions & returns `false` in `production` unless `razorpay` is active |
| **CRITICAL** | `getPaymentProvider()` returned `MockPaymentProvider` (reporting fake `PAID`) when `PAYMENT_PROVIDER=razorpay` or in `production` | `backend/src/modules/payments/paymentProviderFactory.ts` | **FIXED** — Replaced with `UnsupportedGatewaySessionProvider` failing closed |
| **CRITICAL** | Dependency audit identified `proxy-addr < 2.0.8` IPv4-mapped IPv6 trust-subnet spoofing (backend) & `cross-spawn` (frontend dev tooling) | `backend/package-lock.json`, `frontend/package-lock.json` | **OPEN (Tracked)** — Documented in `FINAL_SECURITY_AUDIT.md`; schedule controlled dependency bumps prior to launch |
| **HIGH** | `POST /api/orders/:id/verify-upi` lacked atomic state lock & idempotency checks and skipped reservation commit + immutable capture ledger entry | `backend/src/routes/order.routes.ts` | **FIXED** — Added `ONLINE` + `upi_` guards, atomic claim, `payment.upsert`, `commitReservationsForOrder`, and `recordOrderCaptureLedger` |
| **HIGH** | `aiProduction.routes.ts` crashed with HTTP 500 when `ai-services/production` (port `8200`) was offline | `backend/src/routes/aiProduction.routes.ts` | **FIXED** — Added deterministic TS fallbacks matching all schemas |
| **HIGH** | `emailAdapter.ts` disabled TLS cert verification (`rejectUnauthorized: !isGmail`) for Gmail SMTP | `backend/src/utils/emailAdapter.ts` | **FIXED** — Enforced `rejectUnauthorized: true` |
| **HIGH** | Six catch blocks in `shipping.routes.ts` exposed `details: err.message` in HTTP 500 responses in production | `backend/src/routes/shipping.routes.ts` | **FIXED** — Suppressed internal `details` when `NODE_ENV === "production"` |
| **HIGH** | Forgot-password `FRONTEND_URL` did not split comma-separated `CORS_ORIGIN`, corrupting reset links when multiple origins were listed | `backend/src/routes/auth.routes.ts` | **FIXED** — Extracts primary trimmed origin cleanly |
| **HIGH** | Missing CI/CD automated verification workflows (`.github/` absent) | `.github/workflows/ci.yml` | **FIXED** — Added GitHub Actions CI pipeline for backend, Prisma, and frontend builds/tests |
| **HIGH** | Nginx hardcoded `listen 80`, lacked HSTS header & Cashfree CSP allowlist, and `frontend/Dockerfile` did not pass `VITE_*` `ARG`s | `frontend/nginx.conf`, `frontend/Dockerfile` | **FIXED** — Added `${PORT}` support + `ENV PORT=80`, HSTS, Cashfree CSP, and build-time `VITE_*` args |
| **MEDIUM** | Stale `technomart` / `technomart.up.railway.app` strings in Cashfree fallback URLs, IndexNow host, SEO canonical helper, PWA manifest, frontend API client, and `mobile/.env.example` | `CashfreePaymentProvider.ts`, `indexNow.ts`, `useSeo.ts`, `vite.config.ts`, `api/client.ts`, `mobile/.env.example` | **FIXED** — Aligned with `bharathmart.up.railway.app` and runtime `VITE_SITE_URL` / origin |
| **MEDIUM** | `mobile/app.json` contains placeholder `REPLACE_WITH_EAS_PROJECT_ID`; native Android APK/AAB and iOS IPA builds not executed on Windows host | `mobile/app.json`, `mobile/eas.json` | **BLOCKER (External)** — Requires Expo EAS account & Apple/Play signing |
| **LOW** | Pre-existing `vite` chunk size warning (>500 kB for vendor chart/main bundles), non-blocking Vitest ESM config loader warning | `frontend/vite.config.ts`, `backend/vitest.config.ts` | **INFORMATIONAL** — Route & tab splitting already trimmed `AdminPanel` to `19.28 kB` & `BuyerDashboard` to `29.06 kB` |
| **INFO** | Pre-existing V5/V6/V7 unit/integration coverage verified across 18 backend test suites & 4 frontend test suites | `backend/tests/*`, `frontend/tests/*` | **VERIFIED** |
