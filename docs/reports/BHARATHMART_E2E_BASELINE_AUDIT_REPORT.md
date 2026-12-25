# BharathMart — Phase 1 Baseline Codebase Audit Report

**Audit Date:** 25 December 2026  
**Branch:** `feat/e2e-audit-hardening` (branched from `v5-commercial-expansion` @ `73bba9a`)  
**Scope:** Full-stack inspection of `C:\samp\backend`, `C:\samp\frontend`, `C:\samp\crm`, Prisma schema, Nginx/Vite/Render configs, and existing Vitest suites.

---

## 1. Executive Summary

BharathMart has broad feature coverage across B2C retail, B2B RFQ/procurement, and Industrial Field Services (`242` Prisma models, `98` backend route modules, `48` frontend pages, `19` CRM role panels). Several strong foundational controls are already in place (boot-time `JWT_ACCESS_SECRET` / CORS checks, `HS256` pinning, ClamAV + magic-byte upload scanning, AES-256-GCM bank/PAN encryption, SQL `FOR UPDATE` escrow/refund guards).

However, a deep audit uncovered **18 actionable defects** spanning Critical payment verification bypasses, an unauthenticated webhook PII leak, GPS dispatch IDORs, broken Seller onboarding CTA routing, checkout inactive-product gaps, incomplete India B2B validations, modal/card accessibility defects, missing `robots.txt` `noindex` protections, canonical URL conflicts, and a `403 KB` chart bundle leaking onto initial page load.

---

## 2. Prioritized Genuine Defects Found

### A. Critical Security & Integrity Defects
1. **Unbound Razorpay `verify-payment` & Replay Risk (`backend/src/routes/commercialExpansion.routes.ts:789-838, 1214-1452`, `backend/src/routes/services.routes.ts:1528-1595`):**
   - Subscription verify, sponsored-service verify, unified-checkout verify, and service work-order pay do not bind `razorpayOrderId` strictly to the stored initiated intent or enforce single-use consumption against replay.
2. **Unauthenticated WhatsApp Webhook Data Leak & Cart Mutation (`backend/src/routes/competitiveEdge.routes.ts:928-956, 1046-1056`):**
   - `POST /api/edge/whatsapp/webhook` lacks signature authentication and runs `prisma.order.findFirst({ where: userId ? { buyerId: userId } : {} })` when `userId` is null, leaking any buyer's latest order platform-wide on `STATUS` and mutating victim carts on `REORDER`.

### B. High Severity Security, Persistence & UX Defects
3. **Live GPS Tracking IDOR (`backend/src/routes/competitiveEdge.routes.ts:1074-1139`, `backend/src/lib/chatSocket.ts:211-214`):** Any authenticated user can read driver phone/coordinates/tokens or post spoofed GPS pings for arbitrary `ORDER`/`WORK_ORDER` IDs.
4. **Hardcoded Maintenance Bypass Token Fallback (`backend/src/middleware/maintenance.ts:41-47`):** Falls back to `"technomart-maintenance-override"` even in production when `MAINTENANCE_BYPASS_TOKEN` is unset.
5. **Checkout Accepts Inactive Products (`backend/src/routes/order.routes.ts:436-465`):** `POST /orders/checkout` validates verified B2C seller status but omits `p.status === "ACTIVE"`.
6. **Unverified Sellers/Buyers Bypass Inquiry Gates (`backend/src/routes/inquiry.routes.ts:24, 83, 147, 415, 740`):** Suspended/rejected/unverified sellers can respond/quote RFQs (`requireVerifiedSeller` omitted).
7. **Order Cancellation Drops Credit Line, Loyalty & Coupon Restoration (`backend/src/routes/order.routes.ts:2299-2398, 2536-2585`):** Buyer/seller cancellation restores stock and card/UPI refunds, leaving B2B credit utilized, loyalty points, and `coupon.usedCount` unrestored.
8. **Broken Seller CTA Query Param & Team-Access Nav (`frontend/src/components/StartSellingBanner.tsx:46`, `Signup.tsx:125`, `Header.tsx:51-65`):** `/signup?role=SELLER` opens the Buyer signup tab because `Signup.tsx` only checks `?portal=`. `Header.tsx` does not route `user.sellerTeamAccess` to `/dashboard/seller`.
9. **Light-Mode Header Account Button Contrast Bug (`frontend/src/components/Header.tsx:438-445`):** Renders `bg-white/10 text-white` against the light-mode frosted white header bar.
10. **No 404 Not Found Route (`frontend/src/App.tsx:245`):** Wildcard `*` silently redirects invalid URLs to `/` instead of rendering a 404 page; duplicate unreachable `/dashboard/seller` route at `App.tsx:209`.

