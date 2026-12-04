# BHARATHMART — TESTING BASELINE

**Repository:** `C:\samp`  
**Execution Date:** 2026-12-03  
**Purpose:** Exact unmodified pre-upgrade build, static-analysis, and automated test baseline measured directly before any Stage B code changes.

---

## 1. Environment & Dependency Baseline

- **OS / Shell:** Windows PowerShell (Sandbox mode — PostgreSQL `localhost:15432` & Redis `localhost:16379` Docker containers not running during offline static baseline run).
- **Workspaces Present (`node_modules`):**
  - `C:\samp\backend\node_modules`: Installed.
  - `C:\samp\frontend\node_modules`: Installed, **except `vitest` binary (`node_modules\.bin\vitest.cmd`) is missing**.
  - `C:\samp\mobile\node_modules`: Installed (`expo ~57.0.12`, `react-native 0.86.2`).

---

## 2. Executed Commands & Verified Results

| Workspace | Command Executed | Exit Code | Exact Result | Notes & Gaps Observed |
|---|---|---|---|---|
| **Backend** (`C:\samp\backend`) | `npx tsc --noEmit` | `0` | **PASS** — 0 TypeScript errors | Strictly typed (`strict: true`) |
| **Backend** (`C:\samp\backend`) | `npm run build` (`tsc`) | `0` | **PASS** — compiled cleanly | Builds `dist/` cleanly |
| **Backend** (`C:\samp\backend`) | `npm test` (`vitest run`) | `0` | **PASS — 9 files, 61 tests passed** | Unit tests only (`authIdentifyAndOtp`, `boostPricing`, `checkoutSchema`, `encryption`, `otp`, `payment-provider`, `proposal`, `sellerVisibility`, `upi`). `authIdentifyAndOtp.test.ts` logs `Can't reach database server at localhost:15432` cleanly falling back to non-DB branch; **`tests/integration/**` is excluded in `vitest.config.ts` and no integration tests exist**. |
| **Backend** (`C:\samp\backend`) | `npm run test:media` (`ts-node src/tests/mediaFiltration.test.ts`) | `0` | **PASS — 17 Passed, 0 Failed** | `prisma.aiMarketplaceEvent.create` logs expected DB unavailable catch cleanly in offline mode. |
| **Backend** (`C:\samp\backend`) | `npm run test:buybox` (`ts-node src/tests/buyBox.test.ts`) | `0` | **PASS — 5 Passed, 0 Failed** | Pure Buy Box scoring unit assertions pass. |
| **Frontend** (`C:\samp\frontend`) | `npx tsc --noEmit` | `0` | **PASS** — 0 TypeScript errors | Typechecks cleanly |
| **Frontend** (`C:\samp\frontend`) | `npm run build` (`tsc --noEmit && vite build --configLoader runner`) | `0` | **PASS — built in `4.48s` (`127` PWA precache entries)** | Emits Vite chunk size warning: **`dist/assets/index-*.js` = `1,321.35 kB` (> 800 kB limit)**. |
| **Frontend** (`C:\samp\frontend`) | `npm test` (`vitest run`) | **`1` (FAIL)** | **FAIL** — `'vitest' is not recognized as an internal or external command` | Only `tests/ResponseRateBadge.test.tsx` exists (`vitest` missing from `node_modules/.bin`). |
| **Mobile** (`C:\samp\mobile`) | Node TypeScript JSX parser + relative/package import audit script across `App.js` + `src/**/*` | `0` | **PASS — 50 files checked, 0 syntax/import errors** | Static parse & import check only; runtime Expo / React Navigation / StyleSheet bugs (`TurnkeyLineScreen` `background:`, `MobileBuyBox` arg order, `SellerHubScreen` `'DISPATCHED'`) require runtime or behavioral tests. |

---

## 3. Existing Test Inventory & Coverage Gaps

### Present Automated Tests
1. `backend/tests/authIdentifyAndOtp.test.ts` (unit — uses mock/fallback paths when DB offline)
2. `backend/tests/boostPricing.test.ts`
3. `backend/tests/checkoutSchema.test.ts`
4. `backend/tests/encryption.test.ts`
5. `backend/tests/otp.test.ts`
6. `backend/tests/payment-provider.test.ts`
7. `backend/tests/proposal.test.ts`
8. `backend/tests/sellerVisibility.test.ts`
9. `backend/tests/upi.test.ts`
10. `backend/src/tests/buyBox.test.ts` (`npm run test:buybox`)
11. `backend/src/tests/mediaFiltration.test.ts` (`npm run test:media`)
12. Standalone ad-hoc scripts (`backend/test-*.ts`, `backend/src/test-*.ts`) — not integrated into CI/Vitest.
13. `frontend/tests/ResponseRateBadge.test.tsx` — currently unexecutable without `vitest` installed.

### Critical Missing Test Coverage (To Build During Upgrade)
- **Security & Auth/RBAC Regression Suite:** Verify `requireVerifiedSeller` returns 403 (never mutates DB), `switch-role` cannot self-grant `APPROVED`/`VERIFIED` Seller, `/auth/identify` never leaks PII, `industrialPortals` enforces tenant/role checks, `shipping/webhook/shiprocket` requires webhook secret, `payments/webhook` rejects forged signatures, `urlValidator` blocks SSRF DNS/IPv6/redirects, `seo.routes` escapes JSON-LD XSS.
- **Commerce, Money & Concurrency Suite:** Decimal/paise rounding precision, multi-variant same-product checkout, Buy Box `offerId` verification & cart round-trip, double-restock prevention on cancel, idempotent payment confirm/webhook & refund logic, B2B Quote-to-Order conversion, Finance GST computation without hardcoded mocks, Returns `FINANCE_ADMIN` access, Seller `verify-upi` ownership.
- **Frontend & Mobile Unit/Component Tests:** Restore working `vitest` execution on Frontend and add tests for Admin `AnalyticsTab` (hooks order), `AIAutoPilotTab`, `Signup` payload (`agreedToTerms`, `ref`), `SupportPage`, `Cart`/`cartStore` (`offerId`), Theme toggle CSS classes, and Mobile helpers (`MobileBuyBox`, `Orders`/`SellerHub` status maps, `PostRfq` payload).
- **AI & Python Health/Smoke Tests:** Syntax + FastAPI endpoint validation (`python -m py_compile` + endpoint unit checks) across all 4 `ai-services` (`recommendation`, `search`, `production`, `ai-core`).
