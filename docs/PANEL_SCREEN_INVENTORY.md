# BHARATHMART — PANEL, SCREEN, ROUTE, API & MODEL INVENTORY

**Repository:** `C:\samp`  
**Legend (`[A..G]`):**  
- **A**: Fully implemented and verified E2E  
- **B**: Implemented but requiring improvement (pagination, minor bugs, edge cases, UI polish)  
- **C**: Partially implemented (incomplete lifecycle, synthetic fallback, missing validation)  
- **D**: UI-only or mock functionality (no live API / hardcoded metrics)  
- **E**: Missing (missing route, schema field, conversion step, or admin UI)  
- **F**: Broken or inaccessible (runtime 4xx/5xx, wrong contract, Hooks crash, unreachable screen, orphaned component)  
- **G**: Security or performance risk (auth/RBAC bypass, IDOR, XSS, N+1, PII leak, role leakage)  

---

## 1. Web Frontend Routes & Pages Inventory (`C:\samp\frontend\src\App.tsx` & `pages/*`)

| Route(s) | Page Component (`frontend/src/pages/*`) | Role Scope | Status | Verified Behavior & Gaps |
|---|---|---|---|---|
| `/` | `Home.tsx` (L1–1969) | Public | **D, G** | Technopac showcase Hero, `TrendingCategoriesMirrorCarousel`, `TurnkeyLineEstimator`. **Mocked `handleRfqSubmit` (`373-386`)** (`setRfqSubmitted(true)` only); `0` live product/deal/banner fetches; `0` `t()` calls despite importing `useTranslation`. |
| `/products`, `/category/:slug` | `CategoryListing.tsx` (L1–534) | Public | **B, G** | Real `GET /products`, `GET /categories`, `useSelectedCity`, `MachineWizard`, `Breadcrumb`, `ProductCard`. Imports `useTranslation` with `0` `t()` calls; dark-only styling. |
| `/search` | `SearchResults.tsx` (L1–422) | Public | **B** | Semantic `POST /ai-search/search` + fallback, `AIResultsBanner`, facets, `useSelectedCity`. `0%` i18n, no SEO hook. |
| `/products/:id`, `/product/:id` | `ProductDetail.tsx` (L1–1096) | Public | **C, D** | Real `GET /products/:id`, `BuyBoxMultiSeller` (`810`), `ProductReviews`, `ProductQnA`, `PincodeEstimator`, `StockNotifyButton`, `SubscribeAndSaveOption`, `AICompatibilityAuto`, `AIRecommendations`, `RecentlyViewed`. **Mocked Proposal (`903-906`) & FAT (`1007-1010`) modals**; synthetic `technopacData` fallback (`127-168`); fake `"1,420 Ratings"` (`415-416`) & credit card promo (`463-490`) when `count === 0`; fake `count: 10` in JSON-LD (`288`); primary Add-to-Cart ignores Buy Box winner. |
| `/sellers/:id` | `SellerStorefront.tsx` (L1–267) | Public | **B** | Seller profile, catalog, `TrustBadges`, `ResponseRateBadge`, reviews, WhatsApp (`"TechnoMart"` string `59`), `POST /analytics/call-click` (404 if seller lacks `User.phone`). `0%` i18n. |
| `/post-requirement`, `/post-buy-requirement` | `PostBuyRequirement.tsx` (L1–513) | Public / Buyer | **B, G** | Real `POST /inquiries/buy-requirements` + OTP verify + `AIRequirementRFQ` + `AIPurchasingCopilot`. **Leaks demo OTP `123456` in UI (`483`)**; no quote-to-order path; `0%` i18n. |
| `/compare` | `Compare.tsx` (L1–497) | Public | **C, D** | Side-by-side table from in-memory `compareStore` (`MAX_COMPARE = 4`). **Mocked combined RFQ (`127-130`)** (`setRfqSubmitted(true)`); hardcodes `"Official Proposal on Request"` (`358`) instead of live price. |
| `/deals` | `Deals.tsx` (L1–57) | Public | **B** | Real `GET /deals` + `DealCard` + city filter. `0%` i18n/SEO. |
| `/suppliers` | `Suppliers.tsx` (L1–74) | Public | **B** | Real `GET /sellers` + `TopCitiesGrid` + `AIRequirementBuilder`. `0%` i18n/SEO. |
| `/track-order` | `TrackOrder.tsx` (L1–190) | Public | **B** | Real `GET /orders/track`. Coarse order-level mirror only; lacks Shiprocket timeline/per-item return details; `0%` i18n. |
| `/wishlist` | `Wishlist.tsx` (L1–41) | Buyer | **B** | `wishlistStore` items. Store never resets on logout/user switch (`wishlistStore.ts:1-40`); `0%` i18n. |
| `/cart` | `Cart.tsx` (L1–238) | Buyer | **B, D** | Server-synced `cartStore`, qty/save/move/checkout groups. **Coupon box disabled `"Coming soon"` (`199-219`)**; `cartStore` drops `offerId` on qty/save/move/merge. |
| `/checkout` | `Checkout.tsx` (L1–961) | Buyer | **C, E** | `AddressBook`, `DeliveryOptions`, `AmazonUpiSelector`, `UpiPaymentModal`, `SavedPaymentMethods`, `coupons/validate`, Razorpay verify & UPI. **Backend ignores sent `requestInstallation`/`installationDate` (`340-341` vs `order.routes.ts:243`)**; ignores `item.offer` shipping fees (`188-190`); `Cashfree` unused; `0` installation persist. |
| `/dashboard`, `/dashboard/buyer` | `BuyerDashboard.tsx` (L1–698) | Buyer | **C, G** | Orders, `QuotationsCompare`, `DisputeThread`, `AddressBook`, `LoyaltyTab`, `MembershipTab`, `SubscriptionsTab`, `NotificationPreferences`. **Role leakage (`157-159, 367-439`) mounts seller `ProductManager`**; missing Order Cancel button (`POST /orders/:id/cancel`), live tracking UI (`GET /orders/:id/tracking`), Quote-to-Order button, `SupportTab`, `PrivacyDataTab`, `EscrowMilestoneTracker`. |
| `/dashboard/seller` | `SellerDashboard.tsx` (L1–1842) | Seller | **B, C, F, G** | Multi-tab seller workbench (Analytics, Leads, Orders, Products, Bulk Upload, Returns, Boost, Subscription, Reviews, Company Profile, Payout Account, API Keys). **Broken:** `verify-upi` always 403 (`order.routes.ts:1060`), `Live Track` reads `.activities` instead of `.scans` (`438`), `Print Label` misreads binary PDF (`423-427`), `contactPhone` + 5 product fields (`videoUrl`, dimensions) stripped by Zod, `BuyRequirement` leads cannot be quoted, `FacilityAndCertifications` & `SellerSamplesTab` unmounted, `switch-role` auto-approves (`749`). |
| `/admin` | `AdminPanel.tsx` (L1–186) | Admin / Finance Admin | **B, C, D, F, G** | Full-bleed dark-sidebar shell. **Issues:** re-fetches `/admin/stats` on every tab switch; `<Bell />` no-op; `OverviewTab` embeds mock `AIPersonalizationDashboard`; `AnalyticsTab` Hooks crash; `AIAutoPilotTab` 6 missing routes; `ReturnsRefundsTab` 403 for `FINANCE_ADMIN`; `/admin/gst-report` & `/admin/payouts/:id/process` synthetic; `escrowMilestoneEngine` local JSON; missing UI for `audit-logs`/`maintenance`/`queue-metrics`/`reconcile-cod`. |
| `/dashboard/agent` (maps to `ServicePanel`), *(orphaned `AgentDashboard`)* | `AgentDashboard.tsx` (L1–84) & `ServicePanel.tsx` (L1–409) | Agent / Engineer | **F, D, G** | `App.tsx:177` routes `/dashboard/agent` to `ServicePanel` so `AgentDashboard.tsx` (placeholder status card only) is unreachable. `ServicePanel` calls `/portal/service/tickets` (mock fallback) while `calendar`/`iot`/`spares` tabs are static mockups; `/api/portal/*` has zero `requireRole`. |
| `/dashboard/client`, `/portal/client`, `/client` | `ClientPanel.tsx` | Client / Admin | **C, D, G** | Calls `/portal/client/overview` (falls back to `SAMPLE_INSTALLED_MACHINES`); lacks RBAC/tenant isolation on backend (`/api/portal/*` open to any authenticated user). |
| `/dashboard/supplier`, `/portal/supplier`, `/vendor-portal` | `SupplierPanel.tsx` | Supplier / Admin | **C, D, G** | Calls `/portal/supplier/tenders` (falls back to `SAMPLE_TENDERS`); lacks RBAC/tenant isolation on backend. |
| `/dashboard/fat`, `/fat-portal`, `/portal/fat` | `FatPortal.tsx` | Engineer / Client / Admin | **C, D, G** | Calls `/portal/fat/sessions` (falls back to `SAMPLE_FAT_SLOTS`); lacks RBAC on backend. |
| `/dashboard/distributor`, `/distributor-portal`, `/portal/distributor` | `DistributorPortal.tsx` | Distributor / Admin | **C, D, G** | Calls `/portal/distributor/consignments` (falls back to `SAMPLE_DEALS`); lacks RBAC/ownership check on backend. |
| `/support` | `SupportPage.tsx` (L1–190) | Auth Users | **F (Broken)** | Sends missing `category` (`400`), calls `/support/:id/messages` (`404`), calls `/support/:id/close` (`404`), reads `m.body` instead of `m.message`. Meanwhile `components/SupportTab.tsx` works cleanly but is unmounted. |
| `/login` | `Login.tsx` (L1–510) | Public | **C, G** | Password + OTP login; portal destination overrides `user.role` for non-admins; OAuth buttons (`GoogleSignInButton`, `FacebookSignInButton`) unmounted; `0%` i18n. |
| `/signup` | `Signup.tsx` (L1–385) | Public | **F (Broken), G** | **Omits `agreedToTerms: true` -> always HTTP 400** (`auth.routes.ts:176-178`). Drops `?ref=` referral code; hardcodes `B2B`; OAuth buttons unmounted. |
| `/forgot-password`, `/reset-password`, `/account-help` | `ForgotPassword.tsx`, `ResetPassword.tsx`, `AccountHelp.tsx` | Public | **B** | Password reset flows (`auth.routes.ts:446-529`); `0%` i18n. |
| `/industries`, `/industry-we-serve` | `Industries.tsx` | Public | **B** | Fetches `/categories/industries/all` & categories. |
| `/turnkey-solutions` | `TurnkeySolutions.tsx` | Public | **D** | Uses `TurnkeyLineEstimator` (mocked `handleProposalRequest`). |
| `/roi-calculator` | `RoiCalculator.tsx` | Public | **B** | Pure client calculator linking to `/post-requirement`. |
| `/book-service` | `BookService.tsx` (L1–120) | Public | **D** | Local random ticket generator (`submittedTicket`); `0` API calls. |
| `/careers` | `Careers.tsx` | Public | **D** | Static `OPENINGS` + local modal state; `0` API calls. |
| `/contact` | `Contact.tsx` | Public | **D** | Local `setSubmitted(true)` (`19`); `0` API calls (no inquiry/support POST). |
| `/about`, `/quality-infrastructure`, `/testimonials`, `/faq`, `/terms`, `/privacy`, `/sell`, `/app`, `/download` | Respective static/editorial pages | Public | **A / B** | Informational pages (`Sell.tsx:7` mixes `"TechnoMart"` with `"BharathMart"` in `StartSellingBanner.tsx:35`). |

