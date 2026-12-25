# BharathMart — Comprehensive Platform, Architecture, Integration & Verification Report

**Repository:** `https://github.com/SHASHANK2105s/bharathmart` (Local: `C:\samp`)  
**Branch & Latest Pushed Commit:** `v5-commercial-expansion` @ `b8c5e98` (`b8c5e98175b433e3325b0e2eeb44b3af815590fc`)  
**Integrated CRM Baseline:** `rishithamurthy/tp_crm` (`work/panels-2026-12` @ `684c425`)  
**Report Date:** December 24, 2026  

---

## Page 1 — Executive Project Overview & Architecture Snapshot

BharathMart is a unified multi-vendor commercial ecosystem engineered to combine three distinct transaction engines within one shared identity, pricing, payment, fulfillment, and CRM operations platform:
- **B2C Retail Marketplace:** Product discovery, variants, multi-seller cart/BuyBox, coupons, checkout, UPI/card flows, tracking, returns, and purchase-verified reviews.
- **B2B Wholesale Procurement Marketplace:** Structured RFQs, MOQ & volume slabs, location/contract pricing, multi-round quotations, enterprise purchase approvals, and purchase orders.
- **Industrial & Technical Services Marketplace:** Machine installation add-ons, site inspections, preventive maintenance, AMC contracts, technician scheduling, work orders, and milestones.
- **Technopac Internal CRM & Governance Integration:** Bidirectional enquiry bridge connecting BharathMart leads/updates directly into Technopac's 19-panel operations CRM (`crm/`).

| Platform Layer | Directory / Entrypoint | Verified Workspace Metrics |
|---|---|---|
| **PostgreSQL / Prisma Schema** | `backend/prisma/schema.prisma` | **242** relational models |
| **Backend API (Node / TypeScript)** | `backend/src/routes/*.ts` | **98** REST route modules + scheduler jobs & services |
| **Web Frontend PWA (React / Vite)** | `frontend/src/pages/*.tsx` | **48** pages (`2,474` bundled Vite modules, `dist/sw.js` `24.79 kB` / `171` precached assets) |
| **Technopac CRM Operations** | `crm/` (`server.js`, `routes/`, `services/`) | **19** panel sign-in endpoints (`config/panels.js`), **50** automation jobs, SQLite + PG export |
| **Mobile App (React Native / Expo)** | `mobile/` (`App.js`, `src/screens/*.js`) | **47** screen modules (`86` project files), Expo `~57.0.12`, RN `0.86.2` |
| **AI Sidecar Microservices** | `ai-services/` (`ai-core`, `production`, `recommendation`, `search`) | **4** containerized Python FastAPI/service apps |
| **Infrastructure & Deployment** | `render.yaml`, `docker-compose.yml` | **5** Render Blueprint services; **10** Docker Compose services (with isolated host ports) |

---

## Page 2 — Chronological Implementation Milestones (V1 → V9.1 → Performance → Integrations)

1. **V1–V2 Marketplace & B2B Foundation (`1410336` → `4a60ed7`)**
   - 11-dimension AI Listing IQ (`AICatalogQuality.tsx`), pricing & margin intelligence, multi-location inventory, sponsored ad campaigns with click-fraud guard (`ads.routes.ts`), brand storefront customizer (`SellerStorefront.tsx`), Super Admin RBAC + durable `AuditLog`, Cashfree/UPI refunds, RTO restocking, LTL/FTL freight (`freight.routes.ts`), seller financial statements (`sellerFinance.routes.ts`), and mobile V2 parity.
2. **V3–V4 Autonomous Operations & Production Cutover (`255b386` → `f81caeb`)**
   - Durable background jobs (`v3AutomationScheduler.ts`, `jobQueue.service.ts`), cron distributed locks (`cronLock.service.ts`), event outbox (`outbox.service.ts`), reconciliation (`reconciliation.routes.ts`), RBAC hardening, and panel activation.
3. **V5–V7 Commercial Expansion & Enterprise Governance (`a38da43` → `3568fe9`)**
   - Enterprise B2B procurement workflows (`b2bProcurement.routes.ts`), multi-level approvals (`teamApproval.routes.ts`), TOTP MFA + recovery codes (`securityV5.routes.ts`), DPDP privacy lifecycle & cookie consent sync (`privacy.routes.ts`, `CookieConsentBanner.tsx`), RMA/warranty (`returns.routes.ts`), SP-API developer portal (`DeveloperPortal.tsx`), and V6 enterprise governance panels (`workforceV6`, `complianceV6`, `securityRiskV6`, `devopsV6`, `logisticsV6`, `procurementAdminV6`, `integrationsV6`).
