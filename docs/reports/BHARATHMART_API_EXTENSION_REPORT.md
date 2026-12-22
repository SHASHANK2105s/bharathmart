# BHARATHMART — API EXTENSION REPORT

All new endpoints reuse Express middleware (`requireAuth`, `requireRole`, `requireVerifiedBuyer`, `optionalAuth`, `errorHandler`), Zod request validation, Prisma transactions, `notify()`, and `auditLogger`:

## 1. Service Marketplace Router (`/api/services`, [services.routes.ts](file:///C:/samp/backend/src/routes/services.routes.ts))
- **Categories:** `GET /categories` (auto-seeds 18 commercial defaults if empty), `POST|PATCH|DELETE /admin/categories`
- **Providers:** `GET|PUT /providers/me` (unified w/ `SellerProfile`), `GET /providers`, `GET /providers/:id`, `PATCH /admin/providers/:id/verify`
- **Listings & Comparison:** `GET /listings` (filters + `isSponsoredDisplay` disclosure), `GET /compare`, `GET /listings/mine`, `GET /listings/:id`, `POST|PATCH|DELETE /listings`
- **Technicians:** `GET|POST|PATCH|DELETE /technicians`, `GET /technician/work-orders`
- **Bookings, Quotes & Work Orders:** `POST /bookings`, `GET /bookings/mine`, `GET /provider/bookings`, `PATCH /bookings/:id/reschedule`, `POST /bookings/:id/cancel`, `POST /bookings/:id/quotations`, `POST /quotations/:id/revise`, `POST /quotations/:id/respond`, `GET /work-orders/:id`, `PATCH /work-orders/:id/status`, `POST /work-orders/:id/pay`, `POST /work-orders/:id/review`
- **AMC & Admin SLA:** `GET|POST|PATCH /amc-contracts/*`, `GET /admin/overview`, `PUT /admin/sla-policies`, `POST /admin/sla-sweep`, `PATCH /admin/work-orders/:id/resolve-dispute`

## 2. Commercial Expansion Router (`/api/commerce`, [commercialExpansion.routes.ts](file:///C:/samp/backend/src/routes/commercialExpansion.routes.ts))
- **Catalogue Ecosystem:** `GET /products/:id/ecosystem`, `POST|DELETE /products/:id/relations`, `POST /products/:id/service-addons`, `POST /products/:id/validate-specs`
- **Saved Carts & Unified Transactions:** `GET|POST|DELETE /saved-carts`, `POST /saved-carts/:id/restore`, `POST /unified-checkout`, `GET /transactions/mine`
- **B2B Revisions, PO Fulfilment & Terms:** `POST /b2b/quotations/:id/revise`, `GET /b2b/quotations/:id/comparison-matrix`, `GET /b2b/purchase-orders/seller`, `POST /b2b/purchase-orders/:id/supplier-respond|shipments|reconcile-invoice`, `GET|POST /b2b/payment-terms*`
- **Monetisation, Unified Search, BI & 2027 Compliance:** `GET /monetisation/plans`, `GET|POST /monetisation/subscriptions/*`, `POST /monetisation/sponsored-services`, `GET /search/unified`, `GET /analytics/consolidated`, `GET|PATCH /compliance/ecommerce-2027`

## 3. Product Router Enhancements ([product.routes.ts](file:///C:/samp/backend/src/routes/product.routes.ts))
- Extended `buildProductWhere` & `productSchema` with `productType`, `modelNumber`, `isCustomizable`, `installationAvailable`, `deliveryEstimateDays`, `minWarrantyMonths`, and `verifiedOnly`.
