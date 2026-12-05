# BHARATHMART V5 — FEATURE GAP AUDIT (MODULES 1–11)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion` (branched from V4 checkpoint `f81caeb`)  
**Methodology:** Full codebase inspection across `backend/prisma/schema.prisma`, `backend/src/routes/*`, `backend/src/services/*`, `backend/src/jobs/*`, `backend/src/utils/*`, `frontend/src/*`, `mobile/src/*`, `ai-services/*`, and `docs/*` prior to any V5 implementation.

---

## Classification Legend

- **Implemented & Verified**: Backend schema, API routes, authorization, and UI/wiring already exist and work against PostgreSQL.
- **Incomplete**: Partial implementation exists, but key fields, rules, validations, or UI workflows are missing or bypassed.
- **Not Integrated**: Exists in one layer (e.g., schema field or backend service or orphan component) without being wired end-to-end.
- **Missing**: Genuine gap requiring new schema, backend endpoints/services, and UI/mobile integration.

---

## Module 1 — Advanced Seller Storefronts

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Unique seller storefront URL (`/sellers/:idOrSlug`) | Implemented & Verified | `SellerProfile.storeSlug` (`@unique`), `GET /api/sellers/:id`, `SellerStorefront.tsx` | Preserve & harden |
| Logo, banner, promo text & description | Implemented & Verified | `logoUrl`, `bannerUrl`, `bannerPromoText`, `aboutUs`, `facilityPhotos`, `facilityVideoUrl` | Preserve |
| Business registration & verification badges | Implemented & Verified | `gstNo`, `gstinStatus`, `TrustBadgeTier`, `SellerCertification`, `TrustBadgeRequest` | Preserve & surface transparency score |
| Location & service regions | Incomplete | `city`, `state`, `address` exist; dedicated `serviceRegions` / serviceable states filter missing | Add `serviceRegions` array on `SellerProfile` |
| Store-specific search, category & price/MOQ filters | Implemented & Verified | `SellerStorefront.tsx` filters + `GET /api/sellers/:id` | Enhance with hydrated collections & response metrics |
| Collections & featured product merchandising | Incomplete | `storeCollections` & `featuredProductIds` saved on `SellerProfile` without ownership validation or server hydration | Add ownership validation + collection management & hydrated payload |
| Seller ratings, verified purchase reviews & response metrics | Implemented & Verified | `review.routes.ts`, `GET /api/analytics/seller/:id/response-rate`, `ResponseRateBadge` | Integrate average response time summary into storefront card |
| Store policies & delivery info | Implemented & Verified | `returnPolicy`, `shippingPolicy`, `warrantyPolicy` | Preserve |
| Private seller info protection | Incomplete (Security Bug) | `GET /api/sellers/:id` (`seller.routes.ts:69`) selects `user: { phone, email }` and exposes raw seller contact info publicly, bypassing `withGatedWhatsapp` & `callMaskingAdapter` | Strip `user.phone` / `user.email` and sensitive personal fields from public storefront & catalog payloads; route contact via inquiry/chat/masked call |
| Storefront moderation & status | Incomplete | `SellerProfile.status` exists, no dedicated storefront suspend/moderation flag or SEO/policy review queue | Add `storefrontStatus` (`ACTIVE`, `UNDER_REVIEW`, `SUSPENDED`) + moderation notes & admin queue |
| SEO metadata & structured data (`Organization`) | Implemented & Verified | `seoTitle`, `seoDescription`, `seo.routes.ts` prerender & `useSeo.ts` | Ensure `useSeo` covers all storefront & public pages cleanly |
| Shareable URLs & UI controls | Implemented & Verified | `SellerStorefront.tsx`, `BrandStoreTab.tsx` | Add one-click share & policy/region editor in `BrandStoreTab` |

---

