# BHARATHMART V2 — IMPLEMENTATION PLAN (STAGES 3–12)

**Date:** 2026-12-04  
**Strategy:** Strictly incremental upgrades reusing existing Prisma, Express/Zod, React/Tailwind/Zustand, Python FastAPI, and Expo React Native modules. Forward-only migrations only; zero destructive DB resets; feature flags for risky engines.

---

## Stage 3 — Critical Buyer Experience Gaps
1. **Fixes & Hardening (`cartStore`, `Checkout`, `ProductDetail`, `SupportPage`, `Signup`/`Login`, `BuyerDashboard`):**
   - Fix `cartStore.ts` to preserve `offerId` on `updateQuantity`, `saveForLater`, `moveToCart`, and `merge`.
   - Unlock multi-seller checkout and wire real coupon validation in `Cart.tsx`; use `item.offer?.price` and `offer.shippingFee` in `Checkout.tsx`.
   - Add `address.routes.ts` Indian pincode (`^\d{6}$`) & phone (`^[6-9]\d{9}$`) validation; add checkout idempotency key support and cart stock reservation hold (`StockReservation` or `CartItem.reservedUntil` + checkout check).
   - Remove `ProductManager` role leakage from `BuyerDashboard.tsx`; fix `buyAgain()` (`order.routes.ts` include `product.seller`); wire Order Cancel button, `EscrowMilestoneTracker`, `SupportTab`, `PrivacyDataTab`, `SavedPaymentMethods`, and refund details.
   - Fix `SupportPage.tsx` API contracts (`category`, `/reply`, `{ message }`).
   - Restore standard `BUYER` / `SELLER` + `B2B` / `B2C` signup options, `?ref=` capture, and OAuth buttons in `Signup.tsx` / `Login.tsx`.
2. **Homepage, Search, Category Listing, PDP & Storefront:**
   - **Homepage (`Home.tsx` & `Header.tsx`):** Render `LocationSelector` in `Header.tsx`; mount `RecentlyViewed`, `AIRecommendations`, live `Deals` section, featured verified sellers, `PromoBannerCarousel`, and wire Hero Quick RFQ + Product Wizard to real APIs (removing static/mocked `handleRfqSubmit`).
   - **Search (`search.routes.ts`, `aiSearch.routes.ts`, `SearchResults.tsx`, `Header.tsx`):** Add PostgreSQL fuzzy/trigram/token-similarity fallback for typo tolerance, `SearchHistory` & `GET /api/search/trending` + `GET /api/search/history`, category detection chips, attribute (`specs`) filtering, multilingual query translation helper, and real voice/visual UX.
   - **Category Listing (`product.routes.ts`, `CategoryListing.tsx`):** Add server pagination (`page`, `limit`, `total`, `totalPages`), server filters (`brand`, `sellerId`, `minPrice`, `maxPrice`, `minMoq`, `maxMoq`, `inStock`, `minRating`, `specs`), and `useSeo` metadata.
   - **Product Detail (`ProductDetail.tsx`, `ProductCard.tsx`, `product.routes.ts`):** Remove all fake fallback ratings (`4.4`, `1,420 Ratings`, `4.3 (48)`) and fake bank promos; render `videoUrl` player, live `/products/:id/delivery-options`, `ProductPriceHistory`, seller performance metrics (fulfillment/response rate), primary Buy Box `offerId` CTA, and real Proposal / FAT modal submissions.
   - **Orders & Returns:** Add per-item fulfillment & tracking timeline details, reorder flow, return eligibility window & reason codes, refund status timeline.
   - **Theme & Brand Unification:** Update `index.css` to support clean Light + Dark CSS variables/classes so `ThemeToggle` works across every screen without contrast collisions; unify `TechnoMart` / `Technopac` strings to `BharathMart`.

## Stage 4 — B2B Procurement, RFQ & Conversational Commerce
1. **Buyer Business Profile:**
   - Forward-only `BuyerProfile` model (businessName, businessType, gstNo, gstVerificationStatus, registeredAddress, procurementPreferences, deliveryLocations, verificationStatus, verifiedByAdminAt).
   - Endpoints `GET/PUT /api/buyer-profile/me` + `POST /api/buyer-profile/me/verify-gst` (explicitly distinguishing self-declared vs provider-verified); UI tab in `BuyerDashboard.tsx`.
