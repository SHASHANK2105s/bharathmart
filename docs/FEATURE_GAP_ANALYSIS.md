# BHARATHMART — FEATURE GAP ANALYSIS

**Repository:** `C:\samp`  
**Audit Date:** 2026-12-03  
**Purpose:** Exhaustive trace of UI <-> Backend <-> Database functional mismatches, mocked/stubbed workflows, missing enterprise features, Buy Box / B2B RFQ-to-Order gaps, Mobile parity deficits, AI grounding gaps, and UX/SEO/i18n gaps.

---

## 1. Exact API Contract Mismatches & Runtime Defects `[F]`

| # | Area | Frontend / Mobile Location | Backend Location | Exact Defect |
|---|---|---|---|---|
| 1 | **Admin AI AutoPilot** | `frontend/src/components/admin/AIAutoPilotTab.tsx:66-114` | `backend/src/routes/admin.routes.ts:119,162,222` + `aiAdminAutomationModel.ts` | Calls 6 non-existent routes (`/admin/auto-pilot/status`, `/toggle`, `/sweep`, `/admin/{sellers,agents,products}/auto-audit`) -> 404 every 10s. Reads `/admin/media-violations` expecting array when API returns `{ events }`; backend also registers `GET /media-violations` twice. |
| 2 | **Finance Admin Returns** | `frontend/src/pages/AdminPanel.tsx:84,183` + `ReturnsRefundsTab.tsx` | `backend/src/routes/returns.routes.ts:107-245` | `AdminPanel` grants `FINANCE_ADMIN` access to Returns & Refunds, but every route in `returns.routes.ts` restricts to `requireRole("SELLER", "ADMIN")` -> **all requests fail with 403**. |
| 3 | **Admin Analytics Crash** | `frontend/src/components/admin/AnalyticsTab.tsx:45-58` | `admin.routes.ts:306-519` | `useMemo` (`L50-58`) is invoked *after* `if (!stats) return` (`L45-47`), violating React Rules of Hooks. Also `/admin/stats` re-runs on every sidebar tab click. |
| 4 | **Seller UPI Approval** | `frontend/src/pages/SellerDashboard.tsx:1068,1088` | `backend/src/routes/order.routes.ts:1060` | `POST /orders/:id/verify-upi` compares `order.sellerId !== req.user!.id` (`SellerProfile.id !== User.id`) without loading `SellerProfile` -> **sellers always get 403**. Frontend also checks `order.paymentMethod === "UPI_DIRECT"` consistently only for `UPI_DIRECT`. |
| 5 | **Seller Live Track & Print Label** | `frontend/src/pages/SellerDashboard.tsx:423-438` | `shipping.routes.ts:218,359`, `shiprocket.service.ts:370` | `Live Track` reads `res.data?.activities` instead of `res.data?.scans` (empty checkpoints). `Print Label` expects JSON `{ labelUrl }` without `{ responseType: "blob" }`, failing on self-ship PDF stream. |
| 6 | **Seller Product 5 Dropped Fields** | `frontend/src/pages/SellerDashboard.tsx:610-614` | `backend/src/routes/product.routes.ts:347-388` | Sends `videoUrl`, `weightKg`, `lengthCm`, `widthCm`, `heightCm`, but `productSchema` omits all 5 so Zod strips them before saving to Prisma. |
| 7 | **Seller Quick Contact vs Call Click** | `frontend/src/pages/SellerDashboard.tsx:300-333` | `seller.routes.ts:83-100`, `analytics.routes.ts:56-61` | Quick Contact sends stripped `contactPhone` and saves `SellerProfile.whatsappNumber`, while `POST /analytics/call-click` checks `seller.user.phone` -> Call Seller fails 404. |
| 8 | **SupportPage & Admin SupportTab** | `frontend/src/pages/SupportPage.tsx:41,57,69,144` & `admin/SupportTab.tsx:34-50` | `backend/src/routes/support.routes.ts:17-142` | `SupportPage` omits `category` (`400`), calls `/support/:id/messages` with `{ body }` instead of `/support/:id/reply` with `{ message }` (`404`), and calls nonexistent `/support/:id/close`. Working `components/SupportTab.tsx` is orphaned (`0` imports). |
| 9 | **Signup Page Broken** | `frontend/src/pages/Signup.tsx:122-133` | `backend/src/routes/auth.routes.ts:176-178, 204` | Omits `agreedToTerms: true` -> **every web signup fails with HTTP 400**. Also ignores `?ref=` query param (breaking `LoyaltyTab` referral URLs) and omits canonical role/B2C choices. |
| 10 | **CartStore Drops `offerId` & Multi-Variant Checkout Fails** | `frontend/src/store/cartStore.ts:225,281,303,350-353` | `cart.routes.ts:53,147,198-209`, `order.routes.ts:287,303,314-363,1505-1516` | `cartStore` omits `offerId` on update/save/move/merge. `CartItem` `@@unique([cartId, productId, variantId])` ignores `offerId`. Checkout checks `products.length !== items.length` (fails 2 variants of same product) and never verifies `offer.productId === item.productId`. Order cancel double-restocks `product.stock` + `productVariant.stock` and ignores `offerId`. |
| 11 | **Checkout Installation Options Ignored** | `frontend/src/pages/Checkout.tsx:340-341` | `backend/src/routes/order.routes.ts:104-105, 243` | Schema parses `requestInstallation`/`installationDate` on checkout, then handler drops them without saving to `Order`. |
| 12 | **Quotation Auto-Reject SQL NULL Bug** | `backend/src/routes/quotation.routes.ts:65-72` | `schema.prisma` | `threadRootId: { not: rootId }` excludes SQL `NULL` rows, leaving other initial quotes `SENT`/`COUNTERED` when a quote is accepted. |
| 13 | **AgentDashboard Route Hijacked** | `frontend/src/App.tsx:177` | `frontend/src/pages/AgentDashboard.tsx` | `/dashboard/agent` renders `<ServicePanel />` instead of `<AgentDashboard />`. Meanwhile `ServicePanel` mocks PM schedule / IoT / spares. |
| 14 | **Role Leakage in BuyerDashboard** | `frontend/src/pages/BuyerDashboard.tsx:157-159, 367-439` | Frontend routing | Mounts Seller `ProductManager` inside BuyerDashboard and defaults to `"products"` for `SELLER` users. |
| 15 | **Payment Factory Breaks Razorpay** | `backend/src/modules/payments/paymentProviderFactory.ts:39-41` | `payment.routes.ts` | Returns `MockPaymentProvider` whenever `PAYMENT_PROVIDER !== "cashfree"` (even `"razorpay"`). `order.routes.ts` also never writes `Payment` rows for Razorpay/COD/UPI_DIRECT. |
| 16 | **Finance Invoice Lookup Hint** | `frontend/src/components/admin/FinanceSummaryTab.tsx:763` | `backend/src/routes/order.routes.ts:1450` | Prompts for 8-char suffix ID, but `GET /orders/:id/invoice` checks exact CUID -> 404. |