---

## 2. Admin Panel Individual Tab Inventory (`C:\samp\frontend\src\pages\AdminPanel.tsx` & `components/admin/*`)

| Tab Key & Audience | File & Lines | Status | API Wiring & Exact Defects |
|---|---|---|---|
| `overview` (Admin, Finance) | `OverviewTab.tsx` (L1–94) | **B, D** | Reads real `stats` from `GET /admin/stats` + 14d chart, **but L38 embeds `<AIPersonalizationDashboard />`** (100% fake static mock data). |
| `analytics` (Admin) | `AnalyticsTab.tsx` (L1–350) | **F (Hooks crash), B** | Real 30d GMV, category share, 6mo buyer cohorts via `GET /admin/stats`. **`useMemo` at `L50-58` runs AFTER `if (!stats) return` (`L45-47`) -> React Rules of Hooks crash.** Re-fetches heavy stats on every tab switch (`AdminPanel.tsx:107-110`). Lacks date filter, CSV export, seller leaderboard, B2B RFQ conversion metrics. |
| `autopilot` (Admin) | `AIAutoPilotTab.tsx` (L1–553) | **F (404s + crash)** | Polls 6 **non-existent** `/admin/auto-pilot/*` & `/admin/*/auto-audit` routes (`L66,90,101,114`); misparses `/admin/media-violations` `{ events }` (`L76`) causing `.map()` crash; duplicate `GET /media-violations` route in `admin.routes.ts:119,222`. |
| `users` (Admin) | `UsersTab.tsx` (L1–188) | **B, C** | Paginated `GET /admin/users`, ban toggle, role change. `<select>` (`L151`) & `admin.routes.ts:645` omit enterprise roles `CLIENT`, `ENGINEER`, `SUPPLIER`, `DISTRIBUTOR`. |
| `sellers` (Admin) | `SellersTab.tsx` (L1–165) | **B** | `GET /admin/sellers`, approve/reject/suspend, GSTIN/verification status toggle, feature toggle. Unpaginated. |
| `agents` (Admin) | `AgentsTab.tsx` (L1–84) | **B** | `GET /admin/agents`, status update. Unpaginated; omits `pincode`, `yearsExperience`, `bio`, `idProofUrl`. |
| `products` (Admin) | `ProductsTab.tsx` (L1–109) | **B** | `GET /admin/products`, approve/reject, delete. Hard-capped `take: 200`; lacks price/stock/image preview, duplicate check UI, rejection note. |
| `orders` (Admin) | `OrdersTab.tsx` (L1–101) | **C** | Read-only `GET /admin/orders` (`take: 200`). Filters omit `OUT_FOR_DELIVERY`, `RETURN_REQUESTED`, `RETURNED`, `REFUNDED`; no order search/timeline/invoice button; **no UI for `POST /admin/orders/:id/reconcile-cod`**. |
| `categories` (Admin) | `CategoriesTab.tsx` (L1–150) | **B** | Full CRUD `/categories`; lacks `imageUrl` / `icon` editors. |
| `reviews` (Admin) | `ReviewsTab.tsx` (L1–52) | **B** | `GET /admin/reviews` (`take: 200`), `DELETE /admin/reviews/:id`. No pagination/filter. |
| `reports` (Admin) | `ReportsTab.tsx` (L1–66) | **B** | `GET /admin/reports`, `PATCH /reports/:id/status`. Unpaginated. |
| `disputes` (Admin, Finance) | `DisputesTab.tsx` (L1–179) | **C** | `GET /disputes`, `PATCH /disputes/:id/{review,resolve}`. **`L95` hides uploaded `d.evidence` files** (count text only); Razorpay refund error still marks Dispute `RESOLVED` & Order `REFUNDED` (`dispute.routes.ts:238`). |
| `banners` (Admin) | `PromoBannersTab.tsx` (L1–220) | **A** | Full `/promo-banners/all` CRUD + toggle. |
| `payoutAccounts` (Admin, Finance) | `PayoutAccountsTab.tsx` (L1–107) | **B, G** | Queue works cleanly, **but `PUT /sellers/me/payout-account` auto-sets `status: "VERIFIED"` (`seller.routes.ts:382,397`) bypassing queue**. |
| `finance` (Admin, Finance) | `FinanceSummaryTab.tsx` (L1–779) | **C, D, G** | 1) `GET /admin/gst-report` returns **hardcoded mock percentages & Oct–Dec 2026 rows**.<br>2) `POST /admin/payouts/:id/process` writes **synthetic `UTR-NEFT-...`** without payment execution or status guards.<br>3) Escrow stored in **`data/escrow-milestones.json`** (ephemeral disk).<br>4) 8-char invoice hint **404s** on `GET /orders/:id/invoice`.<br>5) Dark cards clash in light `AdminLayout`. |
| `trustBadges` (Admin) | `TrustBadgeRequestsTab.tsx` (L1–107) | **A** | Approve/reject requests (`admin.routes.ts:172-219`). |
| `support` (Admin, Finance) | `SupportTicketsTab.tsx` (L1–178) | **B** | Works against `/support`; unpaginated; lacks ticket assignment. *(Note: duplicate `SupportTab.tsx` is orphaned & broken `F`).* |
| `sellerCertifications` (Admin) | `SellerCertificationsTab.tsx` (L1–70) | **B** | Approve/reject certs works on admin side; **sellers cannot submit because `FacilityAndCertifications.tsx` is unmounted**. `AdminPanel.tsx:181` lacks `!isFinanceOnly` guard. |
| `coupons` (Admin) | `CouponsTab.tsx` (L1–157) | **A** | Create/list/deactivate coupons (`coupon.routes.ts`). |
| `returns` (Admin, Finance) | `ReturnsRefundsTab.tsx` (L1–175) | **F (for Finance Admin)** | **`returns.routes.ts:107-245` allows only `SELLER`/`ADMIN` — every call returns `403` for `FINANCE_ADMIN`.** |
| *(Missing Tabs)* | N/A (`systemAdmin.routes.ts`, `admin.routes.ts`, `finance.routes.ts`) | **E** | No UI exists for `GET /admin/audit-logs`, `GET/POST /admin/system/maintenance`, `GET /admin/queue-metrics`, `GET /admin/subscription-ledger`, or `POST /admin/orders/:id/reconcile-cod`. |

