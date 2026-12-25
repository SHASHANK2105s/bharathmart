# BharathMart — Phase 18 Final E2E Audit, Hardening & Delivery Report

**Date:** 2026-12-25  
**Repository:** `C:\samp` (Branch: `feat/e2e-audit-hardening`, branched from `v5-commercial-expansion` @ `73bba9a`)  
**Mirror Workspace:** `C:\bharathmart` (Synchronized via `robocopy` and build-verified)  
**Production Target:** `https://bharathmart-frontend.onrender.com/`

---

## A. Executive Audit Summary

Following the Phase 1 full-codebase and SEO/performance baseline audit (`docs/reports/BHARATHMART_E2E_BASELINE_AUDIT_REPORT.md`), all critical and high-priority backend security vulnerabilities, frontend UX/routing/validation defects, accessibility gaps, canonical SEO mismatches, and homepage performance bottlenecks have been remediated and verified across Backend, Frontend, Mobile, and CRM packages without removing existing marketplace functionality.

---

## B. Implemented Changes & Architecture Hardening

### B.1 Backend Security & Commercial Integrity (`C:\samp\backend`)
- **Authorization & Session Trust (`src/middleware/auth.ts`):** Updated `optionalAuth` to query `{ id, role, isBanned, deletedAt }` from PostgreSQL instead of trusting the JWT `role` claim, preventing stale role elevation on optional-auth routes.
- **Maintenance Override Guard (`src/middleware/maintenance.ts`):** Removed the hardcoded `"technomart-maintenance-override"` fallback token; bypass now requires an explicit `MAINTENANCE_BYPASS_TOKEN` environment secret (`>= 16` chars) compared with `crypto.timingSafeEqual`.
- **Razorpay Order-Intent Binding & Replay Protection (`src/routes/commercialExpansion.routes.ts`, `src/routes/services.routes.ts`):**
  - Persisted unique `WebhookEventLog` intent records (`razorpay_intent:<orderId>`) on checkout, subscription, sponsored-service boost, and work-order payment initiation.
  - Updated all 4 verification endpoints (`POST /unified-checkout/:referenceCode/verify-payment`, `POST /monetisation/subscriptions/verify-payment`, `POST /monetisation/sponsored-services/verify-payment`, `POST /work-orders/:id/pay`) to enforce ownership matching against the stored intent, reject unowned/substituted `razorpayOrderId` values (`400`), and block payment replay via single-use consumption records (`409`).
- **AMC Ledger Integrity (`src/routes/services.routes.ts`):** Added ownership checks for `linkedOrderId`, `serviceListingId`, and `linkedProductId` on `POST /amc-contracts` and removed premature unverified `SELLER_PAYABLE` ledger posting prior to settlement.
- **WhatsApp Webhook Signature & Cross-User Isolation (`src/routes/competitiveEdge.routes.ts`):** Added HMAC-SHA256 `X-Hub-Signature-256` signature verification on `POST /whatsapp/webhook` and fixed `processWhatsappBotMessage` so unlinked phone numbers no longer query `order.findFirst({ where: {} })`.
- **GPS Dispatch Telemetry IDOR (`src/routes/competitiveEdge.routes.ts`, `src/lib/chatSocket.ts`):** Enforced buyer/seller/assigned courier/technician/logistics-admin authorization across `GET /tracking/:entityType/:entityId`, `POST /tracking/ping` (restricting telemetry publishing to assigned staff/sellers/couriers/technicians), and Socket.IO `tracking:join`.
- **Order Checkout & Cancellation Integrity (`src/routes/order.routes.ts`):**
  - Blocked checkout on non-`ACTIVE` products (`DRAFT`, `PENDING`, `REJECTED`).
  - Added strict 8–35 alphanumeric `upiUtr` validation on `/checkout`.
  - Extracted `restoreOrderCancellationBenefitsInTx` to atomically restore `Coupon.usedCount`, `LoyaltyAccount.balance`, and `B2bCreditLine.utilizedInr` on both buyer cancellation (`POST /:id/cancel`) and seller cancellation (`PATCH /:id/status`).