4. **Unified Hybrid Pricing, Audit Remediation & Storage Activation (`e42369f` → `695c063`)**
   - Unified pricing precedence (Negotiated Contract > Offer > Variant > Location Price > Volume Slab > Base Price), multi-factor BuyBox (`BuyBoxMultiSeller.tsx`), storefront intent bar, FBT bundle fixes, private upload RBAC + storage abstraction (`upload.routes.ts`), and mobile dependency security updates (`cac739c`).
5. **Render Blueprint & Catalog Load Performance (`5c794a3` → `3221330`)**
   - Unified Render Blueprint (`render.yaml`, `9acbe19`) using full `.onrender.com` origins + same-origin Nginx reverse proxying (`/api`, `/crm-api`, `/socket.io`).
   - Catalog speed & responsiveness (`826edea`, `3221330`): Gzip API compression, L1 in-memory + Redis catalog caching, client SWR cache (`swrCache.ts`), Workbox PWA runtime caching (`sw.ts`), Nginx micro-caching, backend catalog prewarm, 24-card pagination with `700ms` fast catalog fallback (`CategoryListing.tsx`), HTTPS image upgrade, and CSS `content-visibility`.

---

## Page 3 — Visual Identity, Tricolour Logo & Multi-Screen Backgrounds

- **BharathMart Brand Identity (`764fa65`):** Redesigned brand mark combining the Indian Tricolour shield, Ashoka Emblem crest, and 24-spoke Chakra SVG/PNG (`BharathMartLogo.tsx`, `frontend/public/brand/logo-horizontal.png`, `mobile/assets/icon.png`).
- **Modular Background Design System (`frontend/src/components/backgrounds/MarketplaceBackgrounds.tsx`):** Replaced unrelated stock backdrops with purpose-mapped industrial, commercial retail, technical services, turnkey plant, and navy auth themes (`MotionHero`, `MarketplaceHeroBackground`, `IndustrialBackground`, `CommerceBackground`, `ServicesBackground`, `AuthBackground`), supporting `prefers-reduced-motion`, dark-navy contrast overlays, and mobile `390px` viewports.

---

## Page 4 — Amazon-Style B2C Experience & 5-Criteria Rating Engine

- **Catalog & Discovery:** 320+ industrial packaging and processing machines (`seed-technopac.ts`), technical facets (Operating Speed PPM, Material Grade SS304/SS316, PLC Architecture), AI search & suggestions, comparison bar (`Compare.tsx`), coupons (`ClippableCouponChip.tsx`, `coupon.routes.ts`), and Subscribe & Save (`subscribeAndSave.routes.ts`).
- **Conversion & Post-Purchase:** Multi-seller BuyBox (`BuyBoxMultiSeller.tsx`), GST ITC toggle (`CompetitiveEdgeWorkspace.tsx`), UPI & multi-gateway checkout (`AmazonUpiSelector.tsx`), order tracking (`TrackOrder.tsx`), escrow milestones (`EscrowMilestoneTracker.tsx`), invoices, returns, and dispute workflows.
- **5-Criteria Industrial Rating System (`CriteriaStarRating.tsx`):** Buyers and service clients rate across five weighted dimensions (**Build & Material Quality**, **Value for Money**, **Packaging & Protection**, **Spec & Photo Accuracy**, **Delivery & Timeliness**) with photo/video attachments and verified purchase badges.

---

## Page 5 — IndiaMART-Style B2B Procurement, RFQs & Competitive Edge Hub

- **Supplier Discovery & Directory:** Verified supplier storefronts (`Suppliers.tsx`, `SellerStorefront.tsx`), TrustSeal & KYC verification badges, response rate telemetry (`ResponseRateBadge.tsx`), and direct manufacturer search.
- **End-to-End RFQ → Quote → PO Engine:** Buyers post technical specs & capacity targets (`PostBuyRequirement.tsx`), receive structured multi-version quotations (`SharedQuotationPage.tsx`, `AIQuoteComparison.tsx`), negotiate terms, run company approval ladders (`b2bProcurement.routes.ts`), and convert accepted quotes into Purchase Orders.
- **Competitive Edge Workspace (`CompetitiveEdgeWorkspace.tsx`):** Reverse auctions, Factory Spares & Line BOM parser (`1`-click Cart + Auto-RFQ splitter), B2B credit line ledger preview, Video FAT → Escrow flow, and AI Total Cost of Ownership (TCO) analyzer.

---

## Page 6 — Services Marketplace, Future Lab & Machinery Catalog