## Module 2 — Enterprise B2B Procurement

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Company buyer accounts | Implemented & Verified | `BuyerProfile` (`companyName`, `gstNo`, `gstVerified`, `deliveryLocations`) + `/api/buyer-profile` | Extend with `CompanyAccount` / `CompanyMember` org structure |
| Multiple employees under one company | Missing | `InternalEmployee` in `teamApproval.routes.ts` is platform-internal admin staff only | Add `CompanyMember` linked to `BuyerProfile` + `User` |
| Role-based procurement permissions | Missing | No buyer-org roles (`PROCUREMENT_ADMIN`, `APPROVER`, `REQUESTER`, `VIEWER`) | Implement buyer-org RBAC middleware & department spending caps |
| Purchase requisitions (`PurchaseRequisition`) | Missing | Only informal `BuyRequirement` (RFQ) and `Inquiry` exist | Add `PurchaseRequisition` + items + status (`DRAFT`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `CONVERTED_TO_PO`) |
| Purchase order creation (`PurchaseOrder`) | Missing | Only buyer checkout `Order` and Technopac `SupplierPurchaseOrder` exist | Add enterprise `BuyerPurchaseOrder` model linked to `BuyerProfile`, `Quotation`/`PurchaseRequisition`, multi-level approvals & `Order` |
| Purchase order PDF generation | Missing | Only Proforma Invoice PDF & Tax Invoice PDF exist | Implement server-side B2B Purchase Order PDF (`GET /api/procurement/purchase-orders/:id/pdf`) via `pdfkit` |
| Multi-level approval workflows | Missing | No buyer-side approval rules or multi-step approver chain | Add configurable approval thresholds & multi-level `ProcurementApprovalStep` |
| Department-specific purchasing limits | Missing | No `department` or monthly/per-order spending cap | Add `CompanyDepartment` (`budgetLimitInr`, `monthlySpendInr`, `perOrderLimitInr`) |
| Multiple shipping addresses | Implemented & Verified | `Address` + `BuyerProfile.deliveryLocations` | Connect directly to Requisitions & Purchase Orders |
| Saved procurement lists & BOMs | Missing | Only B2C `WishlistItem` & `SavedSearch` exist | Add `ProcurementList` + `ProcurementListItem` + bulk add-to-requisition/cart |
| Recurring purchase schedules (B2B) | Not Integrated | `SubscribeAndSave` blocks B2B (`subscribeAndSave.routes.ts:55`); `BuyRequirement.isRecurring` has no runner | Add B2B `RecurringProcurementSchedule` + scheduler trigger |
| Bulk reorder | Incomplete | `buyerAssistant.routes.ts` shows `reorderAssistant` suggestions only | Add `POST /api/procurement/bulk-reorder` from past order/PO/saved list |
| Quotation comparison & supplier shortlisting | Implemented & Verified | `QuotationsCompare.tsx`, `/api/quotations`, `AIPurchasingCopilot` | Link shortlisted quotes directly into Requisitions / PO creation |
| Negotiated account pricing, volume slabs & MOQ | Not Integrated (Cart/Checkout) | `Product.priceSlabs` & `Product.moq` exist; MOQ enforced on quote convert only, ignored in `cart.routes.ts` & `order.routes.ts` `POST /checkout` | Enforce MOQ + automatic volume-slab tier pricing + `NegotiatedContractPrice` across cart, checkout & POs |
| Sample order requests | Implemented & Verified | `SampleRequest` + `/api/samples` (`SellerSamplesTab`) | Preserve |
| Partial order fulfilment | Incomplete | `OrderItem.fulfillmentStatus` + `trackingNumber` exist without split `OrderShipment` tracking or order rollup | Add `OrderShipment` / multi-batch item dispatch rollup |
| Expenditure reports & approval policy guardrails | Incomplete | `BuyerProfile` has 4 aggregate numbers only; no lending/BNPL | Add expenditure breakdown (department, category, seller, monthly) without lending/BNPL |

---