- **Seller, Cart, Portal & Admin Hardening:**
  - Enforced `requireVerifiedSeller` on inquiry status mutations and B2B/RFQ quotations, plus Indian 10-digit mobile regex on `POST /inquiries` (`src/routes/inquiry.routes.ts`).
  - Enforced live stock minus active third-party reservations on `PATCH /cart/items/:productId` (`src/routes/cart.routes.ts`).
  - Enforced `moq >= 1` and `priceMin >= 0` / `priceFixed > 0` (`src/routes/product.routes.ts`).
  - Aligned `GSTIN_REGEX` validation (`src/routes/auth.routes.ts`, `src/routes/seller.routes.ts`).
  - Restricted standard `ADMIN` from banning `SUPER_ADMIN` accounts (`src/routes/admin.routes.ts`).
  - Added ticket assignment & FAT lead-inspector scoping for agents (`src/routes/industrialPortals.routes.ts`).
  - Hardened SP-API OAuth token exchange (`src/routes/amazonIndiaMartPanels.routes.ts`) to reject `REJECTED`/`SUSPENDED` apps, require `APPROVED` status for `PRODUCTION` tokens while preserving `SANDBOX` testing flows, and reject banned/deleted owner accounts.

### B.2 Frontend UX, Routing, Accessibility & SEO (`C:\samp\frontend`)
- **Proper 404 Route & ErrorBoundaries (`src/pages/NotFound.tsx`, `src/App.tsx`, `src/components/RouteErrorBoundary.tsx`):** Added dedicated `<NotFound />` (`Error 404` with search and `noindex,nofollow`), removed silent `* -> /` redirect and duplicate `/dashboard/seller` route, wrapped Admin and Seller consoles in `<ErrorBoundary>`, and modernized `RouteErrorBoundary` to support light/dark themes with BharathMart branding.
- **Header Accessibility & Contrast (`src/components/Header.tsx`):** Routed `sellerTeamAccess` members to `/dashboard/seller`, fixed invisible light-mode Account button (`text-slate-800 dark:text-white`), and added `aria-haspopup` / `aria-expanded` on desktop dropdowns and mobile navigation toggle.
- **Signup Validation & Parameter Support (`src/pages/Signup.tsx`):** Wired `?role=` alongside `?portal=`, removed false HTML `required` on optional buyer mobile numbers, wired Indian 10-digit mobile + 15-character GSTIN checks, and rendered the live `passwordChecks` checklist.
- **Product Card & Detail Honesty / MOQ (`src/components/ProductCard.tsx`, `src/pages/ProductDetail.tsx`, `src/store/cartStore.ts`, `src/pages/Cart.tsx`):**
  - Eliminated invalid `<button>` nested inside `<Link>` on both `ProductCard` and `DealCard` by scoping `<Link>` to media and title elements alongside sibling action buttons.
  - Labelled zero-review listings with store rating transparently (`Store <rating> ★`), removed hardcoded `"Free delivery"` promises below threshold, enforced product/offer `moq` minimums in `ProductDetail`, `cartStore`, and `Cart` (surfacing server errors via `lastError`), added `TECHNOPAC_PRODUCTS` fallback lookup on API 404, and scoped Technopac factory copy strictly to Technopac sellers.
- **Forms, Admin & Modal Accessibility:** Added 6-digit Indian PIN and 10-digit mobile validation in `AddressBook.tsx`; added error handling/rejection confirmation in `FacilityAndCertifications.tsx` and `admin/ProductsTab.tsx`; added `Escape` dismissal and `role="dialog"`/`aria-modal="true"` across `LoginPromptModal.tsx`, `InquiryModal.tsx`, `VisualSearchModal.tsx`, `UpiPaymentModal.tsx`, and `ProductDetail.tsx` modals.
- **Canonical SEO, Dynamic Sitemap & Trust (`src/utils/useSeo.ts`, `backend/src/routes/seo.routes.ts`, `public/robots.txt`, `public/sitemap.xml`, `backend/src/utils/indexNow.ts`, `src/pages/*`):**
  - Standardized all canonical URLs, ONDC URIs, DevOps domain fallbacks, proposal letterheads, and sitemaps (`devopsV6.routes.ts`, `futureUpdates.routes.ts`, `proposalGenerator.ts`, `AppDownload.tsx`, `indexNow.ts`, `robots.txt`, `sitemap.xml`) to `bharathmart-frontend.onrender.com` (`0` remaining `railway.app` references across `backend/src` & `frontend/src`), prevented `App.tsx` from overwriting `useSeo` canonicals, wired `/services`, `/faq`, `/contact`, and active `ServiceListing` entries into dynamic `/sitemap.xml`, and achieved **100% `useSeo(...)` coverage across all `48` frontend pages** (`noindex,nofollow` on auth, cart/checkout/wishlist, shared quotation tokens, and all dashboards/portals; full metadata + `Organization`/`WebSite` JSON-LD on public pages).
  - Clarified BharathMart vs Technopac OEM partnership wording and replaced mismatched stock landscape photos on `Testimonials.tsx` with initials avatars.