---

## 3. Seller Panel Individual Tab Inventory (`C:\samp\frontend\src\pages\SellerDashboard.tsx` & `components/seller/*`)

| Section / Tab | File & Lines | Status | API Wiring & Exact Defects |
|---|---|---|---|
| **Shell / Auth / Switch Role** | `SellerDashboard.tsx`, `SellerLayout.tsx` | **B, G** | `SellerLayout:148` `<Bell />` no-op; `POST /auth/switch-role` auto-approves & auto-verifies seller (`auth.routes.ts:1080-1087`). |
| **Quick Contact Banner** | `SellerDashboard.tsx:300-333, 798-841` | **F** | Sends stripped `contactPhone` (`seller.routes.ts:83-100`) and updates `whatsappNumber`, leaving `User.phone` null so `/analytics/call-click` fails 404. |
| **Analytics & Trust Score** | `seller/AnalyticsTab.tsx`, `AITrustBadgeAuto.tsx` | **B** | Funnel + 14d chart work (`GET /analytics/seller/me`). Payout KPI (`SellerDashboard:725-730`) sums gross `totalAmount` ignoring commission & cancellations. |
| **Leads & Quotations** | `SellerDashboard.tsx:887-1012`, `SendQuotationForm.tsx`, `QuotationThreadList.tsx`, `AILeadScoreAuto.tsx` | **C** | Inquiry leads support counter-offers & Proforma PDF. **`BuyRequirement` leads (`961-1003`) have NO quotation/negotiation flow** (schema `Quotation` lacks `buyRequirementId`). |
| **Orders & Shipping** | `SellerDashboard.tsx:1014-1281`, `DisputeThread.tsx` | **F (partial)** | 1) `verify-upi` always **403** (`order.routes.ts:1060`).<br>2) `Live Track` reads `.activities` instead of `.scans` (`438`).<br>3) `Print Label` misreads binary PDF stream (`423-427`).<br>4) Payments check `"UPI_DIRECT"` at `1068` though `verify-upi` needs both `ONLINE`/`UPI_DIRECT` consistency. |
| **Returns** | `seller/ReturnsTab.tsx` | **A** | Approve/reject/pickup/refund returns. |
| **Boost (Sponsored)** | `seller/BoostTab.tsx` | **A** | Pricing, active boosts, checkout & Razorpay verify (`TechnoMart` label `L73`). |
| **Products, AI Auto-Fill, Bulk Upload** | `SellerDashboard.tsx:1283-1842`, `BulkUploadPanel.tsx`, `AIAutoFillProduct.tsx`, `AICatalogQualityAuto.tsx`, `ProductManager.tsx` (unused in SellerDashboard, leaked in BuyerDashboard) | **B, C, F** | **`videoUrl`, `weightKg`, `lengthCm`, `widthCm`, `heightCm` sent by SellerDashboard (`610-614`) are stripped by `productSchema` (`product.routes.ts:347-388`)!** `BulkUploadPanel` template named `technomart_catalog_template.csv`; bulk upload skips Price Realism & Media Filtration. |
| **Subscription** | `seller/SubscriptionTab.tsx` | **D (Upgrade)** | Reads `/subscriptions/{plans,me,lead-usage}`; upgrade bypasses Razorpay checkout. |
| **Reviews** | `seller/ReviewsTab.tsx` | **A** | Lists reviews & submits `PATCH /reviews/:id/reply`. |
| **Company Profile / GSTIN / KYC / Badges** | `seller/CompanyProfileTab.tsx` | **B** | Works; GSTIN check runs async causing stale first response; `seller.routes.ts` returns pre-clear object when clearing GSTIN. |
| **Payout / Bank Account** | `seller/PayoutAccountTab.tsx` | **B, G** | Saves encrypted bank/PAN; backend auto-sets `"VERIFIED"` bypassing finance review. |
| **Notifications** | `NotificationPreferences.tsx` | **B** | Missing 9 `NotificationType` labels in `CATEGORY_LABELS`. |
| **API Keys & Webhooks** | `seller/ApiKeysTab.tsx` | **A / B** | CRUD keys & webhook URL (`GET/POST/DELETE/PATCH /seller/api-keys`); lacks webhook test delivery button/log view. |
| **Facility & Certifications** *(Orphan)* | `seller/FacilityAndCertifications.tsx` | **F (Unreachable)** | `0` imports in `SellerDashboard.tsx`! Also `uploadCertDoc` (`L86`) posts PDFs to `/uploads/image` (rejected by backend). |
| **Sample Requests** *(Orphan)* | `seller/SellerSamplesTab.tsx` | **F (Unreachable)** | `0` imports in `SellerDashboard.tsx`! Backend notification links to nonexistent `/seller/samples/:id`. |