## Module 3 — Marketing & Customer Growth Engine

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| `MARKETING_MANAGER` restricted role | Missing | `Role` enum (`schema.prisma:15-32`) & `AppRole` (`jwt.ts`) lack `MARKETING_MANAGER` | Add `MARKETING_MANAGER` role; allow campaign/coupon/banner analytics ops only, forbid payouts/KYC/security/admin config |
| Coupons (percent/flat, min order, max cap, usage limits, expiry) | Implemented & Verified | `Coupon` model + `coupon.routes.ts` (global `ADMIN` only) | Preserve |
| Seller/product/category/customer-specific & stackable promo rules | Missing | `Coupon` has no `sellerId`, `productIds`, `categorySlugs`, `targetUserIds`, `stackable`, `campaignId`, `budgetLimitInr` | Extend `Coupon` + `MarketingCampaign` with server-side eligibility, stackability, and budget-cap enforcement |
| Featured/boosted listings, CPC ads, campaign approvals | Implemented & Verified | `AdCampaign`, `AdEvent`, `ProductBoost`, `adminV2.routes.ts` review + fraud click checks | Allow `MARKETING_MANAGER` campaign review + add attribution metrics |
| Referral rewards & loyalty points | Implemented & Verified | `LoyaltyAccount`, `LoyaltyTransaction`, `Referral` + `loyalty.routes.ts` | Preserve |
| Wishlist & back-in-stock alerts | Implemented & Verified | `WishlistItem`, `StockAlert` + `utils/stockAlerts.ts` | Preserve |
| Price-drop alerts | Not Integrated | `NotificationType.PRICE_DROP` & `ProductPriceHistory` exist, no trigger emits alerts to wishlisters | Hook price-drop emitter on product price decrease (`product.routes.ts` / `sellerIntelligence.routes.ts`) |
| Abandoned cart & reorder reminders | Missing | `CartItem.updatedAt` exists, no abandoned-cart or reorder reminder job | Add `AbandonedCartReminderJob` + opt-out check + `/api/marketing/campaigns` recovery metrics |
| Campaign cost & attribution reporting | Missing | `AdEvent` tracks click revenue only; no holistic campaign spend vs attributable GMV/orders report | Add campaign cost & server-derived order attribution reporting (`Coupon` / `MarketingCampaign`) |

---

## Module 4 — Advanced Inventory & Warehouse Management

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Multi-warehouse locations & stock balances | Implemented & Verified | `WarehouseLocation`, `InventoryBalance`, `StockMovement`, `InventoryDiscrepancy` | Fix variant-level gap (`variantId: null` hardcoded in `sellerIntelligence.routes.ts` & `runInventoryExceptionScan`) |
| Stock reservations & expiry | Implemented & Verified | `StockReservation` + `v3AutomationScheduler.ts` | Preserve & allow warehouse allocation |
| Inter-warehouse stock transfers | Missing | No `WarehouseTransfer` model or `TRANSFER` movement workflow | Add `WarehouseTransfer` (`REQUESTED`, `IN_TRANSIT`, `COMPLETED`, `CANCELLED`) + transactional stock move |
| Stock adjustments with admin/approval audit | Incomplete | `POST /api/seller-intelligence/inventory/adjust` applies directly without high-delta approval | Add `StockAdjustmentRequest` with approval workflow for large shrinkage/write-offs |
| Batch / Lot / Serial / Expiry tracking | Missing | No `InventoryBatch` model or expiry alerts | Add `InventoryBatch` (`batchNumber`, `lotNumber`, `serialNumber`, `expiryDate`, `qtyRemaining`) + expiring-soon alerts |
| Marketplace Supplier PO & GRN (Goods Receipt Note) | Missing | `SupplierPurchaseOrder` is Technopac OEM tender-only | Add `WarehouseSupplierPO` & `GoodsReceiptNote` (`GRN`) receiving stock directly into `InventoryBalance` + `InventoryBatch` |
| Split shipments & partial fulfilment tracking | Incomplete | Item `fulfillmentStatus` exists; single shipment per `Order` in `shipping.routes.ts` | Add `OrderShipment` / multi-parcel tracking & sync order status cleanly |
| Inventory valuation & aging/movement reports | Incomplete | 30d demand forecast exists; no FIFO/avg cost valuation summary | Add inventory valuation (`costPrice * availableQty`), slow-moving/expiring stock & warehouse summary report |

---

## Module 5 — Advanced Business Intelligence

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Platform BI & trailing-run-rate forecasting | Implemented & Verified | `GET /api/admin/v3/bi` + `GET /api/admin/stats` + `BusinessIntelligenceTab.tsx` | Extend clearly labeling **Historical Facts** vs **Modeled Estimates** vs **Statistical Forecasts** |
| Cohort retention & funnel analytics | Implemented & Verified | 6-month buyer cohorts in `admin.routes.ts`; 8-stage seller funnel in `analytics.routes.ts` | Surface funnel + buyer analytics cleanly |
| Seller profitability / margin / Listing IQ | Implemented & Verified | `sellerIntelligence.routes.ts` (`/listing-iq`, `/pricing`), `sellerFinance.routes.ts` | Add SKU velocity & return-rate impact |
| Buyer spend, savings & procurement analytics | Incomplete | `buyerProfile.routes.ts` returns 4 basic counts/totals only | Add `GET /api/buyer-profile/analytics` (monthly spend, category mix, RFQ savings vs initial quote, department spend) |
| CAC (actual campaign spend / acquired buyers) & LTV (modeled estimate) | Missing | No CAC or LTV computed anywhere | Implement grounded CAC (explicitly returning `null` / `"No recorded campaign spend"` when spend = 0 rather than fabricating) & LTV clearly labeled `estimatedLtvInr` |
| Marketing & growth attribution analytics | Missing | No campaign ROI / promo redemption lift endpoint | Add `/api/marketing/analytics` for `ADMIN` / `MARKETING_MANAGER` / `SUPER_ADMIN` |

