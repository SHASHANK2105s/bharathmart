# BHARATHMART V6 — CRM & MARKETPLACE GROWTH PANEL

- **Business Owners:** `CUSTOMER_SUCCESS_MANAGER` & `MARKETING_MANAGER`
- **Backend Routes:** `backend/src/routes/crmGrowthV6.routes.ts` (`/api/v6/crm-growth/*`) + reused `marketing.routes.ts`, `coupon.routes.ts`, `loyalty.routes.ts`, `stockAlert.routes.ts`
- **Frontend Components:** `frontend/src/components/admin/v6/CrmGrowthV6Panel.tsx` + `CommercialMarketingV5Tab.tsx`
- **Database Models:** `CrmInteractionLog`, `CrmAccountState`, `MarketingCampaign`, `Coupon`, `ConsentRecord`, `NotificationPreference`, `LoyaltyAccount`, `Referral`, `AbandonedCartReminderLog`

## Implemented Capabilities
1. **Buyer CRM**: Customer directory with purchase history, spend totals, enquiry/support counts, automated lifecycle segmentation (`HIGH_VALUE_B2B`, `REPEAT_BUYER`, `ACTIVE_BUYER`, `AT_RISK`, `NEW_PROSPECT`), and retention metrics.
2. **Seller CRM**: Onboarding pipeline tracking (`ONBOARDING`, `APPROVED_PENDING_KYC`, `VERIFIED_AWAITING_CATALOG`, `ACTIVATED`), account health (`HEALTHY`, `NEEDS_ACTIVATION`, `AT_RISK`), and communication logs.
3. **Marketing, Consent & Abuse Controls**: Duplicate campaign prevention (`POST /api/v6/crm-growth/campaigns/safe-create` returns `409 DUPLICATE_CAMPAIGN`), communication/unsubscribe preference management (`PATCH /api/v6/crm-growth/preferences/:userId`), and server-side stackable coupon validation (`marketing.routes.ts`).
