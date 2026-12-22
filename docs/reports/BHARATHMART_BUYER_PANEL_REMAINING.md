# BHARATHMART — BUYER PANEL AUDIT & REMAINING FINDINGS

**Routes:** `/dashboard/buyer`, `/products/:id`, `/search`, `/cart`, `/wishlist`, `/compare`, `/checkout`, `/orders`, `/track-order`, `/post-requirement`, `/support`  
**Components:** `BuyerDashboard.tsx`, `Checkout.tsx`, `DisputeThread.tsx`, `buyer/B2BProcurementTab.tsx`, `buyer/BuyerBusinessProfileTab.tsx`, `buyer/QuotationsCompare.tsx`, `buyer/BuyerAssistantTab.tsx`, `buyer/AccountSecurityTab.tsx`.

---

## Issue Records

### BUY-01 — Buyer Pre-Dispatch Cancel Restored Stock Without Issuing Payment Refund or Ledger Reversal (`P0` Fixed)
- **Panel:** Buyer Panel (Orders & Payments)
- **Page and route:** `/dashboard/buyer` -> `POST /api/orders/:id/cancel` (`backend/src/routes/order.routes.ts`)
- **Exact option or button:** `"Cancel order"` button (`POST /api/orders/:id/cancel`)
- **Existing implementation:** Restored `ProductOffer` / `ProductVariant` / `Product` stock and released `StockReservation`, then notified seller/buyer without triggering `executeOrderRefund` or `recordRefundLedger` when the order was already captured (`razorpay_paid:`, `cashfree_paid:`, `mock_paid:`, `upi_verified`, `PAID`).
- **Actual defect:** Buyers cancelling an already-paid order in `PLACED` or `CONFIRMED` status did not have their online refund initiated or financial refund ledger entry created.
- **Root cause:** `POST /api/orders/:id/cancel` handled inventory release cleanly but lacked provider refund orchestration.
- **Fix applied:** Added shared `refundCancelledPaidOrder` in `order.routes.ts` calling `executeOrderRefund` + `recordRefundLedger` (`idempotencyRef: cancel_<orderId>`), updating `paymentStatus` / `refundedAt`, returning `{ ok: true, refund }`, and updating buyer notification copy accurately. Also hardened `razorpayWebhookHandler` (`payment.failed`) with atomic `updateMany` + `{ not: null }` stock guard + `releaseReservationsForOrder`, and added `releaseReservationsForOrder` to `cancelPendingCashfreeGroup`.
- **Test result:** Tested in `backend/tests/panel_rbac_parity.test.ts` (asserted `executeOrderRefund` & `recordRefundLedger` invoked on paid ONLINE order cancel).
- **Remaining dependency:** Live gateway refund verification requires live/sandbox Razorpay or Cashfree credentials and Postgres DB.

### BUY-02 — Dispute Evidence Link Failed Auth on Private Uploads (`P0` Fixed)
- **Panel:** Buyer & Seller Order Disputes
- **Page and route:** `/dashboard/buyer` & `/dashboard/seller` (`frontend/src/components/DisputeThread.tsx`)
- **Exact option or button:** Evidence chip (`Evidence` attachment)
- **Existing implementation:** Plain `<a href={e.url} target="_blank" rel="noreferrer">`
- **Actual defect:** Evidence uploaded to `/api/uploads/private/:filename` failed when opened directly in a new tab because no Bearer token header accompanied browser navigation.
- **Root cause:** Plain anchor link omits Axios auth interceptor headers.
- **Fix applied:** Switched evidence chips in `DisputeThread.tsx` to `<button>` calling `openProtectedFile(api, e.url)` with safe error reporting.
- **Test result:** `openProtectedFile` unit test & frontend build passed (`22/22` Vitest tests passing).
- **Remaining dependency:** None.

### BUY-03 — Password/OTP Login Defaulted Buyers & Sellers to `/dashboard/client` (`P1` Fixed)
- **Panel:** Buyer & Cross-Portal Auth Entry
- **Page and route:** `/login` (`frontend/src/pages/Login.tsx`) & header `"Dashboard"` link (`frontend/src/components/Header.tsx`)
- **Exact option or button:** Post-login redirect after Password / MFA / OTP verification & Header `"Dashboard"` button
- **Existing implementation:** `Login.tsx` initialized `initialPortal = "client"` (`/dashboard/client`) and sent every non-admin user (including standard `BUYER`, `SELLER`, `AGENT`) to `portal.destination`; `Header.tsx` directed non-`BUYER`/`SELLER`/`AGENT` roles (such as `CLIENT`, `SUPPLIER`, `DISTRIBUTOR`) to `/admin`.
- **Actual defect:** Buyers and Sellers signing in on `/login` without query parameters were misrouted to `/dashboard/client`, and industrial buyers (`CLIENT`, `DISTRIBUTOR`) hit `"Dashboard"` in `Header.tsx` and got redirected to `/admin` (which blocks them).
- **Root cause:** `Login.tsx` ignored `res.data.user.role` for non-admin roles when `?portal=` wasn't explicitly specified; `Header.tsx` assumed every non-Buyer/Seller/Agent role was Admin.
- **Fix applied:** Added `destinationForRole(role)` in `Login.tsx` (preserving explicit `?portal=` clicks and `?redirect=` params while routing `BUYER -> /dashboard/buyer`, `SELLER -> /dashboard/seller`, `AGENT -> /dashboard/agent`, `ENGINEER -> /dashboard/service`, `CLIENT -> /dashboard/client`, `SUPPLIER -> /dashboard/supplier`, `DISTRIBUTOR -> /dashboard/distributor`), and mapped all 22 roles explicitly in `Header.tsx`.
- **Test result:** Frontend `tsc --noEmit` & `vite build` passed.
- **Remaining dependency:** None.

---

## Buyer & B2B Procurement Functions Audited
- **Account & Business Profile:** `BuyerBusinessProfileTab.tsx` (`/api/buyer-profile`), security/MFA (`AccountSecurityTab.tsx`).
- **Search, Discovery, Product Details, Cart, Wishlist, Compare:** `Home.tsx`, `SearchResults.tsx`, `ProductDetail.tsx`, `Cart.tsx`, `Wishlist.tsx` (verified clean recovery in `routes_smoke.test.tsx`), `Compare.tsx`.
- **Checkout & Payments:** `Checkout.tsx` supporting COD (capped `COD_MAX_ORDER_AMOUNT`), Direct UPI UTR verification, Razorpay modal, and Cashfree gateway session + loyalty/coupons/GSTIN billing.
- **RFQs, Quotations, Negotiations, POs, B2B Cost Centers:** `PostBuyRequirement.tsx`, `QuotationsCompare.tsx`, `B2BProcurementTab.tsx`, `ChatPage.tsx`, `SharedQuotationPage.tsx`, `openInvoicePdf` (`GET /api/orders/:id/invoice`).
- **Mobile Navigation Bug Also Fixed (`LoginScreen.js`):** Mobile OTP verify in `mobile/src/screens/LoginScreen.js` updated to call `navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Main')`.
