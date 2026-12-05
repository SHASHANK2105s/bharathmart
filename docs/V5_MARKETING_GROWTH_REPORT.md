# BHARATHMART V5 — MARKETING & CUSTOMER GROWTH REPORT (MODULE 3)

**Date:** 2026-12-05  
**Branch:** `v5-commercial-expansion`

## 1. Role Isolation (`MARKETING_MANAGER`)

- Added `MARKETING_MANAGER` to `Role` enum (`schema.prisma`), `AppRole` (`utils/jwt.ts`), `requireRole` inheritance for `SUPER_ADMIN` (`middleware/auth.ts`), `UsersTab.tsx`, `admin.routes.ts`, and `AdminPanel.tsx`.
- **Verified RBAC Isolation**: `MARKETING_MANAGER` can access `/api/marketing/*`, `/api/coupons`, `/api/commercial/bi-v5`, `/api/commercial/onboarding-funnel`, `/api/commercial/search/*`, and marketing tabs in `/admin`; **HTTP 403 Forbidden** is strictly returned for `/api/admin/payouts`, `/api/admin/v3/backups`, `/api/admin/audit-logs`, `/api/admin/users`, and `/api/admin/system/*`.

## 2. Coupons, Stackability, Campaigns & Attribution

- Extended `Coupon` with `sellerId`, `campaignId`, `categorySlug`, `productIds`, `targetUserIds`, `maxDiscountAmount`, `startsAt`, and `stackable`.
- Added `MarketingCampaign` and `AbandonedCartReminderLog`.
- Updated `POST /api/orders/checkout` to enforce `startsAt`, `targetUserIds`, `sellerId`/`categorySlug`/`productIds` scoping, `maxDiscountAmount` ceiling, and atomic campaign attribution (`attributedOrders`, `attributedGmvInr`, `actualSpendInr`).
- Added `POST /api/marketing/coupons/validate-stack` for server-side multi-promo validation and `/api/marketing/seller/coupons` for verified seller store promotions.

## 3. Lifecycle Automation (`backend/src/utils/growthAlerts.ts`)

- **Price-Drop Alerts**: `notifyWishlistersOnPriceDrop()` triggers `NotificationType.PRICE_DROP` notifications to wishlisters and saved-for-later buyers whenever `PUT /api/products/:id` reduces a product's price, honoring `NotificationPreference`.
- **Abandoned Cart Recovery**: Hourly cron (`v5_abandoned_cart_scan` in `jobs/v3AutomationScheduler.ts`) + manual trigger (`POST /api/marketing/abandoned-carts/scan`) detect carts idle >= 24h with a 72h per-cart cooldown and opt-out respect.
