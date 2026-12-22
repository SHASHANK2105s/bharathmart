# BHARATHMART — BUG FIX REPORT

All **15 confirmed bugs** discovered across static audit, Vitest runs, Live API/DB E2E runs, and Headless Chrome CDP browser sessions — prioritized P0 -> P3 — alongside root causes, fixes applied, and retest verification.

---

## P0 — Critical Security, Financial, Privacy & Data Integrity Fixes

### BUG-01 (P0): Pre-Dispatch Order Cancellation Missing Refund & Ledger Reversal + Seller Cancel Race (`order.routes.ts`)
- **Symptom:** Cancelling a paid `ONLINE`/`UPI` order pre-dispatch (`POST /api/orders/:id/cancel` or seller `PATCH /api/orders/:id/status -> CANCELLED`) restored inventory without calling `executeOrderRefund` or `recordRefundLedger`; seller cancel lacked atomic `where: { status: order.status }` lock.
- **Fix:** Added shared `refundCancelledPaidOrder`, atomic `tx.order.updateMany` claim on seller status transitions and Razorpay `payment.failed` webhooks, `stock: { not: null }` product restore guards, and `FINANCE_OFFICER` invoice access.
- **Verification:** `panel_rbac_parity.test.ts` (mocked) + **live end-to-end `B2C-06` against PostgreSQL 18 PASSED** (`stock 8->10`, `paymentStatus: mock_refunded`, `grp_refund_cancel_<orderId>` ledger row persisted).

### BUG-02 (P0): Private KYC & Dispute Evidence Links Failed With 401 / `#` (`privateFile.ts`, `DisputesTab.tsx`, `SellersTab.tsx`, `CompanyProfileTab.tsx`, `DisputeThread.tsx`)
- **Symptom:** Plain `<a href="/api/uploads/private/...">` omitted JWT Bearer auth (`401`), and `DisputesTab.tsx` degraded `/api/uploads/private/` URLs to `"#"`.
- **Fix:** Created `frontend/src/utils/privateFile.ts` (`openProtectedFile`) fetching protected files as authenticated Blobs and wired all 4 components cleanly.
- **Verification:** `panel_completion_regression.test.tsx` + `SEC-01` API test PASSED.

### BUG-03 (P0): Specialized Staff Backend RBAC Drift vs `AdminPanel.tsx` (`admin.routes.ts`, `category.routes.ts`, `promoBanner.routes.ts`, `bi.routes.ts`, `v3Ops.routes.ts`, `teamApproval.routes.ts`, `returns.routes.ts`, `support.routes.ts`, `auth.ts`)
- **Symptom:** Roles permitted on specific `AdminPanel.tsx` tabs (`CATALOGUE_MANAGER`, `CUSTOMER_SUCCESS_MANAGER`, `LOGISTICS_MANAGER`, `MARKETING_MANAGER`, `FINANCE_OFFICER`, `SUPPORT_AGENT`, `DEVOPS_ENGINEER`, `INTEGRATION_MANAGER`) received HTTP `403`; `requireVerifiedAgent` missed `SUPER_ADMIN`.
- **Fix:** Scoped sub-route permissions precisely matching `ROLE_ALLOWED_TABS` without opening `/users`, `/backups`, `/security-events`, `/data-quality`, or `/auto-audit`.
- **Verification:** `panel_rbac_parity.test.ts` (`4/4` tests passed across allowed + forbidden boundary matrix).

---

## P1 — Core Workflow, Pricing Precedence, Auth Routing & Portal Execution Fixes

### BUG-04 (P1): B2B Pricing Precedence Evaluated Volume Slab Before Location Price (`backend/src/utils/b2bPricing.ts`)
- **Symptom (Caught Live in `B2B-03`):** For `qty > 1` with both `priceSlabs` (`22000`) and `locationPrices: { Maharashtra: 19000 }`, `resolveEffectiveUnitPrice` returned `22000 (VOLUME_SLAB)` instead of `19000 (LOCATION)`.
- **Fix:** Reordered `LOCATION` resolution ahead of `VOLUME_SLAB` and removed the duplicate slab loop.
- **Verification:** Live `B2B-03` test (`17500 Contract > 19000 Location > 20000 Slab50 > 22000 Slab10`) + `panel_rbac_parity.test.ts` regression test PASSED.

