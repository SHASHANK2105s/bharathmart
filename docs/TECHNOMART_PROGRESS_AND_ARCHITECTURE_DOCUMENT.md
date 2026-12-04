# TechnoMart — Technical Architecture & Implementation Milestone Report

An exhaustive technical summary of the engineering work completed on the **TechnoMart** enterprise hybrid marketplace. TechnoMart unifies an **Amazon-grade B2C retail commerce experience** (Buy Box multi-seller engine, instant checkout, persistent cart, prime delivery guarantees, lightning deals) with an **IndiaMART-grade B2B wholesale ecosystem** (MOQ bulk pricing, broadcast RFQs, live quotation negotiation, sample request workflows, and milestone-backed digital escrow).

---

## 1. Executive System Architecture

TechnoMart is built as a cloud-native, high-throughput hybrid marketplace powering dual transactional flows:
1. **B2C Direct Retail Flow**: Instant checkout, product variant matrix, dynamic algorithmic Buy Box winner selection, multi-seller offer fulfillment, coupon engine, and same-day/express delivery tracking.
2. **B2B Wholesale Procurement Flow**: Minimum Order Quantity (MOQ) slabs, tiered volume discounts, Request for Quotation (RFQ) requirement broadcasts, counter-offer price negotiation, sample order requests, verified factory supplier audits, and escrow payment protection.

```mermaid
flowchart TD
    subgraph Clients["Client Applications"]
        WebPWA["Web Frontend (PWA / React / Vite)"]
        MobileApp["Mobile Flagship (React Native / Expo)"]
    end

    subgraph Gateway["API & Edge Layer"]
        Nginx["Edge Nginx Reverse Proxy"]
        HelmetSec["Security, CORS & Rate Limiting"]
        SEOPrerender["Dynamic OpenGraph / SEO Prerendering"]
    end

    subgraph BackendCore["Core Backend (Node.js / Express / TypeScript)"]
        AuthSvc["Auth & DPDP Privacy Engine"]
        CatalogSvc["Catalog & Buy Box Algorithm Engine"]
        CartCheckoutSvc["Persistent Cart & Multi-Speed Checkout"]
        B2BRFQSvc["RFQ Broadcast & Quote Negotiation"]
        EscrowSvc["Wholesale Digital Escrow & Disputes"]
        TrustMediaSvc["Media Filtration & Perceptual Hashing"]
    end

    subgraph DataLayer["Data & Persistence"]
        Postgres[("PostgreSQL Database (51 Prisma Migrations)")]
        RedisCache[("Redis Caching & Session Layer")]
        LocalStorage[("Secure Asset & Upload Storage")]
    end

    subgraph AIServices["AI Microservices Suite (FastAPI / Python)"]
        AICore["AI Core & Procurement Agent (Port 8300)"]
        AISearch["Semantic Search & pgvector (Port 8100)"]
        AIRec["Personalized Recommendations (Port 8001)"]
        AIProd["Catalog Intelligence & Lead Scoring (Port 8200)"]
    end

    Clients --> Gateway
    Gateway --> BackendCore
    BackendCore --> DataLayer
    BackendCore <--> AIServices
```

---

## 2. Platform Visual Showcase (Live Browser Captures)

The platform was built, compiled, and verified in real headless browser environments with the updated TechnoMart high-tech ambient video design system. Below are live browser interface captures highlighting the user experiences across key platform modules.

### 2.1 Storefront Homepage & Discovery
The desktop web experience features real-time category navigation, the updated cyber neural network header, modern aesthetic blue/purple high-tech hero video backdrop, verified supplier highlights, lightning deals countdowns, and quick RFQ submission forms.

![TechnoMart Desktop Home Interface](./screenshots/01_technomart_home_desktop.png)

---

### 2.2 Product Detail & Amazon-Style Multi-Seller "Buy Box"
The product view incorporates an algorithmic Buy Box calculation evaluating seller landed price, stock availability, fulfillment speed, and supplier trust score to award primary purchase attribution while listing competing seller offers under the updated cyber header.

![TechnoMart Product Detail with Buy Box](./screenshots/02_technomart_product_buybox.png)

