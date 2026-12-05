# BHARATHMART V5 — MARKETPLACE TRUST & QUALITY REPORT (MODULE 7)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Grounded Seller Performance Scorecard (`GET /api/trust/seller/:sellerId/scorecard`)

Replaces synthetic scoring with transparent metrics derived strictly from live Postgres records (`dataBasis: "VERIFIED_TRANSACTION_AND_KYC_RECORDS"`):
- KYC & Trust status (`verificationStatus`, `gstinStatus`, `trustBadgeTier`, `storefrontStatus`)
- Verified Seller Certifications & Product Authenticity Declarations counts
- Fulfillment rate (%), Dispute rate (%), Return rate (%) across real `Order`, `DisputeCase`, and `ReturnRequest` records
- Published review count, rating average, and inquiry response rate
- Displayed directly on public storefronts (`SellerStorefront.tsx`) without fabricated stars or fake badges.

## 2. Review Abuse Detection & Moderation Workflow

- Extended `Review` with `moderationStatus` (`PUBLISHED`, `FLAGGED`, `HIDDEN`), `abuseScore`, `abuseSignals`, `moderationNote`, `moderatedById`, `moderatedAt` + `ReviewReport` model.
- `POST /api/trust/reviews/:id/report`: Runs deterministic abuse checks (self-review user match, >= 5 reviews within +/- 1 hour burst cluster, external solicitation/link regex, community reports) and auto-flags suspicious reviews into Admin moderation.
- `PATCH /api/trust/admin/reviews/:id/moderate`: Allows Admins to publish, flag, or hide reviews; hiding a review immediately excludes it from `GET /api/sellers/:id` and recalculates `SellerProfile.rating`.

## 3. Product Authenticity Declarations

- Added `ProductAuthenticityDeclaration` (`BRAND_AUTHORIZATION`, `OEM_CERTIFICATE`, `BATCH_TEST_REPORT`, `BIS_ISI`, `CE_ISO`).
- Sellers upload certificates from `WarehouseExpansionTab.tsx` -> "Product Authenticity Docs"; Admins verify/reject in `CommercialMarketingV5Tab.tsx`; verified certificates are publicly queryable via `GET /api/trust/product/:productId/authenticity`.
