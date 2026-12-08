# BharathMart Fix Implementation Report

All code fixes below were implemented cleanly without duplicating modules, resetting DBs, or altering Prisma migrations:

## 1. Backend Fixes Implemented
| ID | File | Fix Summary | Verified By |
| :--- | :--- | :--- | :--- |
| **AUD-P0-01** | `backend/src/routes/product.routes.ts` | Closed cross-product variant IDOR (`syncVariants` rejects foreign `variant.id` with `403`, uses `updateMany` scoped to `productId`) | `v9_audit_hardening.test.ts` |
| **AUD-P0-02** | `backend/src/routes/warehouseExpansion.routes.ts` | Enforced `prod.sellerId === seller.id` on GRN lines and `variant.productId === prod.id` on adjustments/transfers/batches | `tsc` + backend build |
| **AUD-P0-03** | `backend/src/utils/invoice.ts` | Eliminated GST double-counting (`splitGstInclusivePaise` via `money.ts`), normalized `.trim().toLowerCase()` state check | `v9_audit_hardening.test.ts` |
| **AUD-P0-04** | `backend/src/routes/quotation.routes.ts` | Unified single-item & multi-item quote order totals through `computeQuotationSummary()` (fixed missing GST & discount on single-item B2B orders) | `final_production_audit.test.ts` (`₹3,186`) |
| **AUD-P0-05** | `backend/src/routes/payment.routes.ts` | Fixed `Number(order.totalAmount \|\| amount)` client amount fallback, rejected cancelled/paid/zero orders, enforced ownership on `/upi/session` | `tsc` + backend suite |
| **AUD-P0-06** | `backend/src/routes/order.routes.ts` | Blocked duplicate `upiUtr` submission (`409 Conflict`), validated UTR regex, safely handled non-Buffer bodies in `razorpayWebhookHandler` | `v9_audit_hardening.test.ts` |
| **AUD-P1-01** | `backend/src/routes/product.routes.ts` | Protected non-`ACTIVE` (`DRAFT`/`PENDING`/`REJECTED`) products behind `optionalAuth` on `GET /api/products/:id` (`404` for guests) | `v9_audit_hardening.test.ts` |
| **AUD-P1-02** | `backend/src/utils/aiVerificationModel.ts` | Stopped false auto-bans on generic KYC filenames (`gst.pdf`) via SHA-256 hash comparison; fixed `/uploads/` path traversal | `v9_audit_hardening.test.ts` |
| **AUD-P1-03** | `backend/src/routes/aiMajor.routes.ts`, `aiSearch.routes.ts` | Added graceful offline fallbacks (`200` / `503`) preventing HTTP 500 crashes when Python AI services (`8100`/`8300`) are down | `tsc` + backend suite |
| **AUD-P1-04** | `backend/src/routes/auth.routes.ts`, `offer.routes.ts`, `shipping.routes.ts`, `inventoryOps.routes.ts` | Rejected `deletedAt` users on `/login` & `/refresh`; added `requireVerifiedSeller` + `ACTIVE` check on `/offers`; added role guards on `/pickup-locations` and `/expire-reservations` | `tsc` + backend suite |
| **AUD-P1-05** | `backend/src/routes/returns.routes.ts`, `services/integrationHealth.service.ts`, `utils/shippingAdapter.ts`, `middleware/errorHandler.ts` | Fixed `returnShippingPayer` & `offerId` restock; aligned SMS env detection in health checks; added 10–12s timeouts to Shiprocket axios calls; passed through explicit 4xx errors in `errorHandler.ts` | Full backend Vitest (`20/20`) |
| **AUD-P2-01** | `backend/src/routes/complianceV6.routes.ts` | Removed 3 exact duplicate handler blocks (`1,232 -> 662` lines) | Full backend Vitest (`20/20`) |
| **V9-CORE** | `storageAdapter.ts`, `upload.routes.ts`, `observability.service.ts`, `fileValidation.ts` | Real S3/R2 SigV4 & Cloudinary uploads, private `/api/uploads/private/:filename` RBAC + HMAC isolation (`403` static block), prod KYC scan gate (`503`), Vitest `file-type` fallback, `ALERT_WEBHOOK_URL` dispatch | `v9_production_activation.test.ts` (`5/5`) |

## 2. Frontend Fixes Implemented
- **`frontend/tailwind.config.js`**: Added missing `xs: "480px"` screen breakpoint restoring header logo & CTA visibility.
- **`frontend/src/App.tsx`**: Added `/admin/*` route so admin sub-paths never blank-screen; removed unused `AgentDashboard` import; standardized `"BharathMart"` branding.
- **`frontend/src/pages/Login.tsx` & `Header.tsx`**: Routed all `15` Admin staff roles to `/admin` across password/MFA/OTP login and Header Dashboard links, and routed `AGENT` to `/dashboard/service`.
- **`frontend/src/pages/SellerDashboard.tsx`**: Wired `?tab=` query param via `useSearchParams()`, added `.catch()` + `Array.isArray` safeguards preventing `.length` crashes on `inquiryLeads`/`orders`/`products`.
- **`frontend/src/pages/Wishlist.tsx`**: Added `.catch(() => setItems([]))` so unauthenticated/failed loads don't spin indefinitely.
- **`frontend/src/components/buyer/AccountSecurityTab.tsx`**: Fixed refresh token storage key (`bharathmart_refresh_token` / `technomart_refresh_token`) in session revocation.
- **`frontend/src/pages/ProductDetail.tsx` & `components/seller/SubscriptionTab.tsx`**: Added dynamic `useSeo()` metadata and wrapped tables in `overflow-x-auto`.
- **`frontend/src/pages/AccountHelp.tsx`, `SupportPage.tsx`, `DistributorPortal.tsx`**: Replaced `<a href>` full reloads with `<Link>` and wired actionable feedback on `"Register New Export Project"`.

## 3. Mobile & Security Lockfile Fixes Implemented
- **`mobile/src/screens/OrderDetailScreen.js`, `LoyaltyRewardsScreen.js`, `SellerHubScreen.js`, `MobileBharathBotModal.js`**: Fixed `api.requestReturn` argument signature, replaced broken HTTPS `Sharing.shareAsync` with `Share.share`, fixed `ord.address.line1`, replaced legacy `technomart.up.railway.app` links.
- **`backend/package.json`, `frontend/package.json`, `mobile/package.json` + lockfiles**: Applied non-breaking patch upgrades and `overrides` bringing **Critical advisories to 0 across all 3 projects**.
