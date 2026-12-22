# BHARATHMART — MASTER FEATURE TRACKER

**Legend:** `Existing and verified` | `Existing but needs improvement` | `New and implemented` | `In progress` | `Blocked` | `Not required`

| Domain | Capability / Feature | Tracker Status | Verification Reference |
|---|---|---|---|
| **Core Identity & RBAC** | Shared JWT Auth, 22 Roles, MFA, Session Controls, Bank AES-GCM, Private KYC ACL | `Existing and verified` | `panel_rbac_parity.test.ts`, `v9_production_activation.test.ts` |
| **Unified Catalogue** | Product SKU, Brand, Origin, Dimensions, HSN/GST, Slabs, Location Pricing, MOQ | `Existing and verified` | `b2bPricing.ts`, `product.routes.ts` |
| **Unified Catalogue** | `ProductType` (`MACHINERY`, `SPARE_PART`, `BUNDLE`, etc.), `modelNumber`, `ProductRelation`, `ProductServiceAddon`, dynamic `CategoryAttribute` validation | `New and implemented` | `master_commercial_journeys.test.ts` (`/commerce/products/:id/ecosystem`) |
| **B2C Marketplace** | Multi-seller Cart, Checkout, Stock Reservation Race Lock, COD Cap, Cancel Refund + Ledger, RMA Returns/Replacement, GST PDF & Credit Notes | `Existing and verified` | `final_production_audit.test.ts`, `v7_launch_assurance.test.ts` |
| **B2C Convenience** | Saved Cart Templates (`SavedCart`) + Product Detail Ecosystem UI | `New and implemented` | `commercialExpansion.routes.ts`, `BuyerServicesTab.tsx`, `ProductDetail.tsx` |
| **B2B Procurement** | Business Profiles, Departments, Employees, Requisitions, Multi-Level Approvals, Contract Pricing, Procurement Lists & Schedules | `Existing and verified` | `b2bProcurement.routes.ts`, `v6_workflows_e2e.test.ts` |
| **B2B Extensions** | `QuotationRevision` v2 audit, Quote Landed-Cost Comparison Matrix, Supplier PO Accept/Partial Shipments/Invoice Reconcile, Dual-Verified Payment Terms | `New and implemented` | `master_commercial_journeys.test.ts` |
| **Service Engine** | Admin-Configurable `ServiceCategory` CRUD (18 defaults + custom) | `New and implemented` | `services.routes.ts`, `ServiceOpsAdminTab.tsx` |
| **Service Engine** | Unified Seller+Provider `ServiceProviderProfile`, `ServiceListing` (7 pricing models), Provider Compare | `New and implemented` | `ServiceMarketplace.tsx`, `ServiceProviderTab.tsx`, `task-1254` |
| **Service Engine** | Service Bookings, Reschedule, Cancellation Policy/Refund, Versioned `ServiceQuotation` | `New and implemented` | `master_commercial_journeys.test.ts` (Journeys C, F, K) |
| **Service Engine** | 12-State `ServiceWorkOrder` (`REQUESTED..SETTLED`, `CANCELLED`, `DISPUTED`), `TechnicianProfile` & Self-Scoped Job Console, Direct Gateway Settlement + Commission Ledger | `New and implemented` | `master_commercial_journeys.test.ts`, `ServiceProviderTab.tsx` |
| **Service Engine** | `ServiceSlaPolicy`, SLA Breach Sweep, `ServiceAmcContract`, 5-Axis `ServiceReview` | `New and implemented` | `master_commercial_journeys.test.ts`, `ServiceOpsAdminTab.tsx` |
| **Product + Service** | Unified `MarketplaceTransaction` Checkout tying Physical `Order` + Linked Installation/AMC `ServiceBooking` + `Checkout.tsx` Opt-In | `New and implemented` | `master_commercial_journeys.test.ts` (Journey D), `Checkout.tsx` |
| **Monetisation & Ads** | Buyer / Seller / `SERVICE_PROVIDER` Plan Tiers, Usage Tracking, Grace Period Cancel, Clearly Disclosed `"Sponsored Service"` Boosts | `New and implemented` | `commercialExpansion.routes.ts`, `commercial_service_ui.test.tsx` |
| **Search & Analytics** | Unified Product/Supplier/Service Intent Search (Typo Tolerance + Synonyms, Safe Fallback) & Real DB Consolidated Analytics (`GMV` + B2B + Services + SLA) | `New and implemented` | `master_commercial_journeys.test.ts`, `ServiceOpsAdminTab.tsx` |
| **Mobile App** | Unified Navigation (`38/38` screens) + `ServiceMarketplaceScreen.js` + `ServiceBookingsScreen.js` + 1,005-Module Android `.hbc` Bundle | `New and implemented` | `MOBILE_NAV_CHECK`, `task-1121` |
| **Compliance 2027** | CP (E-Commerce) Rules & 2026 Amendment (1 Jan 2027) Technical Controls + Admin Checklist (`PENDING_LEGAL_REVIEW`) | `New and implemented` | `ServiceOpsAdminTab.tsx`, [BHARATHMART_FINANCE_AND_COMPLIANCE_REPORT.md](file:///C:/samp/BHARATHMART_FINANCE_AND_COMPLIANCE_REPORT.md) |
| **Accessibility** | DOM `a11yChecks` verified `0` missing `alt`; minor icon-button `aria-label`s & heading landmarks remaining as P2 polish | `Existing but needs improvement` | `BHARATHMART_UI_RESPONSIVENESS_REPORT.md` |
| **Live External Infra** | Live Railway (`bharathmart.up.railway.app` 404), Live Razorpay/Cashfree/Shiprocket/DLT-SMS/SMTP/S3/ClamAV, Physical Android APK Device Run & External Legal Counsel Signoff | `Blocked` | [BHARATHMART_REMAINING_BLOCKERS.md](file:///C:/samp/BHARATHMART_REMAINING_BLOCKERS.md) |
| **Standalone Duplicated Apps** | Building 3 disconnected B2C / B2B / Service codebases or unapproved wallets/escrow | `Not required` | Explicitly prohibited per Sections 1, 5H, 6K |