- **Service Marketplace Engine (`ServiceMarketplace.tsx`, `BookService.tsx`, `serviceScheduling.ts`):** Separate commercial workflow from physical goods — installation, maintenance, calibration, breakdown support, site inspections, technician scheduling, work orders, milestones, and warranty claims.
- **Next-Gen Commerce Lab (`FutureCapabilitiesWorkspace.tsx`, `futureUpdates.routes.ts`):** Scope-3 Shipment Carbon & CBAM Estimator, MSME Cluster Group Buys, QR Digital Asset Passports, ONDC Beckn v1.2 Gateway hooks, and Export Incoterms FX Landed Cost calculator.
- **Master Industrial Catalog:** 320+ seeded Technopac Coimbatore machinery lines (Blenders, Dryers, Sigma Mixers, Automatic Strapping, Shrink Tunnels, Batch Coders, VFFS Auger Fillers, Conveyor Lines) backed by local high-res photography in `frontend/public/media/`.

---

## Page 7 — Multi-Panel Ecosystem, Mobile App & AI Microservices

- **Role & Enterprise Portals (`frontend/src/pages/`):** Dedicated workspaces for Buyer (`BuyerDashboard.tsx`), Seller (`SellerDashboard.tsx`), Service Agent (`AgentDashboard.tsx`), Admin (`AdminPanel.tsx`), Enterprise Client (`ClientPanel.tsx`), Supplier (`SupplierPanel.tsx`), Distributor (`DistributorPortal.tsx`), Service Ops (`ServicePanel.tsx`), Affiliate (`AffiliatePortal.tsx`), Delivery Partner (`DeliveryPortal.tsx`), Developer Portal (`DeveloperPortal.tsx`), and FAT (`FatPortal.tsx`).
- **Technopac Operations CRM (`crm/` — 19 Panels):** `superadmin`, `itadmin`, `management`, `statehead`, `branchhead`, `salesmanager`, `salesengineer`, `salesopportunity`, `insidesales`, `servicemanager`, `serviceengineer`, `support`, `amccoordinator`, `production`, `purchase`, `accounts`, `marketing`, `hradmin`, `dealer`.
- **Mobile Application (`mobile/`):** Built with Expo `~57.0.12` and React Native `0.86.2`, spanning **47** screen modules (`mobile/src/screens/*.js`), offline request queueing (`offlineQueue.js`), Socket.IO real-time messaging (`socket.js`), push notifications (`push.js`), zoomable image viewer (`ZoomableImageViewer.js`), GST toggle (`BusinessGstContext.js`), and multi-language i18n (`i18n.js`), plus `/app-download` web showcase.
- **Python AI Sidecars (`ai-services/`):** Modular `ai-core`, `production`, `recommendation`, and `search` containers with graceful Node fallbacks when offline.

---

## Page 8 — BharathMart ↔ Technopac CRM Integration (`ab48545` / `684c425`)

- **CRM Upstream Sync (`rishithamurthy/tp_crm` `work/panels-2026-12` @ `684c425`):** Pulled colleague's Inside Sales 2.07 Batches A–D, Dealer 2.18, unified `integration-health.js`, and 18-panel smoke fixes cleanly while preserving BharathMart's `Dockerfile`, `.dockerignore`, and `export-sqlite-to-postgres.js`.
- **Enquiry Delivery & Idempotency:**
  - `syncInquiryToCrm()` (`backend/src/utils/crmBridge.ts`) and `/api/crm-bridge/enquiries/poll` (`crmBridge.routes.ts`) send `source: "Bharat Mart"`, `enquiry_id`, optional `seller_id`, and `seller_email` — **omitting** `external_lead_id`, `lead_id`, or `id` so CRM deterministically scopes every enquiry to `bharatmart:<seller_id|default>:<enquiry_id>`.
  - CRM (`crm/routes/webhook.js`) requires `BHARAT_MART_ALLOWED_SELLER_IDS` / `BHARAT_MART_ALLOWED_SELLER_EMAILS` (`503` + `enquiry_capture_failures` queue if unset; `403` if unapproved), preserves receive-time `created_at` with provider time recorded in notes, and appends detail-hashed `(ref <hash>)` notes for `UPDATED` and `CANCELLED` events.
- **Security, Signatures & Resilience:**
  - Fresh Unix timestamp (`X-BharatMart-Timestamp`) and HMAC-SHA256 (`X-BharatMart-Signature: sha256=<hex>` over `${timestamp}.${rawBody}`) on every initial send, retry, and dead-letter replay, with `LEAD_WEBHOOK_PREVIOUS_SECRET` key rotation support.
  - Strict response handling: `401` (stop, `[CRM-ALERT]`, status `REJECTED`, no retry), `403` (stop, `[CRM-FLAG] SELLER_NOT_ALLOWLISTED`, status `REJECTED`), `400` (`DEAD_LETTER` without retry), `503`/`5xx`/`408`/`429` (exponential backoff + 5-min `v3_crm_dead_letter_replay`), PII-free webhook telemetry on `PROCESSED`/`REJECTED`, production `https://` URL enforcement, and automatic `is_test: true` tagging for `[TEST]` website enquiries.

---