---

## 4. Reusable Components Summary (`C:\samp\frontend\src\components/*`)

- **Active & Production/Near-Production (`[A]/[B]`):** `InquiryModal`, `QuotationThreadList`, `StockNotifyButton`, `SubscribeAndSaveOption`, `DealCard`, `SearchAutocomplete`, `VisualSearchModal`, `DeliveryOptions`, `MachineWizard`, `DisputeThread`, `RecentlyViewed`, `ReportButton`, `ResponseRateBadge`, `TrustBadges`, `Breadcrumb`, `ThemeToggle`, `MobileBottomNav`, `CompareBar`, `AddressBook`, `SavedPaymentMethods` (in Checkout only), `LoyaltyTab`, `SubscriptionsTab`, `AmazonUpiSelector`, `UpiPaymentModal`, `AIRecommendations`, `AIResultsBanner`, `AICompatibilityAuto`, `NotificationBell`, `AdminLayout`, `SellerLayout`.
- **Partially Wired / Fallback-Fake (`[C]/[D]`):** `Header.tsx` (imports `PrimeBadge`/`LocationSelector` without rendering; dead `cartOpen` state; `0` `t()` calls), `Footer.tsx`, `ProductCard.tsx` (hardcodes `4.3 (48)` & `919843236055`), `BuyBoxMultiSeller.tsx` (ignores variants, light-only CSS), `MembershipTab.tsx` (no payment), `NotificationPreferences.tsx` (omits 9 enum types), `ConsentBanner.tsx` (no `/privacy/consent` sync), `TurnkeyLineEstimator.tsx` (mock submit), `AIPurchasingCopilot.tsx` / `AIQuoteComparison.tsx` / `AIRequirementRFQ.tsx` / `AIRequirementBuilder.tsx` (missing `catch` error handling).
- **Orphaned / Unmounted (`[F]` — `0` active page imports):**  
  `BharathBot.tsx` (also `res.data.product` bug), `SupportTab.tsx` (working support UI!), `PrivacyDataTab.tsx`, `CookieConsentBanner.tsx`, `EscrowMilestoneTracker.tsx`, `RequestSampleButton.tsx`, `SellerSamplesTab.tsx`, `FacilityAndCertifications.tsx`, `InstantBuyDrawer.tsx`, `FrequentlyBoughtTogether.tsx` (`?categoryId` + `{ products }` contract mismatch), `CallSellerModal.tsx` (fake `100%` rate), `SocialProofBadge.tsx` (fake hashed counts), `DeliveryCountdown.tsx` (fake 6pm timer), `AISearchPanel.tsx`, `AccountRulesGuide.tsx`, `GoogleSignInButton.tsx`, `FacebookSignInButton.tsx`, `RelatedProducts.tsx`, `BrandShowcase.tsx`, `CategoryCarousel.tsx`, `IndustryCategoryRow.tsx`, `PromoBannerCarousel.tsx`, `TrustedBrandsStrip.tsx`, `DeferredVideo.tsx`, `admin/SupportTab.tsx` (broken duplicate).