---

## C. Bugs Identified & Resolved (Root Cause → Fix → Verification)

| # | Bug / Vulnerability | Root Cause | Resolution | Verification |
|---|---|---|---|---|
| 1 | `optionalAuth` trusted stale JWT role | Selected `{ isBanned, deletedAt }` only | Selected `{ id, role }` from DB and assigned `user.role` | `audit_security_hardening.test.ts` (Test 1 Pass) |
| 2 | Hardcoded maintenance bypass fallback | Fallback string `"technomart-maintenance-override"` in `maintenance.ts` | Require `process.env.MAINTENANCE_BYPASS_TOKEN` (>=16 chars) with `timingSafeEqual` | `audit_security_hardening.test.ts` (Test 2 Pass) |
| 3 | Razorpay order substitution & replay | `verify-payment` checked signature only without binding `razorpayOrderId` or replay state | `WebhookEventLog` intent binding + single-use consumption records across all 4 flows | `audit_security_hardening.test.ts` (Test 3 Pass) |
| 4 | Unauthenticated WhatsApp webhook & cross-user order leak | Missing signature verification and `userId ? { buyerId } : {}` fallback | HMAC `X-Hub-Signature-256` verification + guarded non-linked phone reply | `audit_security_hardening.test.ts` (Test 4 Pass) |
| 5 | Live GPS telemetry IDOR | Missing ownership check on `GET /tracking`, `POST /tracking/ping`, `tracking:join` | Role & participant authorization (`authorizeTrackingAccess`) on HTTP + Socket.IO | `audit_security_hardening.test.ts` (Test 5 Pass) |
| 6 | Inactive product checkout & unreturned cancellation benefits | Checkout omitted `status === "ACTIVE"` check; cancellations kept credit/coupons | Active product filter + `restoreOrderCancellationBenefitsInTx` helper | `audit_security_hardening.test.ts` (Test 6 Pass) |
| 7 | Standard `ADMIN` could ban `SUPER_ADMIN` | Missing target role guard in `PATCH /admin/users/:id/ban` | `403` guard unless actor is `SUPER_ADMIN` | `audit_security_hardening.test.ts` (Test 7 Pass) |
| 8 | Homepage preloaded `vendor-charts` (`413 KB`) | `vite.config.ts` manualChunks helper ordering & `vendor-libs` catch-all pulled CJS wrappers into `vendor-charts` | Removed `vendor-charts`/`vendor-libs` manual catch-alls so Rollup isolates charts to lazy routes | `npm run build` (`dist/index.html` zero chart preloads) |
| 9 | Dead `<Navigate to="/" />` wildcard & nested interactive buttons | `App.tsx` `*` route hid 404s; `ProductCard.tsx` placed `<button>` inside `<Link>` | Added `NotFound.tsx` (`noindex`), refactored `ProductCard.tsx` DOM structure | `audit_frontend_hardening.test.tsx` (5/5 Pass) |
| 10 | Light-mode Account button invisible & `?role=SELLER` ignored | `Header.tsx` used `text-white`; `Signup.tsx` ignored `?role=` & GSTIN errors | Fixed contrast classes, wired `sellerTeamAccess`, wired `?role=` + validation UI | `audit_frontend_hardening.test.tsx` (5/5 Pass) |

---

## D. Automated Verification Results

