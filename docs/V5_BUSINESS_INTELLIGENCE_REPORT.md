# BHARATHMART V5 — BUSINESS INTELLIGENCE REPORT (MODULE 5)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Strict Metric Grounding Policy

To prevent misleading executive metrics, V5 separates BI outputs into four explicit sections via `GET /api/commercial/bi-v5`:

1. **`historicalFacts` (Audited Database Totals)**: Order count, Historical GMV (`Order` non-cancelled sums), Platform Commission, Avg Order Value, New Buyers Acquired, Active Buying Customers, Repeat Buyers.
2. **`acquisitionCost` (Grounded CAC)**: Computed strictly as `recordedCampaignSpendInr / newBuyersAcquiredInWindow`. **Returns `cacInr: null`** with an explicit explanatory notice whenever `recordedCampaignSpendInr === 0`, avoiding fabricated ad-spend numbers.
3. **`modeledEstimates` (Explicitly Labeled Estimate)**: `estimatedLtvGmvInr` tagged with `isEstimate: true` and documented formula (`avgOrderValue * avgOrdersPerBuyingCustomer`).
4. **`statisticalForecasts` (Explicitly Labeled Projection)**: `projected30dGmvInr` tagged with `isForecast: true`, derived solely from trailing window daily GMV run rate x 30.

## 2. Funnel, Growth & Buyer Procurement BI

- **Onboarding Funnel (`GET /api/commercial/onboarding-funnel`)**: Reports live step counts for Sellers (Registered -> Store Address -> GSTIN Verified -> Payout Submitted -> First Product -> Approved) and Buyers (Registered -> Business Profile -> GSTIN Verified -> Transacting/RFQ).
- **Marketing & Growth Analytics (`GET /api/marketing/analytics`)**: Aggregates active campaigns, attributed orders/GMV, ROAS (when spend > 0), click-fraud-filtered `AdEvent` clicks & impressions, rewarded referrals, and abandoned cart reminders.
- **Buyer Expenditure Breakdown (`GET /api/procurement/expenditure-report`)**: Provides monthly spend vs PO commitments, department spend, category mix, and top suppliers inside `B2BProcurementTab.tsx`.
