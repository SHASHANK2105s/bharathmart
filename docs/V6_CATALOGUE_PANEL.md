# BHARATHMART V6 — PRODUCT CATALOGUE & MERCHANDISING (PIM) PANEL

- **Business Owner:** `CATALOGUE_MANAGER`
- **Backend Route:** `backend/src/routes/catalogueV6.routes.ts` (`/api/v6/catalogue/*`) + reused `category.routes.ts`, `bulkUpload.routes.ts`, `offer.routes.ts`, `sellerIntelligence.routes.ts`
- **Frontend Component:** `frontend/src/components/admin/v6/CatalogueV6Panel.tsx`
- **Database Models:** `Product`, `ProductVariant`, `ProductOffer`, `Category`, `CategoryAttribute`, `ProductVersionHistory`, `MediaModerationItem`, `MerchandisingRule`, `ProductAuthenticityDeclaration`

## Implemented Capabilities
1. **Master Catalogue & Content Completeness**: Searchable, paginated catalogue view with deterministic completeness scoring across title, description, images, specs, brand, HSN, pricing, and catalog media.
2. **Category Hierarchy, Attribute Dictionary & Restrictions**: `CategoryAttribute` specification dictionary per category + `isRestricted` / `requiresApproval` category governance controls.
3. **Moderation, Bulk Correction & Version History**: Product approval/rejection and bulk correction (`POST /api/v6/catalogue/products/bulk-correct`) create immutable `ProductVersionHistory` snapshots. Image/document moderation tracked via `MediaModerationItem`.
4. **Duplicate Review & Merchandising**: Detects cross-seller title clusters (`crossSellerMatches`) and `DataQualityIssue` duplicates, plus `MerchandisingRule` (`FEATURED_PRODUCT`, `SEARCH_PIN`, `CATEGORY_BOOST`).

## Seller Ownership Guarantee
Seller `sellerId`, `ProductOffer` pricing, stock, SKU/MOQ, and fulfilment ownership are **strictly preserved**. Duplicate clusters are flagged for governance review and never merged into shared rows that overwrite individual seller pricing or inventory.