---

## 2. UI-Only Stubs & Fabricated Metrics `[D]`

- **Admin Panel (`OverviewTab.tsx:38` -> `AIPersonalizationDashboard.tsx`):** 100% static mock USD metrics (`$249`, `"Sarah Jenkins"`, `"Model v4.2"`, no-op dropdowns) placed above Admin KPIs.
- **Finance GST & Payout Execution (`finance.routes.ts:204-261, 338-354`):** Hardcoded HSN shares (`42%/28%/18%/12%`) and hardcoded Oct–Dec 2026 monthly rows instead of real `Order`/`OrderItem` GST aggregation; `POST /admin/payouts/:id/process` fabricates `UTR-NEFT-...` without executing transfers or verifying payout eligibility.
- **Storefront & PDP Mocked RFQs / Proposals / Social Proof:**
  - `Home.tsx:373-386` (Hero RFQ form only sets `rfqSubmitted = true`)
  - `TurnkeyLineEstimator.tsx:196-199` (Proposal modal sets local state)
  - `ProductDetail.tsx:903-906, 1007-1010` (Request Proposal & FAT Trial modals set local state; `:415-416, 463-490` show hardcoded `"1,420 Ratings"` & bank card promo on 0-review items; `:288` JSON-LD `count: 10`)
  - `Compare.tsx:127-130, 358` (Combined RFQ mocked; hardcodes `"Official Proposal on Request"`)
  - `ProductCard.tsx:179,184,269` (Fake `4.3 (48)` & fallback WhatsApp `919843236055`)
  - `SocialProofBadge.tsx` & `DeliveryCountdown.tsx` & `CallSellerModal.tsx` (hash-faked counts & 100% response claims)
  - `Cart.tsx:199-219` (Disabled `"Coming soon"` coupon box despite working backend/Checkout coupon validation)