### C. Medium Severity Validation, Accessibility & SEO Defects
11. **Cart `PATCH /items/:productId` Reservation DoS (`backend/src/routes/cart.routes.ts:215-256`) & Missing Client MOQ (`ProductDetail.tsx`, `cartStore.ts`, `Cart.tsx`):** `PATCH` sets `reservedUntil` without stock checks; client UI lets users adjust qty below `product.moq`.
12. **Privilege & Ownership Edge Cases (`middleware/auth.ts:48-55`, `services.routes.ts:1623-1680`, `industrialPortals.routes.ts:397-576`, `admin.routes.ts:642-674`, `amazonIndiaMartPanels.routes.ts:1000-1037`):** `optionalAuth` trusts JWT `payload.role`; AMC accepts client-supplied `contractValue` into `SELLER_PAYABLE` without payment; `ADMIN` can ban `SUPER_ADMIN`; Portal tickets/FAT lack assignment checks; OAuth mints full-role user JWTs for `DRAFT` apps.
13. **India B2B Validations (`auth.routes.ts:306,1093`, `seller.routes.ts:213`, `inquiry.routes.ts:18`, `Signup.tsx`, `AddressBook.tsx`):** Missing `GSTIN_REGEX` on auth/seller profile registration, invalid mobile accepted in `inquirySchema`, `Signup.tsx` marks buyer `phone` HTML-required without running `phoneError()`, and `AddressBook.tsx` omits client 6-digit PIN / 10-digit phone feedback.
14. **Silent Failure Swallowing & Static Fallback Overreach (`FacilityAndCertifications.tsx`, `ProductsTab.tsx`, `ProductCard.tsx:225-269`):** Admin product moderation and seller certification uploads lack `catch`/error UI; `ProductCard` omits `"Store"` context on 0-review seller ratings and shows `"Free delivery"` unconditionally when `deliveryEstimateDays` is null.
15. **Accessibility Gaps:** Nested `<button>` inside `<Link>` in `ProductCard`/`DealCard`, missing `Escape` key & `role="dialog"` on modals (`LoginPromptModal`, `InquiryModal`, `VisualSearchModal`, `UpiPaymentModal`, `ProductDetail` modals), missing `aria-expanded` on Header dropdowns.
16. **Stale Brand Identity & Placeholder Testimonials (`About.tsx`, `Testimonials.tsx`, `Contact.tsx`, `technopacCompany.ts`):** Uses `"Technopac"` branding on marketplace About/Contact pages and Unsplash landscape photos as client avatars on `Testimonials.tsx`.
17. **SEO & Robots Coverage Gaps (`index.html`, `robots.txt`, `useSeo.ts`, `App.tsx:97-100`, `39` pages):** Canonical host mismatch (`onrender.com` vs `up.railway.app`); `App.tsx` overwrites per-page `useSeo` canonicals; zero `noindex` tags or `robots.txt` `Disallow:` rules on `/admin`, `/dashboard/*`, `/checkout`, `/cart`, `/login`, `/signup`; 39 pages omit `useSeo`.
18. **Performance & Dead Media (`vite.config.ts`, `BrandShowcase.tsx`, `TopCitiesGrid.tsx`, `public/videos/`):** `vendor-charts` (`403.4 KB`) is modulepreloaded on initial `/` entry due to `manualChunks` `react` substring order; `TopCitiesGrid` uses `loading="eager"` (`864 KB` image); `BrandShowcase` autoplays `2.42 MB` `<video>` below the fold; `10` unused MP4s (`23.02 MB`) remain in `public/videos/`.

---

## 3. Environment & Runtime Constraints Observed
- Local Docker daemon named pipe (`npipe:////./pipe/docker_engine`) and Playwright npm registry download returned access denied / `403` inside the constrained terminal sandbox.
- Local PostgreSQL (`localhost:15432`) is offline in the sandbox; pure-unit suites and isolated SQLite CRM tests run natively (`C:\samp\backend`, `frontend`, `crm`, `mobile`).