---

### 2.3 IndiaMART-Grade B2B Requirement Broadcast (Post RFQ)
Enterprise buyers can broadcast structured procurement requirements specifying quantity slabs, unit measures, budget ceilings, urgency ratings, and technical spec attachments to matched suppliers.

![TechnoMart B2B Buy Requirement Broadcast](./screenshots/03_technomart_post_rfq.png)

---

### 2.4 Server-Side Persistent Shopping Cart & Prime Delivery Guarantee
The cart supports dynamic seller offer attribution, quantity steppers, volume discount calculation, item removal confirmation, and clear delivery promises.

![TechnoMart Cart & Prime Delivery Experience](./screenshots/04_technomart_cart_prime.png)

---

### 2.5 Flash Deals & Lightning Promotions Hub
A dedicated promotional portal with live countdown urgency, discount badges, and inventory progress bars.

![TechnoMart Lightning Deals Hub](./screenshots/05_technomart_deals_hub.png)

---

### 2.6 Multi-Vendor Seller Operations Dashboard
Sellers manage product inventory, monitor Buy Box win rates, review incoming B2B RFQs, issue counter-offers, and track fulfillment metrics.

![TechnoMart Seller Management Console](./screenshots/06_technomart_seller_dashboard.png)

---

### 2.7 Administrative Security & AI AutoPilot Console
Administrators oversee system health, triage customer support tickets, arbitrate escrow disputes, and monitor real-time AI media plagiarism blocks.

![TechnoMart Admin Security & AI Console](./screenshots/07_technomart_admin_portal.png)

---

### 2.8 Fully Responsive Mobile Viewport
The progressive web application seamlessly transforms for mobile viewports, featuring the updated aesthetic tech visual hero, ergonomic touch navigation layout, and optimized product grids.

![TechnoMart Mobile Viewport Experience](./screenshots/08_technomart_mobile_viewport.png)

---

## 3. Core Subsystems & Technical Work Completed

### 3.1 Backend Core Infrastructure (`backend/`)
- **Technology Stack**: Node.js, Express, TypeScript, Prisma ORM, PostgreSQL, Socket.io, Redis, ClamAV integration.
- **Database Schema Evolution**: Designed and executed **51 sequential Prisma migrations** covering:
  - Multi-tenant Users with role segregation (`BUYER`, `SELLER`, `ADMIN`, `AGENT`).
  - Store profiles, GSTIN verification, ISO certifications, and verified factory facilities.
  - Multi-variant catalog hierarchy (`Product`, `ProductVariant`, `VariantAttribute`).
  - Amazon-style multi-seller catalog mapping (`ProductOffer` model linking competing seller stock, condition, and price to a single canonical ASIN/product).
  - Server-side persistent cart (`CartItem` with foreign keys to variant and active `offerId`).
  - B2B RFQ procurement records, counter-offer rounds, and formal quote generation.
  - Digital Escrow milestones (`EscrowTransaction`, `EscrowDispute`, `DisputeMessage`).
  - B2B sample requests (`SampleRequest` tracking buyer evaluations before bulk contracts).
  - Buyer loyalty ledger (`LoyaltyTransaction`), referral code generation, and Prime memberships.
  - Digital Personal Data Protection (DPDP) Act compliance (`User.deletedAt` soft deletes and immutable `ConsentRecord` tables).

```mermaid
erDiagram
    USER ||--o{ STORE : owns
    USER ||--o{ ORDER : places
    USER ||--o{ CART_ITEM : maintains
    USER ||--o{ RFQ : submits
    PRODUCT ||--|{ PRODUCT_VARIANT : has
    PRODUCT ||--o{ PRODUCT_OFFER : listed_by_sellers
    PRODUCT_OFFER ||--o{ CART_ITEM : fulfills
    ORDER ||--|{ ESCROW_TRANSACTION : secured_by
    ESCROW_TRANSACTION ||--o{ ESCROW_DISPUTE : arbitrated_by
    USER ||--o{ CONSENT_RECORD : logs
```

---

### 3.2 Amazon Parity: Consumer Commerce Engine