- **Payment-Free Tier Upgrades (`subscription.routes.ts:48-71`, `buyerMembership.routes.ts:52-68`):** Clicking upgrade immediately grants `PLATINUM` or `PRIME` without gateway checkout in production.
- **Service & Informational Mockups:** `ServicePanel.tsx` (`calendar`/`iot`/`spares` tabs), `BookService.tsx`, `Careers.tsx`, `Contact.tsx`.
- **AI Microservice Stubs:** `ai-production` `/voice/transcribe` (returns 501), `/translate` (returns `translated: false`), `/image/search` (OCR only); `ai-core` `/procurement/create` returns `shortlist: []`, `/catalog/analyze` returns `duplicateCandidates: []`, `embedding()` helper unused.

---

## 3. Core Functional & Workflow Gaps `[C / E]`

### A. B2B Procurement Dead-End (RFQ-to-Order & Escrow Gap)
1. **BuyRequirement Quotations Missing:** Sellers can only send quotations against direct `Inquiry` rows (`SendQuotationForm`), NOT against buyer-posted `BuyRequirement` leads (`SellerDashboard:961-1003`). `Quotation` lacks an optional `buyRequirementId` foreign key (or BuyRequirement -> Inquiry bridge).
2. **No Quote-to-Order Conversion:** Once a buyer accepts a `Quotation` (`PATCH /quotations/:id/accept`), the flow terminates after Proforma PDF download. There is **no API or UI button to convert an `ACCEPTED` Quotation into an `Order`** (supporting milestone/escrow or full invoice payment, because `cart.routes.ts:68` and `order.routes.ts:303` reject B2B items).
3. **Ephemeral Escrow Persistence:** `escrowMilestoneEngine.ts` persists B2B 30/50/20% escrow release milestones in `data/escrow-milestones.json`, rather than PostgreSQL models (`EscrowAccount` / `EscrowMilestone`). `EscrowMilestoneTracker.tsx` is orphaned (`0` imports).
4. **Orphaned B2B Sample Flow:** `RequestSampleButton.tsx` (Buyer) & `SellerSamplesTab.tsx` (Seller) are both unmounted despite complete backend routes (`sample.routes.ts`).

### B. Buy Box & Multi-Vendor Gaps
- `BuyBoxMultiSeller.tsx` renders on ProductDetail, **but ProductDetail's primary Add-to-Cart / Buy-Now buttons bypass the Buy Box winning `offerId`**.
- `offer.routes.ts:206-218` (`PATCH /offers/:id`) skips `evaluatePriceRealism` when a seller lowers/raises offer price.
- `Checkout.tsx:188-190` computes delivery fee from `product.sellerId` rather than `item.offer.sellerId` / `item.offer.shippingFee`.

### C. Admin & Super-Admin Panel Gaps
- Missing UI screens for existing backend endpoints: `GET /admin/audit-logs`, `GET/POST /admin/system/maintenance` (`systemAdmin.routes.ts`), `GET /admin/queue-metrics`, `POST /admin/orders/:id/reconcile-cod` (`admin.routes.ts`), and `GET /admin/subscription-ledger` (`finance.routes.ts`).
- Admin cannot approve/inspect `DisputeCase` evidence attachments inline in `DisputesTab.tsx` or retry failed refunds cleanly.
- Admin Category/User/Order/Product/Payout/Dispute tables lack server pagination, date filtering, and CSV export (`AnalyticsTab` only covers 30d/6mo snapshots).

### D. Seller Panel Gaps
- `FacilityAndCertifications.tsx` (factory photos, video, ISO/CE certs) and `SellerSamplesTab.tsx` exist in repo but are unmounted in `SellerDashboard.tsx`.
- Order/settlement cards calculate gross totals without showing commission deductions, settled vs pending transfers, or downloadable GST/payout statements.
- Variant management & offer stock sync lack clear low-stock banners in overview; webhook configuration lacks delivery test ping/logs.

### E. Buyer Panel Gaps
- `BuyerDashboard.tsx` lacks: Order Cancel CTA (backend `/orders/:id/cancel` ready), interactive live courier tracking timeline UI (`/orders/:id/tracking`), `SavedPaymentMethods` management tab, `SupportTab`, `PrivacyDataTab`, and `EscrowMilestoneTracker` for B2B orders.
- Missing Buyer B2B onboarding/verification workflow (`GSTIN` verification on buyer profile for B2B credit/invoicing).
- Missing coupon input activation in `Cart.tsx` and instant buy integration (`InstantBuyDrawer.tsx` orphaned).