### BUG-05 (P1): `AdminPanel.tsx` Ignored `?tab=` Deep-Links (`frontend/src/pages/AdminPanel.tsx`)
- **Symptom (Caught During Chrome CDP Audit):** Notification drill-downs (`/admin?tab=reconciliation`, `/admin?tab=supportTickets`, etc.) ignored URL `?tab=` and always landed on `overview`.
- **Fix:** Wired `useSearchParams()` initial tab & reactive sync against `visibleTabs` RBAC allowlist.
- **Verification:** Chrome CDP `task-722` rendered `37/37` unique Admin tabs via `?tab=...` (`adminUniqPaths: 37`) + `UI-ADMIN-CATEGORY-CREATE` PASSED.

### BUG-06 (P1): Login & Header Role Redirects Misrouted Buyers/Sellers/Agents (`Login.tsx`, `Header.tsx`, `App.tsx`)
- **Symptom:** `App.tsx` routed `/dashboard/agent` to `ServicePanel` (orphaning `AgentDashboard.tsx`), `Login.tsx` sent Buyers & Sellers to `/dashboard/client`, `Header.tsx` sent `CLIENT`/`SUPPLIER`/`DISTRIBUTOR` to `/admin`, and `/supplier-portal` was missing an alias route in `App.tsx`.
- **Fix:** Restored `/dashboard/agent` -> `<AgentDashboard />`, added `/supplier-portal`, added role-aware `destinationForRole` in `Login.tsx`, and mapped all 22 roles in `Header.tsx`.
- **Verification:** Chrome CDP (`UI-BUYER-LOGIN-REDIRECT`, `UI-SELLER-LOGIN-REDIRECT`, `UI-ADMIN-LOGIN-REDIRECT`, `UI-SUPPLIER-BID-FORM`) all PASSED.

### BUG-07 (P1): `DevOpsV6Panel.tsx` Uncaught TypeError on Missing `environments` (`DevOpsV6Panel.tsx`)
- **Symptom (Caught in Vitest `task-692`):** `Cannot read properties of undefined (reading 'production')` at `DevOpsV6Panel.tsx:202`.
- **Fix:** Added defensive optional chaining & fallbacks across dashboard telemetry cards.
- **Verification:** Frontend `npm test` (`task-721`: `24/24` tests) PASSED.

### BUG-08 (P1): Industrial Portals Stubbed With `alert()` & Swallowed Errors (`ServicePanel.tsx`, `SupplierPanel.tsx`, `FatPortal.tsx`, `DistributorPortal.tsx`, `AgentDashboard.tsx`)
- **Fix:** Wired real REST calls (`PUT /agents/me/profile`, `POST /portal/supplier/bid`, `POST /uploads/requirement-doc`, `PATCH /portal/fat/checklist/:id`, `POST /portal/distributor/consignment/create`, `pmSchedules`, and ticket rollback on failure).
- **Verification:** Chrome CDP (`UI-DISTRIBUTOR-FORM`, `UI-SUPPLIER-BID-FORM`, `UI-FAT-SIGNOFF`) + RTL (`AgentDashboard`, `DistributorPortal`) PASSED.

### BUG-09 (P1): Seller `locationPrices` UI Missing & Order Transition Errors Silent (`SellerDashboard.tsx`)
- **Fix:** Added city/state `locationPrices` editor inputs + `orderActionError` banner in `SellerDashboard.tsx`.
- **Verification:** Chrome CDP (`UI-SELLER-LOC-PRICE: ADDED`) + frontend build PASSED.

### BUG-10 (P1): Governance Role Dropdowns Incomplete (`adminV2.routes.ts`, `UsersTab.tsx`, `GovernanceAndModerationTab.tsx`)
- **Fix:** Aligned all 22 Prisma `Role` enum values across Zod schema and Admin dropdowns + added `flex-wrap` to `UsersTab.tsx` filters.
- **Verification:** Backend `tsc` & frontend `tsc --noEmit` + Chrome CDP PASSED.