2. **RFQ Creation & Dashboard:**
   - Extend `BuyRequirement` with `status` (`DRAFT`, `OPEN`, `QUOTED`, `CONVERTED`, `EXPIRED`, `CLOSED`), `unitOfMeasurement`, `technicalSpecs` (JSON), `qualityRequirements`, `targetPrice`, `deliveryCity`, `deliveryState`, `deliveryTimeline`, `isRecurring`, `endUseApplication`, `attachments` (String[]), `preferredSupplierLocation`, `expiresAt`.
   - Upgrade `PostBuyRequirement.tsx` with all fields, document upload, client+server validation, and local/server draft autosave.
   - Upgrade `BuyerDashboard.tsx` Business tab into a full RFQ Dashboard (`Drafts`, `Published`, `Supplier Matches`, `Received Quotations`, `Pending`, `Expired`, `Accepted`, `Rejected`, `Negotiations`) + `?tab=business` routing.
3. **AI Procurement Assistant & Quotation Comparison & Negotiation:**
   - Upgrade `AIPurchasingCopilot.tsx` + `/api/ai/v5/procurement/*` into an end-to-end 9-step guided workflow (requirement understanding -> spec extraction -> missing-info clarifying questions -> transparent supplier ranking -> buyer-authorized RFQ dispatch -> side-by-side quote comparison -> recommendation). Never fabricate suppliers/quotes.
   - Upgrade `Quotation` schema with `taxRatePercent`, `shippingCost`, `warrantyMonths`, `paymentTerms`, `deliveryTerms`, `technicalSpecs`, `discountAmount`, `items` (`QuotationItem[]`), `revisionNumber`.
   - Upgrade `QuotationsCompare.tsx` & `QuotationThreadList.tsx` with side-by-side matrix (including seller verification, tax, shipping, warranty, payment terms, expiry), counteroffer/accept/reject/expiry notifications, and **Convert Accepted Quote to Order + Escrow** UI button (`POST /api/quotations/:id/convert-to-order`).
4. **Web Conversational Commerce (Section 8):**
   - Build Web Chat drawer/page (`/chat` + floating panel) connected to `/api/chat` & `chatSocket.ts` with unread counts, message search, delivery/read receipts (`ChatMessage.deliveredAt`/`readAt`), product/quotation/order cards, spam rate-limit, seller chat response analytics, notification preferences for all enum types, and call-back request + consent controls (`CallCallbackRequest`) without exposing private phone numbers.

## Stage 5 — Seller CRM, Lead Intelligence & Quotation Builder
1. **Seller Dashboard Fixes & Drill-downs:**
   - Fix `admin.routes.ts` TS import (`AutonomousAdminEngine`), Seller `Print Label` (`blob`), `Live Track` (`.scans`), `Verify UPI` (record `Payment` + Escrow), `Quick Contact` (`User.phone` sync), `SubscriptionTab` (`/checkout` + `/verify-payment`), seller-cancel restock, and `FacilityAndCertifications` (`/uploads/catalog` for PDFs).
   - Mount `FacilityAndCertifications.tsx`, `SellerSamplesTab.tsx`, `EscrowMilestoneTracker.tsx`, and new CRM/Intelligence tabs cleanly in `SellerDashboard.tsx`; add net revenue, profitability, product performance, retention, and inventory alert drill-down widgets.
2. **IndiaMART-Style Lead Manager CRM:**
   - Extend `SellerLeadStatus` / add `SellerLeadActivity` & `SellerQuickReplyTemplate`: support all 9 stages (`NEW`, `HIGH_PRIORITY`, `FOLLOW_UP_REQUIRED`, `CONTACTED`, `QUOTATION_SENT`, `NEGOTIATION`, `WON`, `LOST`, `ARCHIVED`), lead scoring with displayed AI explanation reasons, follow-up reminders, next-action dates, internal notes, communication history, saved templates, lead source, staff assignment (`SellerTeamMember`), and conversion analytics.
   - Wire `SendQuotationForm` / Quotation Builder directly onto `BuyRequirement` leads (`POST /api/inquiries/buy-requirements/:id/quotations`).