---

## Module 6 — Enterprise Security & Account Governance

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| JWT + Refresh token rotation & replay detection | Implemented & Verified | `auth.routes.ts` + `RefreshToken` | Extend `RefreshToken` with session metadata |
| DPDP export, erasure & consent ledger | Implemented & Verified | `privacy.routes.ts` + `ConsentRecord` (`CookieConsentBanner.tsx` exists but orphaned) | Mount/wire `CookieConsentBanner` alongside `ConsentBanner` behavior |
| MFA / TOTP (mandatory option for privileged roles, optional for buyers) | Missing | Only email/SMS login OTP exists | Add `UserMfaConfig` (TOTP Base32 encrypted secret + hashed recovery codes + `enforcedForPrivilegedRoles`), `/api/security/mfa/*`, login challenge flow |
| Active session management & device tracking | Missing | `RefreshToken` lacks `ipAddress`, `userAgent`, `deviceLabel`, `lastUsedAt`; no list/revoke endpoints | Add session columns to `RefreshToken` + `GET /api/security/sessions`, `DELETE /api/security/sessions/:id`, `DELETE /api/security/sessions` |
| User login history & suspicious new-device/IP alerts | Incomplete | Written to admin-only `AdminAuditLog` / `SecurityEventLog`; no user-facing history or alert email/in-app ping | Add `LoginHistory` model, user `GET /api/security/login-history`, and new-device/failed-streak alert notification + `SecurityEventLog` |
| Configurable data retention & purge/anonymize policies | Incomplete | `BackupSnapshot` pruning exists (`backup.service.ts`); no general table retention engine | Add `DataRetentionRule` model + admin governance UI + dry-run/execute archival cleanup |

---

## Module 7 — Customer Trust & Marketplace Quality

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Verification, GSTIN, TrustSeal & Seller Certifications | Implemented & Verified | `seller.routes.ts`, `admin.routes.ts`, `AiTrustSnapshot` | Compute & expose deterministic transparent Trust & Performance breakdown (fulfillment rate, dispute rate, SLA compliance, verification tier — zero synthetic scores) |
| Verified-purchase review badge & seller replies | Implemented & Verified | `review.routes.ts` (`verifiedPurchase`, `reply`) | Preserve |
| Review abuse detection & moderation workflow | Incomplete | Only admin `DELETE /api/admin/reviews/:id`; no report/flag/hide/burst detection | Add `ReviewReport` / `moderationStatus` (`PUBLISHED`, `FLAGGED`, `HIDDEN`) + burst/self-review signal check + moderation queue |
| Product authenticity declarations & compliance certs | Missing | Only seller-level certifications & `catalogPdfUrl` exist | Add `ProductAuthenticityDeclaration` (brand auth / batch origin / compliance cert doc + admin verify) |
| Duplicate media filtration | Implemented & Verified | `mediaFiltration.ts` + `GET /api/admin/media-violations` | Preserve |

---

## Module 8 — Advanced Search & Discovery

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Typo tolerance & multilingual glossary | Implemented & Verified | `searchHelpers.ts` (`levenshtein`, `findFuzzySuggestion`, 32 Hindi mappings) | Add dynamic `SearchSynonym` dictionary configurable by Admin/Marketing |
| AI semantic search + safe fallback | Incomplete | `aiSearch.routes.ts` calls `ai-services/search`; Python `SearchPayload` ignores `minMoq`, `maxMoq`, `inStock`, `specKey`, `specVal` | Apply `minMoq`/`maxMoq`/`inStock`/attributes/synonyms consistently across fallback & post-AI filtering |
| Pincode / location availability filter in catalog search | Incomplete | `GET /api/shipping/serviceability` exists for PDP/checkout only | Allow filtering catalog by seller service region/city or serviceable delivery state/pincode |
| Autocomplete, trending, search history, saved search alerts | Implemented & Verified | `search.routes.ts`, `savedSearch.routes.ts`, `tradeAlerts.ts` | Preserve |
| Search analytics (zero-result queries, top converting queries) | Incomplete | `SearchHistory` & `AiInteractionEvent` capture raw rows without aggregation UI/API | Add `GET /api/search/analytics` (top queries, zero-result gaps, search-to-click stats) |

