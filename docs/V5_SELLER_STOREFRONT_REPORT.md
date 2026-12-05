# BHARATHMART V5 — SELLER STOREFRONT REPORT (MODULE 1)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Existing Capability vs V5 Enhancements

Inspected `backend/src/routes/seller.routes.ts`, `backend/src/routes/seo.routes.ts`, `frontend/src/components/seller/BrandStoreTab.tsx`, and `frontend/src/pages/SellerStorefront.tsx`.

- **Already Present Before V5**: Custom `storeSlug`, `bannerUrl`, `bannerPromoText`, `logoUrl`, `aboutUs`, `facilityPhotos`, `facilityVideoUrl`, `storeCollections`, `featuredProductIds`, store policies (`returnPolicy`, `shippingPolicy`, `warrantyPolicy`), `seoTitle`/`seoDescription`, SSR/bot prerender (`/sellers/:id`), verified certifications, and TrustBadges.
- **V5 Security & Functional Upgrades Implemented**:
  1. **Private Seller Contact Protection (`GET /api/sellers/:id`)**: Removed public leakage of raw `user.email` and `user.phone` (switched to `user: { select: { name: true } }`), preserving `withGatedWhatsapp`, `callMaskingAdapter`, and consented callback requests while setting `contactProtected: true`.
  2. **Service Regions & Regional Filtering**: Added `SellerProfile.serviceRegions` (`String[]`), editor UI in `BrandStoreTab.tsx`, display on `SellerStorefront.tsx`, and `?serviceRegion=` filtering across `GET /api/products` and `POST /api/ai-search/search`.
  3. **Server-Side Ownership Validation & Hydration**: `PUT /api/sellers/me/profile` rejects `featuredProductIds` or `storeCollections` entries not owned by the caller's seller account; `GET /api/sellers/:id` hydrates `featuredProducts` and `hydratedCollections` from `ACTIVE` store listings only.
  4. **Storefront Moderation Queue**: Added `storefrontStatus` (`ACTIVE`, `UNDER_REVIEW`, `SUSPENDED`), `storefrontModerationNote`, `storefrontModeratedAt`, `storefrontModeratedById` and Admin controls (`GET /api/commercial/admin/storefronts`, `PATCH /api/commercial/admin/storefronts/:sellerId/moderate` + UI in `CommercialMarketingV5Tab.tsx`). Suspended storefronts return HTTP `404` publicly.
  5. **Verified Response Metrics & Trust Link**: `GET /api/sellers/:id` returns real `responseMetrics` (`sampleSize`, `respondedCount`, `responseRatePct`, `avgResponseHours`), and `SellerStorefront.tsx` surfaces verified fulfillment scores via `/api/trust/seller/:id/scorecard` and one-click storefront URL copying.