---

## 4. Mobile App Parity Gaps (`C:\samp\mobile`) `[C/D/E/F/G]`

1. **Auth & Onboarding:** `AppNavigator` boots into `Main` (`initialRouteName="Main"`) with `LoginScreen` unreachable; no post-OTP navigation; no password login, signup, OAuth, or forgot-password.
2. **Online Payment Gateway:** `CheckoutScreen.js:322-330` handles `UPI_DIRECT` & `COD`, but selecting `ONLINE` ("Cards & NetBanking") skips payment collection and marks `done = true` immediately — no Razorpay/Cashfree WebView/SDK checkout session flow! Also uses hardcoded `couponDiscount` formula instead of server discount calculation.
3. **Order Lifecycle & Seller Dispatch Contracts:** `OrdersScreen` & `OrderDetailScreen` expect legacy `PENDING`/`PROCESSING` instead of `PLACED`/`CONFIRMED`; `OrderDetailScreen` reads `order.shippingAddress?.line1` instead of `order.address`. `SellerHubScreen` dispatches with invalid `'DISPATCHED'` status (`400`) and reads `ord.address.street`.
4. **Buy Box & Privacy Defects:** `MobileBuyBox.js:51` passes `offerData` object into `variantId` parameter; `PrivacyScreen.js:136-150` requires password to delete account (OTP users don't know their random password); `LoyaltyRewardsScreen.js:52` passes HTTPS URL to `Sharing.shareAsync()` (requires `file://`).
5. **UI Styling & Mocked Screens:** `TurnkeyLineScreen.js` checks `theme === 'dark'` against an object and uses web CSS `background:` in 13 StyleSheet rules; `PostRfqScreen.js` fakes RFQ submission to a dummy seller ID and silently catches failures; `BookServiceScreen.js` & `CareersScreen.js` are offline mocks; `MenuScreen.js`, `MobileBharathBotModal.js`, `MobileInquiryModal.js` are orphaned.
6. **Env Config & Push / Offline:** Hardcodes `https://technomart.up.railway.app` instead of `EXPO_PUBLIC_API_URL`; placeholder `REPLACE_WITH_EAS_PROJECT_ID` disables push registration in `push.js:61-65`; only `MESSAGE_RECEIVED` push notification deep-links; zero NetInfo/offline caching/outbox queue.

---

## 5. UX, SEO, i18n, Theme & Branding Gaps `[G]`

1. **Theme Collision (`frontend/src/index.css`):** Hardcodes `#040812` body & white headings & dark cards globally, breaking Light Mode toggle in `ThemeToggle.tsx`, while embedded components (`BuyBoxMultiSeller`, `PincodeEstimator`, `InstantBuyDrawer`, `BuyerDashboard` parts) hardcode `bg-white text-gray-900` without `dark:` variants.
2. **SEO Coverage (`0` active route hooks):** `useDocumentMeta.ts` & `useSeo.ts` have **zero callers**; `index.html` lacks `<link rel="canonical">`, `og:image`, `twitter:*`; `public/robots.txt` & `public/sitemap.xml` still contain `https://YOUR-DOMAIN-HERE`; `seo.routes.ts` omits `/products`, `/compare`, `/track-order`, `/industries`, `/turnkey-solutions`.
3. **i18n Neglect:** All 7 locale JSON files (`en, hi, bn, mr, te, ta, kn`) contain 160 synced keys, **but only 8 component/page files call `t()`**; `Home`, `Header`, `Footer`, `CategoryListing`, `SearchResults`, `AdminPanel`, `LanguageToggle`, `Login`, `Signup`, `Checkout` (nearly all strings) remain hardcoded English, and `<html lang>` never updates.
4. **Brand Split:** `TechnoMart`, `Technopac`, `BharatMart`, and `BharathMart` appear across layouts, UPI VPA defaults, invoice emails, GST CSV exports, SEO titles, and legal pages instead of unified **BharathMart**.
5. **AI Grounding & Resilience:** `BharathBot.tsx` unmounted + broken `/products/:id` shape; `chatbot.routes.ts` asserts hardcoded guarantees (next-day dispatch / 7-day returns / COD) regardless of actual listing/seller terms; `AIPurchasingCopilot`, `AIQuoteComparison`, `AIRequirementRFQ`, `AIRequirementBuilder` lack `.catch()` error handling when Python AI microservices are offline; `VisualSearchModal` ignores `isStubbedMatch: true`.