---

## 5. Mobile App Screen & Component Inventory (`C:\samp\mobile\src\**`)

*(Config defect: `mobile/src/api/client.js:17-18` hardcodes `https://technomart.up.railway.app` instead of `EXPO_PUBLIC_API_URL`.)*

| Screen / Component | File & Lines | Status | Details & Exact Bugs |
|---|---|---|---|
| `LoginScreen` | `screens/LoginScreen.js:6-181` | **F** | Unreachable (`AppNavigator.js:194` forces `Main`, `0` `navigate('Login')`); never navigates away after `verifyOtp`; OTP-only (no password/OAuth/signup/forgot-password). |
| `HomeScreen` | `screens/HomeScreen.js:84-666` | **C** | Live `/products` & deals + static fallback; voice/camera `Alert.alert` stubs (`:164,168`); hardcoded `"Mumbai 400001"` (`:182`), `"03h 48m"` / `"74% Claimed"` (`:476,509`), `"4.5 (86)"` (`:623`). |
| `ProductDetailScreen` | `screens/ProductDetailScreen.js:16-393` | **B** | Variants, Buy Box, Q&A, reviews, Pincode, recs, call/WhatsApp/chat/inquiry. Fallback `product.seller.id` undefined (`:184`); `MobileBharathBotModal` unmounted. |
| `CartScreen` | `screens/CartScreen.js:14-223` | **B** | Syncs with `/api/cart`; hardcodes `"FREE Delivery Tomorrow"` regardless of order/Prime. |
| `CheckoutScreen` | `screens/CheckoutScreen.js:49-939` | **C** | Real addresses, delivery speeds, loyalty, coupons, GSTIN, `UPI_DIRECT`, `COD`. **`ONLINE` skips payment SDK/WebView and marks `done` directly (`:322-330`)**; hardcodes `couponDiscount` math (`:168`). |
| `OrdersScreen` | `screens/OrdersScreen.js:32-330` | **C** | `STAGES` (`:25-30`) checks `PENDING`/`PROCESSING` instead of backend `PLACED`/`CONFIRMED`. |
| `OrderDetailScreen` | `screens/OrderDetailScreen.js:30-322` | **C** | `STEPS` checks `PENDING`/`PROCESSING`; reads `order.shippingAddress?.line1` (`:267-272`) instead of backend `order.address` -> always falls back to hardcoded Mumbai address. |
| `ChatListScreen` & `ChatScreen` | `screens/ChatListScreen.js`, `ChatScreen.js` | **B** | Real REST + Socket.IO + attachments; lacks `user` null guards (`:38`, `:133`) & unread badge. |
| `PostRfqScreen` | `screens/PostRfqScreen.js:25-234` | **D** | Posts to fake seller `'cm30zrfq00000admin000000000'`, swallows error `.catch(() => {})`, fakes success (`"12 Verified Manufacturers"`); param mismatch vs `TurnkeyLineScreen` / `RoiCalculatorScreen`. |
| `InquiriesScreen`, `InquiryThreadScreen`, `DisputesScreen`, `DisputeDetailScreen` | `screens/*` | **B** | Real inquiry, quotation negotiation, sample request, dispute/evidence flows (`DisputeDetail` lacks PDF/video upload UI). |
| `SellerHubScreen` | `screens/SellerHubScreen.js:28-644` | **F** | Sends invalid dispatch `status: 'DISPATCHED'` (`:128`) rejected by `order.routes.ts:1590`; reads `ord.address.street` (`:374`) instead of `line1`. |
| `SellerBulkUploadScreen` | `screens/SellerBulkUploadScreen.js:8-108` | **B** | Real multipart upload; lacks 401 refresh-retry & `res.ok` check (`:40-46`). |
| `AccountScreen` & `ProfileScreen` | `screens/AccountScreen.js`, `ProfileScreen.js` | **B** | Duplicate hub screens; no guest Sign-In CTA; no address CRUD screen. |
| `DealsScreen` | `screens/DealsScreen.js:17-145` | **C** | Live `/products?isDeal=true`, but fabricates fake discount/`claimedPct` from array index (`:80-83`). |
| `PrimeMembershipScreen`, `SubscriptionsScreen`, `LegalSafetyScreen`, `RoiCalculatorScreen` | `screens/*` | **B** | Wired (Prime shares instant-upgrade backend gap; ROI param mismatch to PostRfq). |
| `LoyaltyRewardsScreen` | `screens/LoyaltyRewardsScreen.js:17-134` | **C** | `Sharing.shareAsync('https://technomart.in/app')` (`:52`) passes HTTPS URL instead of `file://` URI, always failing to Alert catch. |
| `SupportScreen` | `screens/SupportScreen.js:19-183` | **B** | Matches `/support` contract cleanly; quiet error catches. |
| `PrivacyScreen` | `screens/PrivacyScreen.js:16-167` | **F** | DPDP delete asks for `password`, impossible for OTP-registered mobile users (`auth.routes.ts:873`). |
| `TurnkeyLineScreen` | `screens/TurnkeyLineScreen.js:14-205` | **F** | `theme === 'dark'` (`:208`) broken (object comparison) + 13 invalid RN `background:` CSS rules + PostRfq param mismatch. |
| `BookServiceScreen` & `CareersScreen` | `screens/BookServiceScreen.js`, `CareersScreen.js` | **D** | 100% local state, fake `TP-SVC-...` ticket & local modal, zero API calls. |
| `MenuScreen` | `screens/MenuScreen.js` | **E** | Unregistered in `AppNavigator.js`; `Alert.alert` stubs. |
| `MobileBharathBotModal` & `MobileInquiryModal` | `components/Mobile*.js` | **E / F** | Unimported dead components; `MobileInquiryModal` calls nonexistent `sendPhoneOtp`/`verifyPhoneOtp`/`logCallClick`. |
| `MobileBuyBox` | `components/MobileBuyBox.js:51` | **F** | Passes `offerData` object as `variantId` arg in `addToCart(product, 1, offerData)`. |

