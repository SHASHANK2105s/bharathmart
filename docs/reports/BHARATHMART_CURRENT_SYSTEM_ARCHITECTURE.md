# BHARATHMART — CURRENT SYSTEM ARCHITECTURE

**Audit Date:** 2026-12-23  
**Repository:** `C:\samp` (`SHASHANK2105s/bharathmart`, branch `v5-commercial-expansion`)  
**Live Deployment URLs:**  
- Frontend: `https://bharathmart-frontend.onrender.com/`  
- Backend & API Proxy: `https://bharathmart-backend.onrender.com` (`/api/...` proxied by Nginx)  
- CRM Microservice: `https://bharathmart-crm.onrender.com` (`/crm-api/...` proxied by Nginx)

---

## 1. High-Level Unified Architecture

BharathMart operates as **one unified marketplace** sharing a single user/authentication system, seller/buyer identity profiles, product & service catalog database, payment/ledger engine, notification dispatch, and admin governance:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ CLIENT SURFACES                                                             │
│ • Web SPA (frontend/, React 18 + Vite + Tailwind + Zustand + Recharts)      │
│ • Mobile App (mobile/, Expo ~57 / React Native, 67 source files, 51 screens)│
└───────────────┬─────────────────────────────────────────┬───────────────────┘
                │ HTTPS / REST + Socket.IO (/api)         │ CRM Bridge