| Package / Target | Command | Observed Result | Scope & Notes |
|---|---|---|---|
| Backend TypeScript | `cd C:\samp\backend && npm run build` | PASS (0 errors) | Full `tsc` compile after final edit |
| Backend Security Suite | `cd C:\samp\backend && npx vitest run tests/audit_security_hardening.test.ts` | **PASS (8/8 tests)** | Verified after final edit (mocked Prisma; includes `/sitemap.xml` services route check) |
| Backend Full Suite | `cd C:\samp\backend && npx vitest run` | **21 files passed / 11 DB-dependent files failed** (`135` passed, `48` skipped) | Pre-restart run with Postgres up passed `32/32` (`182/182`); latest run after host restart could not reach `localhost:15432` |
| Frontend TypeScript | `cd C:\samp\frontend && npx tsc --noEmit` | PASS (0 errors) | Checked after final edit prior to Vite build |
| Frontend Vitest Suite | `cd C:\samp\frontend && npx tsc --noEmit && npx vitest run` | **16 passed (16 files) / 68 passed (68 tests)** | JSDOM/RTL including `audit_frontend_hardening.test.tsx` (7 tests) |
| Frontend Production Build | `cd C:\samp\frontend && npm run build` | PASS (PWA `176 entries`) | Verified `dist/index.html` has zero chart bundle preloads |
| Preview Static HTTP Check | Node HTTP static probe on `dist/` | **PASS (`HOME=200`, `ROBOTS=200`, `SITEMAP=200`, `SPA_FALLBACK=200`)** | Verified `Disallow: /admin`, `bharathmart-frontend.onrender.com`, no chart preload |
| Mobile Verification | `cd C:\samp\mobile && npm test` | **PASS (`MOBILE_EXIT=0`)** | AST parsed across 71 files, 56 screens, mobile i18n verified |
| CRM CI Suite | `cd C:\samp\crm && npm run test:ci` | **PASS (`CRM_EXIT=0`, 65/65 + webhook suites)** | Isolated temp SQLite verification scripts |

---

## E. Performance & Asset Optimization Comparison

| Metric | Before Hardening | After Hardening | Verification Evidence |
|---|---|---|---|
| Homepage `dist/index.html` Chart Preload | `vendor-charts` (`~403–413 kB`) preloaded on `/` | Removed (`0 kB` chart JS preloaded on `/`; `generateCategoricalChart` lazy-loaded at `367.97 kB` / `97.72 kB` gzip only on chart routes) | `Select-String "modulepreload" dist/index.html` |
| `vendor-react` Chunk Size | Mixed with icons/i18n (~`414 kB`) | Isolated cleanly (`174.53 kB` / `57.92 kB` gzip) | Vite build chunk table |
| Unused `.mp4` Videos in `public/videos/` | 10 unreferenced MP4 files (`~23 MB`) | Deleted (`auth-glass-bg.mp4`, `category-listing-bg.mp4`, `checkout-bg.mp4`, `industry-bg-dark.mp4`, `post-requirement-bg.mp4`, `recently-viewed-bg.mp4`, `section-bg-pastel.mp4`, `signup-network-bg.mp4`, `start-selling-bg.mp4`, `top-cities-bg.mp4`) and unused `useDocumentMeta.ts` removed | PowerShell delete + `robocopy` mirror |
| Below-the-fold Homepage Media | `TopCitiesGrid` (`864 KB` JPG) eager-loaded; `BrandShowcase` autoplayed `2.42 MB` video on load | `TopCitiesGrid` set to `loading="lazy"`; `BrandShowcase` defaults to facility photo (`showMotionClip=false`, plays video on demand) | Component source & `visual_design_system.test.tsx` (8/8 Pass) |

---

## F. Constraints & Unverified External Items

- **Live Browser E2E (Playwright / Render Production):** Playwright could not be installed in this sandbox (`403 Forbidden`), and Docker daemon access (`npipe:////./pipe/docker_engine`) is denied in this sandbox. Full browser layout/Lighthouse measurements against `https://bharathmart-frontend.onrender.com/` were therefore not re-run in this session after code edits.
- **Database Schema Note:** Zero destructive schema migrations were introduced so existing PostgreSQL deployments remain immediately compatible without `prisma migrate` downtime.

---

## G. Deployment & Next Steps

1. Review the diff on `feat/e2e-audit-hardening` in `C:\samp`.
2. When ready to deploy to Render, merge `feat/e2e-audit-hardening` into `v5-commercial-expansion` (or target deploy branch) and push to `origin`.
3. Configure `MAINTENANCE_BYPASS_TOKEN` (>=16 chars), `WHATSAPP_APP_SECRET` (if enabling live Cloud webhooks), and `VITE_SITE_URL=https://bharathmart-frontend.onrender.com` in Render environment variables.