---

## 6. AI/ML Services & Backend AI Endpoints Inventory

| Component / Route | Location | Port / Auth | Status | Key Findings |
|---|---|---|---|---|
| `ai-recommendation` | `ai-services/recommendation/app.py` | `:8001` (internal, **no auth**) | **B** | SentenceTransformer + TruncatedSVD collaborative filtering + heuristics; single global cache; runtime HF model download. |
| `ai-search` | `ai-services/search/app.py` | `:8100` (internal, **no auth**) | **B** | Postgres `pgvector` `"ProductEmbedding"` + entity parser; new DB connection per request; `sys.exit` if `DATABASE_URL` unset. |
| `ai-production` | `ai-services/production/app.py` | `:8200` (internal, **no auth**) | **C / D** | Catalog normalize/quality/dup, quote compare, lead score, RFQ rank, dHash filtration work. `/image/search` OCR-only, `/voice/transcribe` returns **501**, `/translate` **no-op stub**. |
| `ai-core` | `ai-services/ai-core/app.py` | `:8300` (internal, **no auth**) | **C** | Deterministic regex/math heuristics (`get_model`/`embedding` dead code `:21-34`); `shortlist: []`, `duplicateCandidates: []`, `0.55` blank trust baseline. |
| `POST /api/ai-autofill/extract` | `backend/src/routes/aiAutoFill.routes.ts` | `SELLER/ADMIN`, `aiLimiter`, ClamAV | **A** | `pdf-parse`, `mammoth`, `exceljs`, `tesseract.js` (missing magic-byte & JSZip zip-bomb limits). |
| `POST /api/ai-search/*` | `backend/src/routes/aiSearch.routes.ts` | `/reindex`: `ADMIN`; `/events`: `requireAuth`; others public | **A / C** | `/search` falls back cleanly (`ai: false`); `/parse-requirement` & `/match-suppliers` 500 if `ai-search` is down. |
| `POST /api/ai/*` & `/api/ai/v5/*` | `aiProduction.routes.ts`, `aiMajor.routes.ts` | `requireAuth`, `aiLimiter` | **C** | **Zero Zod validation** on all proxied payloads; missing role checks on several endpoints; no fallback on service offline (500); `/ai/v5/*` skips `AiDecisionAudit` DB logging. |
| `POST /api/chatbot/ask` | `chatbot.routes.ts` | Public, `chatbotLimiter` | **B** | Live product DB specs/prices, but asserts **hardcoded global guarantees** (`"Next-Day Dispatch"`, `"7-Day Replacement"`, `"100% Zero-Fraud Escrow"`, `"100% within 15m"`, `"support@TechnoMart.com"`). |
| `GET/POST /api/recommendations/*` | `recommendation.routes.ts` | Public `/related`, `requireAuth` `/for-me`, `/events` | **A / B** | Good fallback scoring; loads up to `10,000` `RecommendationEvent` rows in RAM per request (`:145, 189`). |
| `POST /api/search/visual` & `/api/visual-search/*` | `search.routes.ts`, `visualSearch.routes.ts` | `/visual` public; `/history`/`/saved` `BUYER` | **B** | pHash + keyword + trending fallback (`VisualSearchModal` ignores `isStubbedMatch: true`). |
| `AutonomousAdminEngine` | `utils/aiAdminAutomationModel.ts` | **Unmounted** | **E / F** | Rich engine exists, not mounted on `admin.routes.ts`; state lost in process memory. |