┌───────────────▼─────────────────────────────────────────▼───────────────────┐
│ CORE MARKETPLACE BACKEND (backend/, Express + TypeScript + Zod)             │
│ • 98 Route Modules (Auth, Catalog, B2C Checkout, B2B Procurement, Services, │
│   Returns/RMA, Escrow, Ads, Affiliates, Delivery Fleet, V3-V9 Ops/Security) │
│ • Background Schedulers (v3AutomationScheduler, boostExpiry,                │
│   subscribeAndSaveBilling) & Socket.IO real-time chat/auctions              │
├───────────────┬──────────────────────┬──────────────────┬───────────────────┤
│ PostgreSQL 16 │ Redis (optional cache│ Python AI Mesh   │ Technopac CRM     │
│ Prisma ORM    │ & rate-limit store)  │ (ai-services/)   │ (crm/, SQLite/    │
│ 242 Models    │                      │ 4 FastAPI apps   │ Express 19 panels)│
│ 46 Enums      │                      │ 8000/8100/8200/  │ Webhook-synced    │
└───────────────┴──────────────────────┴─8300─────────────┴───────────────────┘
```

---

## 2. Database & Domain Layer (`backend/prisma/schema.prisma`)

- **Size:** 6,329 lines — **242 models**, **46 enums**.
- **Shared Identity & Access (`User`, `SellerProfile`, `BuyerProfile`, `AgentProfile`, `TechnicianProfile`):**
  - `Role` enum supports 24 roles (`BUYER`, `SELLER`, `AGENT`, `ADMIN`, `FINANCE_ADMIN`, `SUPER_ADMIN`, `MARKETING_MANAGER`, `DEVOPS_ENGINEER`, `SECURITY_OFFICER`, `COMPLIANCE_OFFICER`, `CATALOGUE_MANAGER`, `CUSTOMER_SUCCESS_MANAGER`, `LOGISTICS_MANAGER`, `WAREHOUSE_MANAGER`, `PROCUREMENT_MANAGER`, `INTEGRATION_MANAGER`, `FINANCE_OFFICER`, `SUPPORT_AGENT`, `CLIENT`, `ENGINEER`, `SUPPLIER`, `DISTRIBUTOR`, `AFFILIATE`, `DELIVERY_PARTNER`).
  - A `SELLER` account can enable `isServiceProvider` / `ServiceProviderProfile` to offer both physical products and services under one credential.
  - A `BUYER` account holds both personal retail shopping state (`Cart`, `WishlistItem`, `Address`, `Order`) and B2B company procurement context (`BuyerProfile`, `CompanyDepartment`, `CompanyMember`).
- **Three Unified Transaction Lifecycles:**
  1. **Physical Product Orders (`Order`, `OrderItem`, `OrderShipment`):** Multi-seller cart splitting (`checkoutGroupId`), inventory reservations (`CartInventoryReservation`), GST invoice snapshots (`hsnCode`, `gstRatePercent`), returns (`ReturnRequest`), `GstCreditDebitNote`, and `WarrantyRegistration`/`WarrantyClaim`.
  2. **B2B Procurement (`Inquiry`, `BuyRequirement`, `Quotation`, `QuotationRevision`, `PurchaseRequisition`, `BuyerPurchaseOrder`, `PurchaseOrderShipment`, `NegotiatedContractPrice`, `ReverseAuction`):** Supports MOQ validation, tiered `priceSlabs`, location pricing, multi-level `ProcurementApprovalStep`, supplier CRM `SellerLeadStatus`, partial PO shipments, and business payment terms.
  3. **Services Marketplace (`ServiceCategory`, `ServiceListing`, `ProductServiceAddon`, `ServiceBooking`, `ServiceQuotation`, `ServiceWorkOrder`, `TechnicianProfile`, `ServiceAmcContract`, `ServiceReview`, `ServiceSlaPolicy`):** Linked back to product purchases through `MarketplaceTransaction` and `ServiceBooking.linkedOrderId`.

---

## 3. Backend Route & Service Modules (`backend/src/routes/`)

- **98 route modules** mounted in `backend/src/index.ts`.
- **Financial & Integrity Controls:**
  - Integer paise math (`utils/money.ts`), double-entry immutable ledger (`services/ledger.service.ts`), atomic UPI UTR replay prevention (`order.routes.ts`), AES-256-GCM encryption for payout bank/PAN details (`utils/encryption.ts`), idempotency keys (`WebhookEventLog`), and Separation-of-Duties approvals (`teamApproval.routes.ts`).
- **AI Microservices (`ai-services/`):**
  - `recommendation` (8000), `search` (8100), `production` (8200), `ai-core` (8300). All have TypeScript fallbacks inside `backend/src/routes/` so core marketplace flows operate without crashing when Python sidecars are absent.
- **External Integrations (Adapter Pattern):**
  - Payments: Razorpay / Cashfree / UPI Direct (`paymentProviderFactory.ts`, `paymentAdapter.ts`).
  - Logistics: Shiprocket (`shiprocket.service.ts`, `shippingAdapter.ts`).
  - KYB/KYC: AppyFlow GSTIN (`gstinAdapter.ts`), Exotel call masking (`callMaskingAdapter.ts`), ClamAV `clamd` (`malwareScan.ts`), AWS S3 private uploads (`upload.routes.ts`), Nodemailer/Twilio (`notify.ts`).

---

## 4. Frontend & Mobile Architecture

- **Web Frontend (`frontend/src/`):**
  - Shared `Header.tsx` (Tricolour Ashoka + Chakra logo, scoped search + `SearchAutocomplete.tsx`, `Categories` Mega Menu, `Solutions & Portals` dropdown, Business GST Mode toggle, theme switcher).
  - Route code splitting via `React.lazy` in `App.tsx`, Tailwind utility tokens + `components/ui.tsx` card/header primitives, and local catalog acceleration (`Home.tsx` 60s snapshot cache + backend prewarm + compressed public media).
- **Mobile (`mobile/src/`):**
  - `AppNavigator.js`, `AuthContext.js`, `ThemeContext.js`, `CartContext.js`, `api/client.js`, `utils/offlineQueue.js`, plus 51 screens covering B2C shopping, B2B RFQs, Buyer Orders, Service Bookings, Seller Hub & Operations, Client OEE/IoT, CRM Leads, Admin Ops, and Privacy.
- **CRM (`crm/`):**
  - Separate Express/SQLite operations hub (19 panels: Leads, Enquiries, Service Complaints, Installations, AMC, Dealers, Quotation Builder, SLA Reports) synchronized bidirectionally with BharathMart backend via `crmBridge.routes.ts`.
