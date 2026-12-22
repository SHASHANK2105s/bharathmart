# BHARATHMART — AUTOMATED REGRESSION TEST REPORT

All automated suites executed **after the final code edits** against our isolated PostgreSQL 18 test cluster (`127.0.0.1:15432`) and local live servers (`127.0.0.1:4000` / `127.0.0.1:5173`).

---

## 1. Test Execution Inventory & Results

| Layer | Command / Runner | Suites / Files | Passed | Failed | Skipped | Key Journeys Covered |
|---|---|---:|---:|---:|---:|---|
| **Backend Schema & Build** | `npx prisma validate` & `npm run build` (`task-881`) | 2 checks | 2 | 0 | 0 | All 60 migrations valid; clean TypeScript emit |
| **Backend Vitest Integration & Unit** | `npx vitest run` (`task-881`, PG18 live) | **21 / 21 files** | **130 / 130 tests** | **0** | **0** | Journeys A–E (`final_production_audit`), GST/IDOR/UTR (`v9_audit_hardening`), Private KYC/S3/SSRF/ClamAV (`v9_production_activation`), Reliability/DLQ (`v3_reliability_and_ops`), Enterprise V6 (`v6_enterprise_panels`, `v6_workflows_e2e`), BCDR/OWASP/RMA (`v7_launch_assurance`), Encryption/OTP/UPI/RBAC/Precedence (`panel_rbac_parity`) |
| **Backend BuyBox & Media Scripts** | `npm run test:buybox`, `npm run test:media` (`task-881`) | 2 scripts | **22 / 22 checks** | **0** | **0** | BuyBox ranking weights + SHA-256/perceptual hash anti-piracy filtration |
| **Live API + DB + Concurrency E2E** | `node qa_api_db_suite.mjs` | 1 E2E runner | **40 / 40 assertions** | **0** | **0** | Auth lifecycle, Ban/OTP/Refresh, KYC ACL, AES encryption, Product/Category CRUD, Pre-dispatch Paid Cancel Refund + Ledger, Return Credit Note, Contract > Location > Slab precedence, Pending/Approved Agent, 5x parallel stock concurrency race |
| **Frontend Typecheck & Vite PWA Build** | `npx tsc --noEmit && npm run build` (`task-880`) | 2 checks | 2 | 0 | 0 | `2,443` modules bundled + Workbox service worker (`180` precache entries) |
| **Frontend Vitest + RTL Suite** | `npm test` (`task-880`) | **6 / 6 files** | **24 / 24 tests** | **0** | **0** | `ResponseRateBadge`, `v3_ops_ui`, `v2_ui`, `routes_smoke`, `v6_panels_ui`, `panel_completion_regression` |
| **Live Headless Chromium CDP Sweep** | `node qa_browser_cdp_suite.mjs` (`task-869`) | 35 pages, 37 Admin tabs, 16 Seller tabs, 7 Buyer tabs, 4 viewports, 12 interactive UI flows, 5 DOM a11y checks | **35/35 pages, 37/37 Admin tabs, 16/16 Seller tabs, 7/7 Buyer tabs, 12/12 flows passed** | **0** | 0 | Zero page errors, zero console errors, zero HTTP 500s, zero responsive overflows (`1440`, `1280`, `768`, `390`), `imgsNoAlt: 0` across all 5 sampled routes |
| **Mobile Syntax, Nav & Expo Android Bundle** | TypeScript JSX parser + nav cross-check + `npx expo export --platform android` (`task-788`) | 57 JS files / 36 screens / 1,003 Metro modules | **57/57 files + 36/36 screens wired + 1,003-module `.hbc` bundle** | **0** | Live APK device install blocked (no `adb`/emulator) | Offline queue dedup tested in `v4_rbac_and_readiness.test.ts`; `MenuScreen` wired into `AppNavigator.js` |

**Regression Additions Created During This QA Cycle:**
- `backend/tests/panel_rbac_parity.test.ts` (`5` tests: `requireVerifiedAgent`, 7 specialized Admin staff roles RBAC + isolation, `SUPER_ADMIN` inheritance, paid cancel order refund + ledger reversal, `resolveEffectiveUnitPrice` Location > Slab precedence).
- `frontend/tests/panel_completion_regression.test.tsx` (`5` tests: `openProtectedFile`, `AgentDashboard` live load/save/ticket queue, `DistributorPortal` live consignment POST, `ResponseRateBadge` undefined guard, `ProductCard` `onError` image fallback).
