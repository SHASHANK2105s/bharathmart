# BHARATHMART — API EXTENSION REPORT

All endpoints reuse Express middleware (`requireAuth`, `requireRole`, `requireVerifiedBuyer`, `optionalAuth`, `errorHandler`), Zod request validation, Prisma transactions, `notify()`, `recordImmutableLedgerEntry()`, and `auditLogger`:

## 1. Service Marketplace Router (`/api/services`, [services.routes.ts](file:///C:/samp/backend/src/routes/services.routes.ts))
- **Categories:** `GET /categories`, `POST|PATCH|DELETE /admin/categories`
- **Providers:** `GET|PUT /providers/me` (unified with `SellerProfile`), `GET /providers`, `GET /providers/:id`, `PATCH /admin/providers/:id/verify`
- **Listings & Comparison:** `GET /listings` (filters + `isSponsoredDisplay` disclosure), `POST /listings/:id/sponsored-event` (`IMPRESSION` / `CLICK` telemetry), `GET /compare`, `GET /listings/mine`, `GET /listings/:id`, `POST|PATCH|DELETE /listings`
- **Technicians & Shift Availability:** `GET|POST|PATCH|DELETE /technicians`, `GET /technician/work-orders`; enforces `shiftScheduleJson` + `maxDailyJobs` (`checkTechnicianAvailability`) during assignment
- **Bookings, Quotes & Work Orders:** `POST /bookings` & `PATCH /bookings/:id/reschedule` enforce `availabilityJson` (`validateListingAvailability`); `GET /bookings/mine`, `GET /provider/bookings`, `POST /bookings/:id/cancel`, `POST /bookings/:id/quotations`, `POST /quotations/:id/revise`, `POST /quotations/:id/respond`, `GET /work-orders/:id`, `PATCH /work-orders/:id/status`, `POST /work-orders/:id/pay`, `POST /work-orders/:id/review`
- **AMC & Admin SLA:** `GET|POST|PATCH /amc-contracts/*` (immutable `SELLER_PAYABLE` ledger posting on creation), `GET /admin/overview`, `PUT /admin/sla-policies`, `POST /admin/sla-sweep`, `PATCH /admin/work-orders/:id/resolve-dispute`

## 2. Commercial Expansion Router (`/api/commerce`, [commercialExpansion.routes.ts](file:///C:/samp/backend/src/routes/commercialExpansion.routes.ts))
- **Catalogue Ecosystem:** `GET /products/:id/ecosystem`, `POST|DELETE /products/:id/relations`, `POST /products/:id/service-addons`, `POST /products/:id/validate-specs`
- **Saved Carts & Unified Transactions:** `GET|POST|DELETE /saved-carts`, `POST /saved-carts/:id/restore`, `POST /unified-checkout` (`ONLINE` / `COD` / `UPI_DIRECT` + Razorpay gateway session), `POST /unified-checkout/:referenceCode/verify-payment`, `GET /transactions/mine`
- **B2B Revisions, PO Fulfilment & Terms:** `POST /b2b/quotations/:id/revise`, `GET /b2b/quotations/:id/comparison-matrix`, `GET /b2b/purchase-orders/seller`, `POST /b2b/purchase-orders/:id/supplier-respond|shipments|reconcile-invoice`, `GET|POST /b2b/payment-terms*`
- **Monetisation, Unified Intent Search, BI & 2027 Compliance:** `GET /monetisation/plans`, `GET|POST /monetisation/subscriptions/*`, `POST /monetisation/subscriptions/:id/verify-payment`, `POST /monetisation/sponsored-services`, `POST /monetisation/sponsored-services/:id/verify-payment`, `GET /search/unified` (7 `commercialIntent` classes + `technicians` + `spares`), `GET /analytics/consolidated`, `GET|PATCH /compliance/ecommerce-2027`

## 3. Core B2C / Search / AI / Automation Extensions
- **Barcode, Spares & Facets ([product.routes.ts](file:///C:/samp/backend/src/routes/product.routes.ts), [search.routes.ts](file:///C:/samp/backend/src/routes/search.routes.ts)):** `barcode` on `productSchema`, `variantSchema`, `buildProductWhere`, `scoreSearchRelevance`, and `/search/autocomplete` (returning products, services, and suppliers).
- **Public Guest Telemetry ([aiSearch.routes.ts](file:///C:/samp/backend/src/routes/aiSearch.routes.ts), [aiMajor.routes.ts](file:///C:/samp/backend/src/routes/aiMajor.routes.ts)):** `POST /api/ai-search/events` & `POST /api/ai/v5/compatibility/check` use `optionalAuth` to prevent `401` console noise for public visitors.
- **Price-Drop Alerts ([stockAlert.routes.ts](file:///C:/samp/backend/src/routes/stockAlert.routes.ts), [growthAlerts.ts](file:///C:/samp/backend/src/utils/growthAlerts.ts)):** `POST|DELETE /price-drop/:productId` integrated into `notifyWishlistersOnPriceDrop`.
- **Cart Gift Wrap, Atomic Bundles & Linked Installations ([cart.routes.ts](file:///C:/samp/backend/src/routes/cart.routes.ts), [order.routes.ts](file:///C:/samp/backend/src/routes/order.routes.ts), [serviceScheduling.ts](file:///C:/samp/backend/src/services/serviceScheduling.ts)):** Per-item `giftWrap`/`giftMessage`, atomic `BUNDLE_COMPONENT` stock deduction during checkout, and `createLinkedInstallationsForOrders` on `requestInstallation: true`.
- **Recurring B2B Procurement Cron ([v3AutomationScheduler.ts](file:///C:/samp/backend/src/jobs/v3AutomationScheduler.ts)):** Hourly `v5_recurring_procurement_run` executing `runDueRecurringProcurementSchedules`.
