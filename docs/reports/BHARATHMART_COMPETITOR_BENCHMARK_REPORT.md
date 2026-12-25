# BHARATHMART — COMPETITOR BENCHMARK REPORT (AMAZON + INDIAMART + SERVICES)

**Benchmark Date:** 2026-12-23  
**Platform Audited:** BharathMart (`C:\samp` & `https://bharathmart-frontend.onrender.com/`)

---

## 1. Strategic Positioning

BharathMart combines three distinct commercial models into one shared account and catalog database:
1. **Amazon-style B2C Retail Engine** (fixed price, Buy Box multi-seller offers, cart reservation, coupons, Prime-style `BuyerMembership`, 5-criteria reviews, Q&A, RMA returns, warranty, invoices).
2. **IndiaMART-style B2B & Enterprise Procurement Engine** (factory/OEM directory, TrustSeal badges, MOQ & volume slabs, location/contract pricing, structured RFQ, multi-version quotations, supplier 9-stage CRM + pay-per-lead credits, company departments/approvers, multi-level POs, TradeKhata, Reverse Auctions, BOM CSV importer, ONDC/ESG).
3. **Industrial & Commercial Services Marketplace** (18 categories, fixed/hourly/visit/milestone/quote pricing, booking + reschedule/cancel, itemized quotes + revisions, 12-state work orders, technicians, AMCs, linked product-plus-installation checkout).

---

## 2. Benchmark Scorecard

| Domain | Benchmark Leader | BharathMart Parity Status | Where BharathMart Leads | Where Gaps Remain |
|---|---|---|---|---|
| **B2C Discovery & Product Page** | Amazon India | **~85% Complete** | Technical industrial facets, GST ITC calculator toggle (`Business GST Mode`), Buy Box offer table with `BharathAssure`, LTL Freight Estimator, 5-criteria star breakdown | Price-drop alert opt-in UI, YouTube embed handling in `ProductDetail`, B2C datasheet download visibility, generic `Compare.tsx` spec matrix, live B2C catalog population |
| **B2C Checkout & Post-Order** | Amazon India | **~90% Complete** | Multi-seller `checkoutGroupId` splitting, atomic UPI UTR 409 anti-replay, `GstCreditDebitNote`, GST Tax Invoice PDF, linked `MarketplaceTransaction` | Standard `POST /orders/checkout` `requestInstallation` not spawning `ServiceBooking`, `unified-checkout` blocking `ONLINE` outside mock, bundle stock/price math, mobile RMA/warranty parity |
| **B2B Lead & RFQ Workflow** | IndiaMART | **~92% Complete** | AI Procurement Copilot, structured specs + CAD/PDF upload, 9-stage supplier CRM synced bidirectionally with 19-panel CRM, verified GSTIN / TrustSeal / Exporter badges, Reverse Auctions | Multi-supplier side-by-side comparison on `/suppliers`, quotation line-item counter UI & `addressId`/UPI on quote-to-order |
| **Enterprise Procurement** | Amazon Business | **~88% Complete** | Company departments, role-scoped members, multi-level `ProcurementApprovalStep`, contract pricing, `PurchaseOrderShipment` & invoice reconciliation | Frontend UI for PO revision editing, buyer GRN confirmation, multi-level approval rules, automated recurring PO scheduler cron, and Mobile procurement screens |
| **Services & Field Operations** | Urban Company + Industrial OEM AMC | **~75% Complete** | Unified seller+provider account, 12-state ledger-backed `ServiceWorkOrder`, 5-criteria `ServiceReview`, AMC contracts, Admin SLA breach sweep | Technician availability calendar checks, itemized quote builder & before/after photo upload UIs on Web, Gateway payment on work-order/AMC pay, Mobile Technician Field App |
| **Seller Growth & Developer Ecosystem** | Amazon Seller Central + IndiaMART Paid Plans | **~90% Complete** | Account Health Rating (AHR) appeals, TradeKhata, SP-API scoped keys + webhook delivery logs, CPC ad click-fraud protection, AI AutoFill, Brand Registry | Gateway checkout for `CommercialPlanConfig` & `SponsoredServiceBoost`, impression/click tracking on boosted services, Mobile single-product CRUD & store analytics |

---

## 3. Priority Recommendation

Do **NOT** rebuild existing engines. Closing the **13 verified P0–P2 wiring/parity gaps** identified in `BHARATHMART_FEATURE_GAP_MATRIX.md` brings BharathMart to full commercial cohesion across Web, Backend, and Mobile while leaving only real-world external vendor activations (live Razorpay/Cashfree keys, Shiprocket/Delhivery token, SES/Twilio keys, ClamAV daemon, CA/legal DPDP signoff) cleanly gated behind environment configuration.