### BUG-11 (P1): Dev Loopback `127.0.0.1` CORS Rejection (`500`) & `ResponseRateBadge` `undefined` `404` (`backend/src/index.ts`, `ResponseRateBadge.tsx`)
- **Symptom (Caught Live by Chrome CDP):** Calling Vite proxy on `127.0.0.1:5173` triggered `Error: CORS blocked for origin: http://127.0.0.1:5173` (500) on POSTs; missing `sellerId` fired `GET /api/analytics/seller/undefined/response-rate 404`.
- **Fix:** Allowed loopback `localhost`<->`127.0.0.1` alias in `NODE_ENV !== "production"` and guarded `ResponseRateBadge` against undefined `sellerId`. Also exposed `AUTH_RATE_LIMIT_MAX` / `OTP_VERIFY_RATE_LIMIT_MAX` / `GLOBAL_RATE_LIMIT_MAX` env overrides in `rateLimit.ts` (preserving strict production defaults `15`/`8`/`120`).
- **Verification:** Zero `500`s and zero unexpected `404`s across Chrome CDP `task-722` (`0` errors on `/search?q=vacuum` and `/products/tp-m-1`) + RTL unit test PASSED.

### BUG-12 (P1/P2): Mobile Post-OTP Navigation Stuck & `ProductCard` Broken External Image UI (`mobile/src/screens/LoginScreen.js`, `ProductCard.tsx`)
- **Fix:** Added `navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main')` after OTP verify in `LoginScreen.js`, and added `onError` fallback `<Package />` in `ProductCard.tsx`.
- **Verification:** Expo Metro Android bundle (`1,002` modules) + RTL `ProductCard` error swap test PASSED.

### BUG-13 (P1/P2): `ProductDetail.tsx` Hero & Gallery Thumbnails Lacked Broken-Image Fallback (`frontend/src/pages/ProductDetail.tsx`)
- **Fix:** Added `failedImageUrls` state tracking and `onError` handlers on both the hero `<img>` and thumbnail `<img>` buttons so offline/unreachable asset URLs swap cleanly to `<Package />` fallback icons (plus added `aria-label` on thumbnail buttons).
- **Verification:** Frontend `tsc --noEmit`, `npm test` (`24/24`), `npm run build` (`task-880`), and Chrome CDP `/products/tp-m-1` render (`task-869`) PASSED.

### BUG-14 (P1/P2): `BuyerDashboard.tsx` Unhandled `AxiosError` Promise Rejection on `loadOrders()` (`frontend/src/pages/BuyerDashboard.tsx`)
- **Symptom (Caught During Chrome CDP `task-852`):** Visiting `/dashboard/buyer` with a non-BUYER session (e.g. `ADMIN` or expired session) fired `api.get("/orders/me")` without `.catch(() => {})`, emitting an unhandled `AxiosError: 403` page error (`bugsCount: 4` across 4 responsive viewports).
- **Fix:** Added `.catch(() => {})` on `loadOrders()` matching the sibling `inquiries`, `requirements`, and `savedSearches` hooks.
- **Verification:** Re-ran Chrome CDP `task-869` (`0` page errors across all 35 pages & 4 viewports, `bugsCount: 0`) + frontend `npm test && npm run build` (`task-880`) PASSED.

### BUG-15 (P2): Mobile `MenuScreen.js` Orphaned Outside `AppNavigator.js` (`mobile/src/navigation/AppNavigator.js`)
- **Fix:** Imported `MenuScreen` and registered `<Stack.Screen name="Menu" component={MenuScreen} options={{ title: 'Explore Departments' }} />`.
- **Verification:** Navigation coverage check (`NAV_CHECK totalScreens=36 unreferencedInNavigator=[]`) and Expo Android Hermes bundle (`task-788`, `1,003` modules -> `.hbc`) PASSED.

---

## Remaining Open Non-Blocking Items (P2/P3 & Environment)
- **P2 (`Accessibility`):** Live Chrome DOM audit (`task-869`) flagged remaining minor semantics on public pages (`/` has `7` empty icon buttons & `2` unlabelled inputs; `/search` has `1` empty button & `1` unlabelled input; `/login` & `/checkout` lack `<h1>` headings); `imgsNoAlt` is `0` across all audited views.
- **INFRA (`Seeded External Images`):** Seeded `http://api.technopac.net/files/...`, `images.unsplash.com`, and `api.qrserver.com` URLs cannot resolve in an offline sandbox (`ProductCard` & `ProductDetail` swap to fallback `<Package />` icons cleanly upon load error).
