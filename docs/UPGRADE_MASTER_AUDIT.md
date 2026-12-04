# BHARATHMART — UPGRADE MASTER AUDIT

**Repository:** `C:\samp`  
**Audit Date:** 2026-12-03  
**Scope:** Complete read-only codebase inspection across Backend (`backend/`), Web/PWA Frontend (`frontend/`), Mobile App (`mobile/`), Python AI Microservices (`ai-services/`), Database Schema & Migrations (`backend/prisma/`), Docker/Deployment (`docker-compose*.yml`, `Dockerfile*`, `nginx.conf`), and Automated Tests.

---

## 1. Executive Architecture Summary

BharathMart (`C:\samp`) is a hybrid **B2B + B2C + Industrial Enterprise** marketplace monorepo structured into four primary workspaces:

| Subsystem | Tech Stack & Entrypoints | Scale & Observed Health |
|---|---|---|
| **Backend API** | Node 20, Express 4.19, TypeScript 5.5 (`strict: true`), Prisma 5.19.1 (PostgreSQL 16 + `pgvector`), Redis (`ioredis` optional fallback), Socket.IO 4.7, Zod 3.23 (`C:\samp\backend\src\index.ts`) | **77 Prisma models**, **57 mounted API route modules** (`48+` files under `src/routes/`), `2` `node-cron` jobs (`boostExpiry.ts`, `subscribeAndSaveBilling.ts`). `npx tsc --noEmit`, `npm run build`, and `9` offline Vitest suites (`61` tests) + `test:media` (`17` pass) + `test:buybox` (`5` pass) succeed cleanly. |
| **Web / PWA Frontend** | React 18, TypeScript, Vite (`vite-plugin-pwa` `injectManifest`), Tailwind CSS, Zustand, Recharts, `react-i18next` (`7` locales: `en, hi, bn, mr, te, ta, kn` with `160` keys each) (`C:\samp\frontend\src\App.tsx`) | **45 pages/panels** (`pages/*.tsx`), **100+ components** (`components/**/*.tsx`). `npx tsc --noEmit` & `vite build` pass (`index-*.js` is `1,321.35 kB > 800 kB`). `npm test` **FAILS** (missing `vitest` binary in `node_modules/.bin`). Over `21` implemented components are orphaned (`0` imports). |
| **Mobile App (Expo)** | Expo `~57.0.12`, React `19.2.3`, React Native `0.86.2`, React Navigation v7, `socket.io-client` (`C:\samp\mobile\App.js`) | **28 Stack screens + 5 bottom tabs** across `50` source files (`0` JS/JSX syntax errors). Hardcodes production URL `https://technomart.up.railway.app` instead of `EXPO_PUBLIC_API_URL`, has unreachable `LoginScreen`, mocked `PostRfqScreen` / `BookServiceScreen` / `CareersScreen`, missing Razorpay SDK/WebView flow, and inactive push `REPLACE_WITH_EAS_PROJECT_ID`. |
| **AI/ML Microservices** | `ai-recommendation` (`8001`), `ai-search` (`8100`), `ai-production` (`8200`), `ai-core` (`8300`) — FastAPI + `uvicorn` + `sentence-transformers` (`all-MiniLM-L6-v2`) / `scikit-learn` / `psycopg` + `pgvector` (`C:\samp\ai-services\`) | Internal-only Docker services (`expose:` in `docker-compose.yml`). In-process engines also exist in backend (`aiAutoFill`, `chatbot.routes.ts`, `priceRealismModel.ts`, `mediaFiltration.ts`, `aiVerificationModel.ts`, `aiAdminAutomationModel.ts`). `ai-production` `/voice/transcribe` (501), `/translate` (no-op), and `/image/search` (OCR-only) are incomplete stubs; `ai-core` embeddings are unused dead code; AI proxy endpoints lack fallbacks and Zod validation. |
| **Infrastructure & DevOps** | `docker-compose.yml` (9 services incl. `pgvector:pg16`, `redis:7-alpine`, `clamav:stable`), `docker-compose.override.yml`, `start.ps1`/`.sh`, `scripts/backup-db.*`, `nginx.conf` | Docker prod `frontend/nginx.conf` hardcodes Railway upstream (`https://technomart-api.up.railway.app`), `.railwayignore` does not exclude `.env*`, `backend/Dockerfile:34` masks failed migrations via `|| true` and wrong rollback folder name, and no CI/CD workflows exist. |

---

## 2. Classification Distribution & Highest-Impact Blockers

Features across all layers were classified without trusting UI presence alone, tracing **Frontend -> API -> Middleware/Validation -> Database -> Response**:

| Category | Meaning | Key Examples in `C:\samp` |
|---|---|---|
| **A. Fully implemented & verified** | End-to-end real DB + auth + UI | Rotating JWT/refresh tokens with reuse detection, ClamAV + magic-byte upload scanning, Product CRUD core fields, Buy Box scoring engine (`POST /products/:id/offers`), Admin Categories/Reviews/Reports/Coupons/PromoBanners/TrustBadges, Seller Boosts/API Keys/Reviews, AddressBook, SubscriptionsTab, AI Auto-Fill (`/ai-autofill/extract`), AISearchPanel fallback. |
| **B. Implemented needing improvement** | Works E2E with bugs, missing pagination, float math, or edge-case issues | `Float` money columns across `schema.prisma`, unpaginated lists across 15+ routers, N+1 scans (`GET /admin/stats`, `tradeAlerts`, `mediaFiltration` boot scan, `recommendation` 10k fetch), `AdminPanel` re-fetching `/admin/stats` on every tab switch, Seller GSTIN stale response, `DisputesTab` hiding evidence links, `ProductReviews`/`ProductQnA` light styling & silent catches. |
| **C. Partially implemented** | Incomplete lifecycle or major feature gaps | `BuyRequirement` leads (cannot receive quotations/counter-offers), B2B Quotation negotiation (stops dead at `ACCEPTED` with no Quote-to-Order or Escrow DB link), `Checkout` (drops `requestInstallation`/`installationDate` at backend, ignores Buy Box `offer.shippingFee`), `Orders` missing per-item shipping/invoice links, `Mobile CheckoutScreen` (`ONLINE` skips payment SDK), `ai-core` / `ai-production`. |
| **D. UI-only or mock functionality** | Local state fake success or hardcoded telemetry | `AIPersonalizationDashboard` (hardcoded USD/"Sarah Jenkins" inside `OverviewTab`), `/admin/gst-report` (hardcoded 42/28/18/12% HSN & Oct-Dec 2026 ledger), `/admin/payouts/:id/process` (synthetic `UTR-NEFT-...`), `Home.tsx` RFQ, `ProductDetail.tsx` Proposal/FAT modals, `TurnkeyLineEstimator`, `Compare.tsx` RFQ, `MembershipTab`/`SubscriptionTab` instant upgrades without payment, `Mobile` `PostRfqScreen` / `BookServiceScreen` / `CareersScreen`, `ServicePanel` calendar/IoT/spares, `Cart.tsx` coupon teaser. |
| **E. Missing** | Required contract, UI, or backend missing | Quote-to-Order B2B conversion, Admin UI for `/admin/audit-logs`, `/admin/system/maintenance`, `/admin/queue-metrics`, `/admin/orders/:id/reconcile-cod`; `Payment` table writes in Razorpay/COD/UPI flows; DB-backed `EscrowMilestone` model; Seller webhook test ping/logs; Zod schemas on `shipping`, `industrialPortals`, `aiProduction`, `aiMajor`. |
| **F. Broken or inaccessible** | Runtime 4xx/5xx, crash, or unreachable screen | `AIAutoPilotTab` (6 missing backend endpoints + `.events` crash), `FINANCE_ADMIN` on `ReturnsRefundsTab` (403 on every route), `POST /orders/:id/verify-upi` (`SellerProfile.id !== User.id` 403), `AnalyticsTab` (Admin) Hooks violation (`useMemo` after early return), `Signup.tsx` (omits `agreedToTerms: true` -> 400), `SupportPage.tsx` & orphaned `SupportTab.tsx` (400/404 mismatches), `cartStore.ts` dropping `offerId`, `order.routes.ts` checkout multi-variant `products.length !== items.length` check & cancel double-restock, `SellerDashboard` dropped `videoUrl`/dimensions & `Live Track`/`Print Label`/`Quick Contact`, `AgentDashboard.tsx` unmounted in `App.tsx`, `Mobile` `LoginScreen` unreachable + `SellerHubScreen` `'DISPATCHED'` 400 + `MobileBuyBox` passing `offerData` as `variantId`, `PrivacyScreen` password-delete on OTP users. |
| **G. Security or performance risk** | Auth bypass, IDOR, webhook forgery, XSS, SSRF, PII leak | `requireVerifiedSeller` mutates DB to auto-verify sellers; `POST /auth/switch-role` grants instant `APPROVED`+`VERIFIED` `SELLER`; `PUT /sellers/me/payout-account` auto-verifies bank details; unauthenticated `POST /shipping/webhook/shiprocket`; unauthenticated/forged `POST /payments/webhook` via `MockPaymentProvider` when `PAYMENT_PROVIDER=razorpay`; arbitrary `upiUtr` self-verification; `industrialPortals.routes.ts` zero role/tenant checks; `seo.routes.ts` JSON-LD stored XSS; `urlValidator.ts` DNS/IPv6/redirect SSRF; `/auth/identify` & `/auth/otp/request` PII leaks; `requireAuth` ignoring `isBanned`/`deletedAt`; `BuyerDashboard` leaking seller `ProductManager`; global dark-CSS lock breaking `ThemeToggle`; dead SEO/i18n coverage; `TechnoMart`/`Technopac`/`BharathMart` brand fragmentation. |

---

## 3. Systemic Cross-Cutting Issues Discovered

1. **Brand Fragmentation (`BharathMart` vs `TechnoMart` vs `Technopac`):**  
   UI shells (`AdminLayout`, `SellerLayout`), metadata (`useSeo.ts`, `seo.routes.ts`), email/UPI strings (`technomart@upi`, `support@TechnoMart.com`, `Technopac Engineering`), and bulk upload templates mix three brand names. All customer-facing UI, API branding, emails, invoices, manifests, and SEO metadata must be consistently unified as **BharathMart** (while preserving backward compatibility aliases for `technomart_*` localStorage keys and API identifiers where external integrations expect them).
2. **Dark/Light Theme Collisions (`frontend/src/index.css`):**  
   `ThemeContext.tsx` toggles `.dark` on `<html>`, but `index.css` hardcodes `background: #040812` on `body`, `text-white` on `h1..h4`, and `bg-slate-900/80` on `.card`, rendering light mode unreadable while components like `BuyBoxMultiSeller` and `PincodeEstimator` hardcode light `bg-white`.
3. **Ephemeral State vs Horizontal Scalability:**  
   OTP codes/lockouts (`otp.ts`), rate limits (`rateLimit.ts`), audit logs (`auditLogger.service.ts`), B2B escrow milestones (`escrowMilestoneEngine.ts` JSON file), media hash index (`mediaRegistry.json`), AutoPilot status (`aiAdminAutomationModel.ts`), and `taskQueue.ts` rely on process-local memory or local JSON files instead of PostgreSQL/Redis.
4. **Inconsistent Financial & State integrity:**  
   Monetary amounts are typed as IEEE-754 `Float` in Prisma, `Payment` rows are omitted outside Cashfree, Razorpay webhooks/verify endpoints lack atomic status-transition locks, and GST reports/payout processing in `finance.routes.ts` return fabricated static structures.

---

## 4. Reference Companion Documents (Phase 0 Suite)

- [`docs/PANEL_SCREEN_INVENTORY.md`](./PANEL_SCREEN_INVENTORY.md) — Every frontend route, individual screen/panel tab, mobile screen, API endpoint, Prisma model, background job, external adapter, and AI service with exact file paths and `[A..G]` status.
- [`docs/FEATURE_GAP_ANALYSIS.md`](./FEATURE_GAP_ANALYSIS.md) — End-to-end trace of broken contracts, UI-only stubs, missing enterprise capabilities, Buy Box / B2B RFQ-to-Order / Mobile parity gaps, and brand/i18n/SEO gaps.
- [`docs/SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) — Severity-rated inventory of all `[G]` authentication, RBAC, IDOR, webhook, SSRF, XSS, file-upload, PII, and infrastructure vulnerabilities with exact lines and remediations.
- [`docs/IMPLEMENTATION_ROADMAP.md`](./IMPLEMENTATION_ROADMAP.md) — Forward-only phased upgrade architecture (Stages B–M), DB indexing & money precision strategy, and verification gates.
- [`docs/TESTING_BASELINE.md`](./TESTING_BASELINE.md) — Exact pre-upgrade baseline tool/test execution results across Backend, Frontend, Mobile, and AI Services.
