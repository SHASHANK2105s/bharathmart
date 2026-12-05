# BharathMart V4 — Production Panel Readiness Matrix (Updated Post-Fix)

**Repository:** `C:\samp`  
**Audit & Verification Date:** 2026-12-05  
**Base Checkpoint:** `255b386` · **Branch:** `v4-production-readiness`

---

## Classification Legend
- **COMPLETE**: Implemented end-to-end, backed by persistent database storage, RBAC enforced, and verified.
- **INCOMPLETE**: Core workflow verified, with minor UX enhancements (pagination/filter/export refinements) remaining.
- **BROKEN**: Failing due to schema/RBAC/path bug. *(All blocking baseline `BROKEN` bugs fixed in V4.)*
- **MOCKED**: Displays simulated/hardcoded data instead of real backend functionality. *(Orphaned mocked dashboard removed and fake fallbacks eliminated in V4.)*
- **BLOCKED**: Safely wired in code with fail-closed production guards, awaiting external live/sandbox credentials, sidecars, or native EAS mobile build.

---

## Post-Fix Target Panel Summary

| Target Panel | Baseline -> Post-Fix Status | Summary of V4 Remediations & External Dependencies |
|---|---|---|
| **1. Super Admin Panel** | BROKEN -> **COMPLETE** (local/dev verified) | Locked `PATCH /admin/users/:id/role`, `PATCH /admin/v2/sellers/:id/commission`, `POST /admin/system/maintenance`, `POST /admin/auto-pilot/toggle`, and backup/restore triggers strictly to `SUPER_ADMIN`; fixed `SUPER_ADMIN` `403` on Returns, Disputes `/:id`, and GST Invoices; hid `SystemOps` & `BackupsExportsCost` tabs from non-Super Admins. |
| **2. Admin Panel** | INCOMPLETE -> **COMPLETE** (with non-critical UX notes) | Fixed Express route mounting order in `backend/src/index.ts` so `/api/admin/v2` and `/api/admin/v3/*` aren't intercepted by v1 `adminRoutes`; fixed `AdminLayout` role badge (`Operations Admin` vs `Super Admin` vs `Finance Admin`), responsive mobile/tablet slide-out drawer, wired Bell alert navigation, `loadStats` error retry banner, removed mocked `AIPersonalizationDashboard.tsx`, added KYC Reject button in `SellersTab`, dynamic `{days}-Day GMV` labels in `AnalyticsTab`. |
| **3. Seller Panel** | BROKEN -> **COMPLETE** *(Shiprocket external shipping **BLOCKED** without creds)* | Fixed Razorpay `SubscriptionTab.tsx` paise conversion (`amount * 100`); added `pickupToken` compatibility in `shipping.routes.ts`; added `bannerPromoText` schema & input in `seller.routes.ts` & `BrandStoreTab.tsx`; removed fake non-persisting B2B/B2C toggle in `ProductManager.tsx`; added UPI Reject Proof button in `SellerDashboard.tsx`; fixed CSV filename (`bharathmart_catalog_template.csv`); responsive drawer + wired Bell in `SellerLayout.tsx`; added error handling in `ApiKeysTab.tsx`. |
| **4. Buyer Panel** | BROKEN -> **COMPLETE** *(Razorpay/Cashfree live gateways **BLOCKED** without creds)* | Fixed `BuyerAssistantTab.tsx` Quick Reorder/Add by fetching `Product` object before `cartStore.add`; wired `QuotationThreadList.tsx` online `requiresAction` Razorpay flow; added `/api/uploads/requirement-doc` and `agreedToTerms: true` + removed hardcoded `"123456"` in `PostBuyRequirement.tsx`; removed fake `TECHNOPAC_PRODUCTS` fallback from `ProductDetail.tsx` & `SearchResults.tsx`; persisted `BookService.tsx` via `POST /api/portal/service/ticket/create`; fixed `Checkout.tsx` error handling. |
| **5. Customer Support Panel** | INCOMPLETE -> **COMPLETE** | Added staff assignment selector, category/search filters, inline errors, and KB content viewer in `SupportTicketsTab.tsx`; added expandable KB article reader & error banner in `SupportTab.tsx`; aligned `SupportTicket` TS types (`userId`/`authorId`/`message`) and upgraded `SupportPage.tsx` with all 11 categories, priority, reopen, CSAT, and KB errors. |
| **6. Finance & Reconciliation Panel** | BROKEN -> **COMPLETE** *(Live payouts/gateways **BLOCKED** without provider creds)* | Fixed critical `index.ts` route-mount bug that had caused `403` for `FINANCE_ADMIN` on `/api/admin/v3/reconciliation/*` & `/team/*`; added `NEFT/IMPS UTR` input + inline error handling in `FinanceSummaryTab.tsx`; fixed `TeamAndApprovalsTab.tsx` so `FINANCE_ADMIN` doesn't see `ADMIN`-only employee creation; verified `SUPER_ADMIN` tax invoice access. |
| **7. Operations Command Center** | INCOMPLETE -> **COMPLETE** | Fixed `/admin?tab=costOps` -> `/admin?tab=backupsExportsCost` drill-down path (`costOps.routes.ts`); verified KPIs, OpsAlert assign/acknowledge/resolve, workflows, durable jobs/DLQ, outbox, and integration health probes end-to-end (`36.8ms` P50). |
| **8. Mobile Application** | BROKEN -> **INCOMPLETE / READY WITH LIMITATIONS** *(Native Android/iOS build **BLOCKED** offline)* | Fixed `'123456'` fallback in `LoginScreen.js`; fixed `{ gstNo }` & `{ tier: 'PRIME' }` & `res.balance` mismatches; fixed `BuyerAssistantScreen.js` & `MobileBuyBox.js` `addToCart` calls; fixed `MobileInquiryModal.js` OTP + `sendInquiry`; fixed `OrderDetailScreen.js` timeline & `variantLabel`; fixed `ProductDetailScreen.js` `priceFixed` & removed fake fallback; wired `BookServiceScreen.js` to `/api/portal/service/ticket/create` and `LegalSafetyScreen.js` to `Privacy`; fixed `TurnkeyLineScreen.js` React Native `backgroundColor` styles; passed `56/56` JSX static parse checks and offlineQueue unit test. Native `eas build` & device verification remain unexecuted offline. |