---

## 7. Complete Inventory of Backend APIs, Database Models, Jobs & Integrations

### Backend Routers (`57` mounts in `backend/src/index.ts`)
- **Auth & Users:** `/api/auth` (`auth.routes.ts`), `/api/privacy` (`privacy.routes.ts`), `/api/support` (`support.routes.ts`), `/api/notifications` (`notification.routes.ts`), `/api/push` (`push.routes.ts`), `/api/loyalty` (`loyalty.routes.ts`), `/api/buyer-membership` (`buyerMembership.routes.ts`), `/api/addresses` (`address.routes.ts`), `/api/reports` (`report.routes.ts`).
- **Catalog, Discovery & Reviews:** `/api/categories` (`category.routes.ts`), `/api/products` (`product.routes.ts`), `/api/reviews` (`review.routes.ts`), `/api/questions` (`question.routes.ts`), `/api/promo-banners` (`promoBanner.routes.ts`), `/api/saved-searches` (`savedSearch.routes.ts`), `/api/wishlist` (`wishlist.routes.ts`), `/api/recommendations` (`recommendation.routes.ts`), `/api/search` (`search.routes.ts`), `/api/visual-search` (`visualSearch.routes.ts`), `/` (`seo.routes.ts`).
- **Commerce, Cart, Payments, Logistics & Returns:** `/api/cart` (`cart.routes.ts`), `/api` (`offer.routes.ts` Buy Box), `/api/orders` (`order.routes.ts` + raw `/webhook/razorpay`), `/api/payments` (`payment.routes.ts` + raw `/webhook`), `/api/payment-methods` (`paymentMethod.routes.ts`), `/api/coupons` (`coupon.routes.ts`), `/api/shipping` (`shipping.routes.ts`), `/api/returns` (`returns.routes.ts`), `/api/disputes` (`dispute.routes.ts`), `/api/escrow` (`escrow.routes.ts`), `/api/stock-alerts` (`stockAlert.routes.ts`), `/api/subscribe-and-save` (`subscribeAndSave.routes.ts`).
- **B2B, Sellers, Agents & Industrial Portals:** `/api/inquiries` (`inquiry.routes.ts`), `/api/quotations` (`quotation.routes.ts`), `/api/samples` (`sample.routes.ts`), `/api/proposals` (`proposal.routes.ts`), `/api/chat` (`chat.routes.ts` + Socket.IO `chatSocket.ts`), `/api/sellers` (`seller.routes.ts`), `/api/agents` (`agent.routes.ts`), `/api/subscriptions` (`subscription.routes.ts`), `/api/boosts` (`boost.routes.ts`), `/api/analytics` (`analytics.routes.ts`), `/api/bulk-upload` (`bulkUpload.routes.ts`), `/api/uploads` (`upload.routes.ts`), `/api/seller/api-keys` (`sellerApiKeyManagement.routes.ts`), `/api/v1/seller` (`sellerApi.routes.ts`), `/api/portal` (`industrialPortals.routes.ts`).
- **Admin, Finance, System, Health & AI:** `/api/admin` (`finance.routes.ts` + `systemAdmin.routes.ts` + `admin.routes.ts`), `/api/health` (`health.routes.ts`), `/api/database` (`database.routes.ts`), `/api/ai-autofill` (`aiAutoFill.routes.ts`), `/api/ai-search` (`aiSearch.routes.ts`), `/api/ai` (`aiProduction.routes.ts`), `/api/ai/v5` (`aiMajor.routes.ts`), `/api/chatbot` (`chatbot.routes.ts`).