3. **Professional Multi-Line Quotation Builder:**
   - Add `QuotationItem` model & seller-branded PDF (`proformaInvoice.ts` using seller's real `SellerProfile` company/GST/address/bank details + custom terms), catalog product picker, multi-line items, discounts, server-side total calculation, live HTML/PDF preview, secure shareable token link (`GET /api/quotations/shared/:token`), and version history.

## Stage 6 — AI Listing, Pricing & Inventory Intelligence
1. **AI Listing Intelligence (Amazon Listing IQ):**
   - Enhance `aiMajor.routes.ts` / `ai-core` + `SellerListingIQTab.tsx`: evaluate all 11 dimensions (title quality, image quality & count, description completeness, spec completeness, category accuracy, search keywords, pricing completeness, stock availability, technical documents, SEO quality), generate 0–100 score + field-level actionable recommendations + AI improvement drafts requiring explicit seller approval before applying to `Product`.
2. **Seller Pricing Intelligence:**
   - Add optional `purchaseCost` (COGS) on `Product` / `ProductOffer`; build `POST /api/sellers/me/pricing-analysis` & Pricing Intelligence UI showing selling price, purchase cost, platform commission, payment gateway fee, shipping, GST treatment, net margin %, profit per unit, quantity-slab margin table, and verifiable marketplace peer price range (`p25/median/p75` — never fabricated).
3. **Inventory Intelligence:**
   - Add `WarehouseLocation`, `InventoryBalance` (available, reserved, damaged, reorderThreshold), and `StockMovement` (audit trail) models + endpoints (`GET/POST /api/inventory/*`, bulk stock CSV update, stock reconciliation); transactional stock reservation/deduction/restock; Inventory Intelligence tab in `SellerDashboard.tsx`.

## Stage 7 — Seller Advertising & Brand Store
1. **Marketplace Advertising Engine:**
   - Add `AdCampaign`, `AdPlacement` (sponsored product / category), `AdClickEvent`, `AdBillingLedger` models + `/api/ads/*` routes: campaign creation, daily budget caps, start/end dates, keyword targeting, admin approval queue (`PENDING` -> `ACTIVE`/`REJECTED`), impression/click tracking with **self-click & rapid duplicate click-fraud protection**, CTR/CPC/conversions/spend/ROI analytics, and budget-capped billing auditability.
   - Integrate approved active campaigns into `GET /api/products` and `POST /api/ai-search/search` sponsored slots.
2. **Seller Brand Store:**
   - Add `storeSlug`, `storeCollections` (`SellerCollection`), `featuredProductIds`, `returnPolicy`, `shippingPolicy`, `warrantyPolicy`, `seoTitle`, `seoDescription` on `SellerProfile`.
   - Build Brand Store Customizer tab in `SellerDashboard.tsx`; upgrade `SellerStorefront.tsx` with banner/collections/featured/category filter/in-store search/policies/store analytics/SEO & `seo.routes.ts` `/sellers/:id` prerender & sitemap.

## Stage 8 — Admin & Super Admin Upgrades
1. **Fix Existing Admin Wiring & Add Super Admin RBAC:**
   - Add `SUPER_ADMIN` to `Role` enum + `requireSuperAdmin` middleware; separate explicitly authorized Super Admin actions (commission config, subscription plan config, maintenance mode, role promotion to ADMIN/SUPER_ADMIN, system config) from `ADMIN` & `FINANCE_ADMIN`.
   - Mount `SystemOpsTab.tsx` and `FinanceSummaryTab.tsx` in `AdminPanel.tsx`; remove hardcoded `AIPersonalizationDashboard.tsx`; wire `AnalyticsTab` `days` selector & CSV export; wire `AdminLayout` NotificationBell.
   - Persist `auditLogger.service.ts` entries to PostgreSQL (`AdminAuditLog` table) and log all admin mutations.
2. **New Admin Modules:**
   - Marketplace-wide analytics drill-downs, Seller Quality Scores (`GET /admin/seller-quality`), Buyer Quality Indicators (`GET /admin/buyer-quality`), Duplicate Listing Review Queue (`GET /admin/duplicates`), RFQ Moderation (`GET/PATCH /admin/rfqs`), Lead Quality Analytics, Quotation Monitoring, Buyer Business Verification Queue, Commission Config (`GET/PATCH /admin/commission-config`), Subscription Config (`GET/PATCH /admin/subscription-plans`), Ad Approval Queue (`GET/PATCH /admin/ad-campaigns/:id`), Abuse Monitoring (`GET /admin/abuse-signals`).

## Stage 9 — Trust & Verification Framework
1. **Strict Self-Declared vs Provider-Verified Separation:**
   - Stop mock GSTIN adapter from auto-promoting `SellerProfile.verificationStatus` to `"VERIFIED"` unless provider-verified or admin-approved; add explicit `gstVerificationSource` (`SELF_DECLARED` | `PROVIDER_API` | `ADMIN_DOC_REVIEW`), `addressVerifiedAt`, `bankVerifiedSource`, `identityCheckStatus`.
   - Enforce `Purchase Verified` flag on all reviews (both PDP & SellerStorefront); expose product authenticity signals, seller on-time/return/complaint rates, and buyer business verification badges accurately.
   - Remove hardcoded `TrustSEAL` / `100% Response` / `4.5 (86)` fakes across `mobile/` and `frontend/`.

## Stage 10 — Fulfilment & Financial Intelligence
1. **Fulfilment, RTO & Industrial Freight:**
   - Fix `returns.routes.ts` / `dispute.routes.ts` refund logic so Cashfree (`cf_`) and UPI (`upi_`) orders never call Razorpay `createRefund()`.
   - Add RTO (`RETURN_TO_ORIGIN`) status/tracking/restock/fee reconciliation and industrial machinery **Freight Quotation Engine** (`FreightQuote` model + LTL/FTL/crane/dimension-weight estimator + `/api/shipping/freight-quote`).
2. **Seller Financial & Tax Intelligence:**
   - Add `GET /api/sellers/me/financial-summary`, `/api/sellers/me/settlements`, `/api/sellers/me/tax-report` (using paise arithmetic) and a Seller Financials & Statements tab showing gross sales, commissions, payment fees, RTO/refunds, net settlement, escrow milestones, and downloadable GST/TCS statements.

## Stage 11 — Mobile Application Parity (Expo)
1. **Bug Fixes & Environment Config:**
   - Support `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_WEB_URL` in `mobile/src/api/client.js`; rebrand `app.json` to BharathMart; add deep-link `scheme` + notification routing for orders/RFQs/quotes/disputes/chats.
   - Fix `PostRfqScreen` (real `POST /api/inquiries/buy-requirements` + full fields + error handling), `OrdersScreen` & `OrderDetailScreen` (`PLACED`/`CONFIRMED`/`OUT_FOR_DELIVERY` + `order.address`), `SellerHubScreen` (`SHIPPED`/`OUT_FOR_DELIVERY` + real `TrustBadges`), `CheckoutScreen` (real coupon math + Razorpay/Cashfree/WebView online flow), `PrimeMembershipScreen` (`PRIME` tier), `MobileBuyBox` (`offerId`), `ChatListScreen` guest guard, `TurnkeyLineScreen` `backgroundColor`, `BookServiceScreen`/`CareersScreen` APIs, `HomeScreen`/`DealsScreen` remove fake numbers.
2. **Missing Mobile Workflows:**
   - Add mobile screens for: Seller Lead Manager CRM & BuyRequirement Quoting, Quotation Builder & Comparison + Quote-to-Order, Buyer Business Profile, Seller Inventory/Pricing/Ad summary, Seller Storefront view, offline NetInfo banner & read-cache.

## Stage 12 — Visual QA, Automated Tests & Final Report
1. **Test Suites:**
   - Fix `frontend` `vitest` setup and add frontend component/store/route tests.
   - Expand backend Vitest suites covering every new/fixed route (RBAC/SuperAdmin, cart `offerId`, multi-vendor checkout, Quote-to-Order, BuyerProfile, RFQ, Seller CRM, Listing IQ, Pricing/Inventory, Ads fraud guard, Trust/Verification, Freight/Financials).
   - Run mobile static/unit verification and Python `ai-services` syntax + endpoint checks.
2. **Safe Local Dev Stack & Visual Verification:**
   - Apply all migrations cleanly to `bharathmart_v2_dev`, seed test accounts, start backend + frontend, verify every route & interactive control, update `docs/V2_TEST_RESULTS.md`, and write `docs/BHARATHMART_V2_FINAL_REPORT.md`.