## Page 9 — OTP Authentication Repair, Render Blueprint & Docker Topology

- **OTP Bugs Diagnosed & Fixed (`b8c5e98`):**
  - Live Render probe on `/api/auth/otp/request` revealed `{"delivered":false,"provider":"unconfigured","channel":"console"}` because `render.yaml` defaulted `EMAIL_PROVIDER=console` while `Login.tsx` ignored `otpDelivered` and falsely displayed a green *"Verification Code Dispatched"* banner.
  - Fixed `emailAdapter.ts` (`getEmailProvider()`) to auto-upgrade from `"console"` when `RESEND_API_KEY`, `SENDGRID_API_KEY`, or `SMTP_USER`+`SMTP_PASS` exist; updated `auth.routes.ts` to return `HTTP 503 OTP_DELIVERY_UNAVAILABLE` in production when delivery fails; mirrored alias/lockout helpers to Redis in `otp.ts`; repaired `Login.tsx` & `PostBuyRequirement.tsx` honest status cards, `?portal=seller` → `"supplier"` routing, TOTP `mfaRequired` handling, and new-user Terms/Role capture.
- **Render Blueprint (`render.yaml` — Singapore region):** 5 managed services (`bharathmart-db` Postgres 16, `bharathmart-redis`, `bharathmart-crm`, `bharathmart-backend`, `bharathmart-frontend`).
- **Docker Compose Local Port Isolation (`docker-compose.yml`):** Offset host ports prevent local service collisions (`postgres` `15432->5432`, `redis` `16379->6379`, `backend` `14000->4000`, `frontend` `18080->80` & Vite dev `15173->5173`, internal `clamav:3310` & 4 AI containers).

---

## Page 10 — Verified Test Matrix & Production Cutover Checklist

### Complete Dec 24, 2026 Test Evidence
| Suite / Target | Scope Covered | Result |
|---|---|---|
| **Backend OTP (`otp.test.ts`, `authIdentifyAndOtp.test.ts`)** | `EMAIL_PROVIDER` auto-upgrade, production `503` vs mocked Resend `200`, phone/email normalization, single-use & TTL | **2/2 files, 20/20 passed** |
| **Backend CRM Bridge (`crm_bridge.test.ts`)** | State/PIN mapping, `401`/`403`/`400`/`503` classification, `[TEST]` auto-tag, PII-free logs, HTTPS guard, polling/replay | **tsc exit 0; 6/6 passed** |
| **Frontend PWA (`tsc`, Vitest, Vite Build)** | Search/catalog performance, 5-criteria rating, coupons, Competitive Edge, Future Lab, DevOps/Compliance panels, SW | **15/15 files (61/61 tests); build clean** |
| **CRM Review & CI (`684c425`)** | `bharatmart-merge-review-verification.js` + `npm run test:ci` | **12/12** & **65/65 passed** |
| **CRM Control Centre, Jobs & Chrome UI (`684c425`)** | `inside-sales-batch-d-verification.js`, `automation-completion-verification.js`, `inside-sales-batch-d-browser.test.js` | **49/49**, **24/24**, **20/20 passed** |
| **Isolated Sender -> Local CRM E2E** | Compiled `syncInquiryToCrm` -> isolated temp `crm/server.js` (`seller_id` + `seller_email` dedupe, `UPDATED`, `CANCELLED`, `403`, health `verified`) | **7/7 passed** |
| **Live Render Demo Matrix (Tests 1–9)** | `POST https://technopac-crm-demo.onrender.com/api/leads/webhook` from `b8c5e98` using fictional `[TEST]` data (`ENQ-0001`) | **9/9 matched expected behavior** (`201`, `200` dup, `200` upd, `200` repeat, `200` cancel, `401` secret, `401` sig, `403` seller, `400` contact) |

### Remaining Manual Cutover Steps
1. **Deploy `b8c5e98` to Render** (`bharathmart-backend` & `bharathmart-frontend`) and configure `RESEND_API_KEY` + `RESEND_FROM_EMAIL` (or `SMTP_*` / SMS keys) in `bharathmart-backend` Environment for live OTP delivery.
2. **Execute Test 10 (Live Website Form -> Technopac Demo CRM):** Temporarily point `bharathmart-backend`'s `CRM_BASE_URL` to `https://technopac-crm-demo.onrender.com` with the demo secret, align an active seller listing under `shashankbsshashank@gmail.com` (seeded `cmxzp2k23000y2m2pd7cl6yy5` currently uses `technopac@technomart.in`), and submit one `[TEST]` buyer enquiry through the UI.
3. **Production Go-Live Hardening:** Rotate the demo `LEAD_WEBHOOK_SECRET`, delete temporary laptop secret files, and provision a Technopac-owned CRM server with persistent storage and a separate 32+ char production secret + live `seller_id` allowlist.