### Prisma Schema Models (`77` Models across `backend/prisma/schema.prisma`)
1. **Identity, Auth & Privacy (8):** `User`, `RefreshToken`, `PasswordResetToken`, `ConsentRecord`, `PushToken`, `NotificationPreference`, `Notification`, `Address`
2. **Profiles & Trust (9):** `SellerProfile`, `SellerPayoutAccount`, `AgentProfile`, `Subscription`, `BuyerMembership`, `SellerCertification`, `TrustBadgeRequest`, `SellerApiKey`, `Report`
3. **Catalog, Variants & Buy Box (7):** `Category`, `Product`, `ProductVariant`, `ProductOffer`, `ProductBoost`, `PromoBanner`, `Coupon`
4. **Engagement, Q&A & Search (12):** `WishlistItem`, `SavedSearch`, `VisualSearchHistoryEntry`, `SavedVisualProduct`, `Review`, `ProductQuestion`, `ProductAnswer`, `ProductAnswerVote`, `StockAlert`, `SubscribeAndSave`, `LoyaltyAccount`, `LoyaltyTransaction`, `Referral` *(13 total)*
5. **Orders, Payments & Post-Sale (8):** `Cart`, `CartItem`, `Order`, `OrderItem`, `Payment`, `SavedPaymentMethod`, `ReturnRequest`, `DisputeCase`, `DisputeEvidence` *(9 total)*
6. **B2B Sourcing, Chat & Samples (8):** `Inquiry`, `Quotation`, `BuyRequirement`, `SellerLeadStatus`, `LeadCreditUsage`, `SampleRequest`, `Conversation`, `ConversationParticipant`, `ChatMessage` *(9 total)*
7. **Support & Telemetry (5):** `SupportTicket`, `SupportTicketMessage`, `ProfileView`, `WhatsappClick`, `CallClick`
8. **AI & Vector Data (5):** `ProductEmbedding`, `RecommendationEvent`, `AiInteractionEvent`, `AiDecisionAudit`, `AiMarketplaceEvent`, `AiTrustSnapshot` *(6 total)*
9. **Industrial Enterprise Portals (11):** `CommissionedMachine`, `MachineTelemetryLog`, `EngineeringDocument`, `ServiceTicket`, `PreventiveMaintenanceSchedule`, `SupplierTender`, `SupplierBid`, `SupplierPurchaseOrder`, `FatSession`, `FatChecklistItem`, `ExportConsignment`

### Background Jobs & External Adapters
- **Jobs:** `backend/src/jobs/boostExpiry.ts` (`0 * * * *`), `backend/src/jobs/subscribeAndSaveBilling.ts` (`0 6 * * *`), `backend/src/utils/taskQueue.ts` (in-memory queue).
- **Adapters:** `paymentAdapter.ts` (`mock|razorpay`), `CashfreePaymentProvider.ts` (`cashfree|mock`), `shippingAdapter.ts` + `shiprocket.service.ts` (`mock|shiprocket`), `emailAdapter.ts` (`smtp|resend|sendgrid|console`), `smsAdapter.ts` (`fast2sms|2factor|twilio|msg91|console`), `pushAdapter.ts` (`real|console` — Expo + Web Push VAPID), `callMaskingAdapter.ts` (`console|exotel`), `gstinAdapter.ts` (`mock|appyflow`), `storageAdapter.ts` (`local|s3[stub]|cloudinary[stub]`), `encryption.ts` (AES-256-GCM), `malwareScan.ts` (ClamAV `INSTREAM`), `escrowMilestoneEngine.ts` (local JSON file).
