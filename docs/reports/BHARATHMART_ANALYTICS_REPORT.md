# BHARATHMART — ANALYTICS AND BUSINESS INTELLIGENCE REPORT

- **Consolidated Live PostgreSQL Analytics (`GET /api/commerce/analytics/consolidated`):**
  - **Marketplace Metrics:** Real DB `productGmvInr`, `productCommissionInr`, `totalOrders`, `subscriptionRevenueInr`, `activeCommercialSubscriptions`.
  - **B2C Health:** `cancelledOrders`, `totalReturnRequests`, `activeCartsWithItems` (cart abandonment proxy).
  - **B2B Procurement:** `totalRfqs`, `totalQuotations`, `acceptedQuotations`, `quoteConversionPct`, `enterprisePoCount`, `enterprisePoValueInr`.
  - **Service Marketplace KPIs:** `totalBookings`, `completedWorkOrders`, `slaCompliancePct` (real ratio against `slaBreached`), `slaBreachedCount`, `cancelledBookings`, `serviceGrossRevenueInr`, `serviceCommissionInr`.
- **RBAC Enforcement & Verification:**
  - Verified in `master_commercial_journeys.test.ts` (`BUYER` caller rejected with HTTP `403`; `SUPER_ADMIN` receives live metrics reflecting `completedWorkOrders >= 1` from the same run), plus live UI rendering verified in `ServiceOpsAdminTab.tsx` (`commercial_service_ui.test.tsx` and Chrome CDP `/admin?tab=serviceOps`).