#### A. Algorithmic Multi-Seller "Buy Box" Engine
- **Engine File**: [`backend/src/utils/buyBoxEngine.ts`](file:///C:/ghost/technomart/backend/src/utils/buyBoxEngine.ts)
- **Scoring Function**:
  $$\text{Score} = (W_p \cdot S_{\text{price}}) + (W_s \cdot S_{\text{stock}}) + (W_d \cdot S_{\text{delivery}}) + (W_t \cdot S_{\text{trust}})$$
  - **Landed Price (40% Weight)**: Evaluates base item price plus delivery surcharges against lowest competing offer.
  - **Stock Readiness (25% Weight)**: Disqualifies zero-stock offers; penalizes stock under safety thresholds.
  - **Delivery Speed (20% Weight)**: Awards maximum score to Same-Day and Next-Day Prime fulfillment options.
  - **Seller Trust & Rating (15% Weight)**: Incorporates verified seller status, response speed, and historical review metrics.
  - Refurbished, open-box, and used conditions receive weighted penalties to ensure new-condition priority for standard retail buyers.
- **Order & Cart Integration**: Orders record specific `offerId` attributes to guarantee direct seller payout routing and atomic inventory decrements.

#### B. Multi-Variant Matrix & Server-Side Persistent Cart
- Dynamic SKU resolution across multi-dimensional attributes (Color, Storage, Size, Industrial Grade).
- Dual-mode cart architecture: Anonymous local storage cart syncs automatically to PostgreSQL upon authentication without cart item collisions.
- Out-of-stock validation on checkout initiation.

#### C. Multi-Tier Delivery Speeds & Prime Membership
- Integrated three delivery speed tiers:
  - `STANDARD`: Free on qualifying orders.
  - `EXPRESS`: ₹99 prioritized air transit.
  - `SAME_DAY`: ₹199 localized metro courier dispatch.
- **TechnoMart Prime Hub**:
  - Annual (₹999) and Monthly (₹199) subscription models.
  - Unlocks free express delivery, 30-minute early access to lightning deals, double loyalty points accrual, and dedicated dispute mediation SLAs.

---

### 3.3 IndiaMART Parity: B2B Wholesale Engine

#### A. Request for Quotation (RFQ) Broadcast & Supplier Matching
- Structured requirement creation including technical specifications, required volume, target price, delivery pincode, and sample request flags.
- Real-time supplier matching algorithm evaluating seller category authorization, geographic proximity, and response history.

#### B. Live Multi-Round Quotation Negotiation
- Interactive price counter-offering:
  - Buyer submits requirement.
  - Seller submits official quote with unit price, freight charges, packaging fees, and validity window.
  - Buyer accepts, rejects, or counters with modified quantity and price terms.
  - Seller approves counter or provides revised commercial invoice.
- Complete state machine enforcing legal quotation lifecycles (`SUBMITTED`, `SELLER_COUNTERED`, `BUYER_COUNTERED`, `ACCEPTED`, `EXPIRED`, `SUPERSEDED`).

#### C. B2B Sample Request Workflow
- Dedicated pathway for enterprise buyers to order evaluation units before signing large purchase orders.
- Formal sample tracking through review, dispatch, evaluation feedback, and conversion to bulk commercial contracts.

#### D. Verified Factory Audits & ISO Compliance Media
- Seller storefronts showcase verified certifications (ISO 9001, CE, RoHS, MSME) with cryptographic upload verification.
- Facility media section supporting factory walkthrough video streams and automated quality badges.

---

### 3.4 Trust, Digital Escrow & Dispute Resolution Engine

#### A. Milestone-Based Digital Escrow
- **Escrow Engine**: [`backend/src/routes/escrow.routes.ts`](file:///C:/ghost/technomart/backend/src/routes/escrow.routes.ts)
- Wholesale transactions hold buyer payments securely in escrow accounts until verifiable delivery proof is confirmed.
- Automatic milestone release schedules:
  - `FUNDED`: Buyer deposits funds upon contract signing.
  - `DISPATCHED`: Seller uploads transport bill / AWB tracking number.
  - `DELIVERED`: Courier API confirms destination arrival.
  - `INSPECTION_PERIOD`: 72-hour buyer inspection window.
  - `RELEASED`: Funds disburse to seller ledger if no dispute is lodged.

#### B. Two-Tier Dispute Arbitration
- **Dispute Flow**: [`backend/src/routes/dispute.routes.ts`](file:///C:/ghost/technomart/backend/src/routes/dispute.routes.ts)
- Tier 1: Direct negotiation window between buyer and seller with photo and document evidence submission.
- Tier 2: Neutral TechnoMart administrative arbitration with ledger-level refund or partial settlement enforcement.

---

### 3.5 AI Microservices Suite (`ai-services/`)

Four independent, high-performance microservices built with Python and FastAPI:

```mermaid
flowchart LR
    NodeAPI["Node.js Backend Core"] -->|Port 8300| AICore["AI Core Orchestrator (FastAPI)"]
    NodeAPI -->|Port 8100| AISearch["Semantic Search & pgvector (FastAPI)"]
    NodeAPI -->|Port 8001| AIRec["Recommendation Engine (FastAPI)"]
    NodeAPI -->|Port 8200| AIProd["Marketplace Intelligence (FastAPI)"]

    AISearch --> pgvector[("PostgreSQL + pgvector")]
    AIRec --> LatentModel["Collaborative Filtering & Latent Vectors"]
    AIProd --> VisionModel["Perceptual Hashes & Document OCR"]
```

#### A. Perceptual Hashing & Media Plagiarism Engine
- **Implementation**: [`backend/src/utils/mediaFiltration.ts`](file:///C:/ghost/technomart/backend/src/utils/mediaFiltration.ts)
- Calculates dual 64-bit difference hashes (`dHash`), average hashes (`aHash`), and perceptual DCT hashes (`pHash`) for every uploaded image.
- Computes Hamming distance metrics across catalog registries to prevent fraudulent sellers from scraping legitimate manufacturer photos or buyer review proofs.
- Video analysis extracts temporal keyframe slices to verify authenticity.
- Backed by 17 automated unit tests.

#### B. AI Price Realism & Anomaly Detection
- **Implementation**: [`backend/src/utils/priceRealismModel.ts`](file:///C:/ghost/technomart/backend/src/utils/priceRealismModel.ts)
- Analyzes catalog listings against 38 industry benchmark price bands.
- Flags dummy pricing (₹0.01), inverted wholesale slabs (where higher quantities cost more per unit), and absurd variance outliers before public catalog indexing.

#### C. Semantic Natural Language Search & Vector Embeddings
- Deployed pgvector vector database extensions in PostgreSQL.
- Translates unstructured buyer queries (e.g., *"heavy duty 3 phase water pump for farm irrigation"*) into high-dimensional embedding vectors for instant semantic matching.

#### D. Personalized Recommendations & Lead Scoring
- Hybrid collaborative filtering and content-based recommendation service.
- Real-time B2B lead scoring evaluating buyer purchasing intent, RFQ detail depth, and historical order size to prioritize high-value leads for suppliers.

---

### 3.6 Web Frontend PWA (`frontend/`)
- **Technology Stack**: React 18, Vite, TypeScript, Tailwind CSS, Lucide Icons, React Router 6.
- **PWA Capabilities**: Service worker caching (`sw.js`), web app manifest, offline asset caching (105 precached assets), and install prompts.
- **Theme Engine**: Complete dual-mode Dark and Light themes with persistent user preference storage.
- **Code Splitting**: Route-level dynamic `lazy()` imports ensuring immediate initial paint without downloading entire dashboard bundles up front.
- **Cookie Consent**: DPDP-compliant cookie and privacy policy consent banners with explicit acceptance controls.

---

### 3.7 Mobile Flagship Application (`mobile/`)
- **Technology Stack**: React Native, Expo SDK, `@react-navigation/bottom-tabs`, Hermes JavaScript engine.
- **Amazon + IndiaMART Hybrid Bottom Navigation**:
  1. **Home**: Location pincode bar, Amazon lens search, category chips, hero banners, quick RFQ cards, and lightning deals rail.
  2. **Post RFQ**: Flagship B2B buy requirement broadcast form.
  3. **Chats**: Real-time buyer-seller messaging inbox.
  4. **Cart**: Shopping cart with live item count badge, Prime delivery promises, and Buy Box offer attribution.
  5. **You**: Amazon-style personal account hub with avatar, order tiles, Prime status, loyalty points balance, and privacy controls.
- **Feature Complete Screens**:
  - `OrderDetailScreen.js`: 4-step delivery stepper (Ordered ➔ Confirmed ➔ Dispatched ➔ Delivered), live courier AWB tracking, GST invoice sharing, and 1-click reorder.
  - `PrimeMembershipScreen.js`: Prime privilege breakdown, billing selection, and instant activation.
  - `LoyaltyRewardsScreen.js`: Points balance ledger (1 point = ₹1), discount redemption, and referral code sharing.
  - `DealsScreen.js`: Lightning deals countdown rails with claimed percentage indicators.
  - `ProductDetailScreen.js`: Buy Box selector, multi-variant selector, review media uploaders, and Q&A accordions.
- **Build Verification**: Bundled and verified under Expo export for both iOS (986 modules, 2.4MB Hermes bytecode) and Android (983 modules, 2.4MB Hermes bytecode) with zero errors.

---

### 3.8 Security, Hardening & DPDP Act 2023 Compliance
- **Digital Personal Data Protection (DPDP) Act 2023 Compliance**:
  - Implemented soft deletion workflows using `User.deletedAt` timestamps.
  - Built privacy routes (`GET /api/privacy/export` and `POST /api/privacy/delete-request`).
  - Immutable `ConsentRecord` table logging IP addresses, user agent strings, and explicit consent categories (Cookies, Marketing, Analytics, Profile Personalization).
- **Security Hardening**:
  - Configured `helmet` security middleware for strict Content Security Policy (CSP), frameguard, and referrer headers.
  - Fixed CORS wildcard fallback to restrict origins strictly to configured frontend hosts.
  - Configured `otpVerifyLimiter` to thwart brute-force authentication attacks.
  - Integrated ClamAV antivirus daemon bindings to scan catalog and spec-sheet attachments prior to disk persistence.

---

### 3.9 Testing, Quality Assurance & Verification Matrix

| Subsystem | Test Framework / Tool | Scope | Status |
| :--- | :--- | :--- | :--- |
| **Backend Core** | Vitest | Authentication, DPDP privacy, orders, coupons, RBAC | **33 Passed, 0 Failed** |
| **Media Filtration** | Vitest | Perceptual hashing, dHash, video slices, duplicate detection | **17 Passed, 0 Failed** |
| **Buy Box Engine** | Vitest | Algorithmic scoring, condition penalties, tie-breakers | **5 Passed, 0 Failed** |
| **Frontend Web** | Vitest + React Testing Library | Component rendering, state stores, PWA service worker | **5 Passed, 0 Failed** |
| **Database Migrations** | Prisma Migrate Deploy | Native PostgreSQL schema migration application | **51 Applied Cleanly** |
| **Web Production Build** | Vite Production Compiler | 2,371 modules transformed, 105 assets precached | **Zero Errors (1.45 MB bundle)** |
| **Mobile Metro Export** | Expo CLI (`npx expo export`) | iOS (986 modules) & Android (983 modules) Hermes bytecode | **Zero Errors (2.4 MB bundle)** |
| **End-to-End Smoke Test** | Native HTTP & Headless Chrome | Health checks, live Buy Box resolution, headless UI capture | **Verified Operational** |

---

## 4. Architectural Summary

TechnoMart represents an end-to-end, production-ready enterprise marketplace codebase. By uniting the consumer conversion velocity of Amazon with the wholesale negotiation and trust infrastructure of IndiaMART, the platform provides:
- Seamless retail transactions with competitive multi-seller Buy Box pricing.
- Secure, high-value wholesale transactions safeguarded by milestone-driven escrow.
- Enterprise-grade compliance with Indian data privacy statutes (DPDP Act 2023).
- Dual web and native mobile interfaces engineered for high performance and responsiveness.