---

## Module 9 — Commercial Operations & Admin Controls

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| Global default commission + per-seller commission override | Implemented & Verified | `PlatformConfig.defaultCommissionPercent`, `SellerProfile.commissionPercent` | Add `CategoryCommissionRule` (category-level override hierarchy: Seller -> Category -> Platform Default) |
| Subscription & service plans (`FREE`..`PLATINUM`, `PRIME`) | Incomplete | Plans hardcoded in `backend/src/utils/plans.ts` without admin config | Add `CommercialPlanConfig` override / Admin management UI keeping safe defaults |
| Featured/sponsored disclosure labels & click-fraud protection | Implemented & Verified | `AdCampaign`, `ProductBoost`, `isSponsored` badge in frontend | Ensure clear `"Sponsored"` / `"Featured"` disclosure labels consistently across search/storefront |
| Seller & buyer onboarding funnel metrics | Missing | Individual status counts exist; no funnel conversion stages | Add `GET /api/admin/v3/onboarding-funnel` tracking Registered -> Profile Complete -> KYC/GST -> Bank -> First Listing -> Approved |

---

## Module 10 — India Marketplace Compliance Readiness

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| GSTIN format + CBIC state + verification adapter | Implemented & Verified | `gstinAdapter.ts` (`mock` / `appyflow`) | Clearly document production Appyflow dependency |
| GST Tax Invoice (CGST/SGST/IGST, HSN, Sec 52 TCS) & MSME 45-day check | Implemented & Verified | `invoice.ts`, `finance.routes.ts`, `industrialPortals.routes.ts` | Document E-Way Bill / e-Invoicing IRP external gaps honestly |
| DPDP Act 2023 & Consumer Protection (E-Commerce) Rules, 2020 | Incomplete | `privacy.routes.ts` solid; `Terms.tsx` & `Privacy.tsx` have `"TechnoMart"` demo placeholders & fake `grievance@technomart.example` email | Replace demo placeholders with accurate BharathMart policy notices & Grievance Officer disclosure; publish `docs/V5_COMPLIANCE_GAP_REPORT.md` without inventing legal compliance |

---

## Module 11 — Global Product & Platform Quality

| Feature | Classification | Current Reality (Observed) | V5 Action Required |
| --- | --- | --- | --- |
| SEO sitemap, bot prerendering, canonical, OG/JSON-LD | Incomplete | `seo.routes.ts` good; `public/robots.txt` & `sitemap.xml` have `YOUR-DOMAIN-HERE`; `useSeo.ts` only on 3 pages; `indexNow.ts` defaults `TechnoMart` | Fix `robots.txt`/`sitemap.xml`, fix `useSeo` coverage across Home/Deals/Suppliers/Terms/Privacy, add canonical tag support |
| Accessibility (WCAG / ARIA / Skip link / Mobile labels) | Incomplete | Only 18 `aria-*` matches in `frontend`, 0 in `mobile` | Add skip-to-content link, modal escape/ARIA roles, landmark roles, form/button `aria-label`s, and `accessibilityLabel` across mobile screens |
| i18n (7 locales configured, sparse usage) | Incomplete | `i18next` works in 8 frontend files; Header/Home/Category/Footer/Storefront use hardcoded English; 0 i18n in Mobile | Wire `t()` across Header/Footer/Home/CategoryListing/Search/Storefront/V5 panels; add lightweight i18n helper to Mobile |
| Multi-currency & tax architecture | Incomplete / Dormant | Currency string fields exist (`Quotation`, `Payment`); `money.ts`/`pricing.ts` hardcode INR | Add dormant `CurrencyDisplayConfig` / read-only FX display formatter gated behind verified FX source — never alter settlement/checkout currency silently |
