# BharathMart — Unified B2B + B2C Feature Matrix

**Date:** 2026-12-08

| Capability | B2C Retail Workflow | B2B Wholesale Workflow | Shared Underlying Core |
| :--- | :--- | :--- | :--- |
| **Identity & Onboarding** | Email/Phone OTP, Google/FB OAuth, Password, TOTP MFA, Prime | Business GSTIN KYC, `BuyerProfile`, `CompanyDepartment`/Employees, `SellerProfile` | `User`, `RefreshToken`, `UserMfaConfig`, `auth.routes.ts` |
| **Catalogue & Pricing** | `priceFixed`, `compareAtPrice`, variants, Flash Deals, Coupons, Loyalty | `MOQ`, `priceSlabs`, `locationPrices`, `NegotiatedContractPrice`, HSN/GST | `Product`, `ProductVariant`, `ProductOffer`, `b2bPricing.ts` |
| **Discovery & Buy Box** | Multi-factor Buy Box (`Price+Speed+Stock+Trust+Reliability`), FBT, Recently Viewed | Verified supplier filters, serviceRegions, specification filters, AI RFQ matching | `product.routes.ts`, `aiSearch.routes.ts`, `buyBoxEngine.ts` |
| **Purchasing & Orders** | Persistent Cart, Gift Wrap, 1-tap UPI/Razorpay/Cashfree/COD checkout | Inquiries -> Threaded Quotations (`counter`/`accept`) -> PO / Escrow / `NET_30` | `Order`, `OrderItem`, `Quotation`, `BuyerPurchaseOrder`, `order.routes.ts` |
| **Post-Purchase & Finance** | Order tracking, Shiprocket AWB, GST Invoice PDF, 14-day RMA / Replacement / Warranty | Proforma & Tax Invoice with Buyer GSTIN ITC, `GstCreditDebitNote`, TCS Sec 52 / TDS Sec 194-O | `ReturnRequest`, `WarrantyClaim`, `FinancialLedgerEntry`, `ledger.service.ts` |
