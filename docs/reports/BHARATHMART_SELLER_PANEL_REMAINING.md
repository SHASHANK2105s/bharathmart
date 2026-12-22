# BHARATHMART — SELLER PANEL AUDIT & REMAINING FINDINGS

**Routes:** `/dashboard/seller`, `/dashboard/products` (redirect), `/products/manage` (redirect)  
**Components:** `frontend/src/pages/SellerDashboard.tsx`, `frontend/src/components/seller/SellerLayout.tsx`, plus 28 modular tabs under `frontend/src/components/seller/`.

---

## Issue Records

### SEL-01 — Seller Submitted KYC Document Link Returns 401 (`P0` Fixed)
- **Panel:** Seller Panel (Store Profile & KYC)
- **Page and route:** `/dashboard/seller?tab=profile` (`frontend/src/components/seller/CompanyProfileTab.tsx`)
- **Exact option or button:** `"View submitted document"` link
- **Existing implementation:** `<a href={verification.docUrl} target="_blank" rel="noreferrer">`
- **Actual defect:** Files uploaded via `POST /api/uploads/verification-doc` store under `/api/uploads/private/:filename`, which rejects unauthenticated browser navigation with 401.
- **Root cause:** Plain `<a>` link lacked Bearer token propagation.
- **Fix applied:** Updated `"View submitted document"` to a button calling `openProtectedFile(api, verification.docUrl!)` and surfacing errors in `docError`.
- **Test result:** `openProtectedFile` verified in `panel_completion_regression.test.tsx`; frontend `tsc --noEmit` & `vite build` passed.
- **Remaining dependency:** Live upload test blocked on local Postgres + ClamAV daemon when `AV_SCAN_MODE=disabled` in prod simulation.

### SEL-02 — Pre-Dispatch Seller Cancellation Restored Stock Without Gateway Refund or Atomic Lock (`P0` Fixed)
- **Panel:** Seller Panel (Orders Fulfillment)
- **Page and route:** `/dashboard/seller?tab=orders` -> `PATCH /api/orders/:id/status` (`backend/src/routes/order.routes.ts`)
- **Exact option or button:** `"Cancel"` button (`updateOrderStatus(order.id, "CANCELLED")`)
- **Existing implementation:** Transaction called plain `tx.order.update(...)` without claiming `status: order.status`, incremented `tx.product.stock` without `{ not: null }`, and never invoked `executeOrderRefund` or `recordRefundLedger` for already-captured ONLINE/UPI orders.
- **Actual defect:** Cancelling a paid pre-dispatch order could race with buyer cancellation (double-restoring stock) and left buyers un-refunded in gateway & ledger records.
- **Root cause:** Pre-dispatch cancel path predated V6/V7 `executeOrderRefund` and `recordRefundLedger` shared helpers.
- **Fix applied:** Added atomic `tx.order.updateMany({ where: { id: req.params.id, status: order.status }, ... })` returning `409` on concurrent transition, guarded `tx.product.updateMany({ where: { id: item.productId, stock: { not: null } } })`, released `StockReservation`, and invoked `refundCancelledPaidOrder` (calling `executeOrderRefund` + `recordRefundLedger` + critical alert on gateway failure).
- **Test result:** Backend `tsc` build passed; `panel_rbac_parity.test.ts` verified paid cancel refund + ledger reversal path (`POST /api/orders/:id/cancel`). Live concurrent PostgreSQL transaction test pending running DB.
- **Remaining dependency:** PostgreSQL runtime (`localhost:15432`) for full DB E2E concurrency test.

### SEL-03 — Seller Order Transition Failures Swallowed Without UI Error Feedback (`P1` Fixed)
- **Panel:** Seller Panel (Orders)
- **Page and route:** `/dashboard/seller?tab=orders` (`frontend/src/pages/SellerDashboard.tsx`)
- **Exact option or button:** Order lifecycle transition actions (`Confirm`, `Shipped`, `Out for Delivery`, `Delivered`, `Cancel`) calling `updateOrderStatus`
- **Existing implementation:** `await api.patch(...)` with no `try/catch` or visible error state.
- **Actual defect:** Failed transitions (e.g. `409` conflict or courier/validation errors) failed as unhandled promise rejections with no banner shown to the seller.
- **Root cause:** Missing error boundary/state in `updateOrderStatus`.
- **Fix applied:** Wrapped `updateOrderStatus` in `try/catch`, added `orderActionError` state and red error alert banner above the order filter bar.
- **Test result:** Frontend `tsc --noEmit`, `vitest run` (`6 files / 22 tests passed`), and `vite build` passed.
- **Remaining dependency:** None.

### SEL-04 — `locationPrices` Missing Editor UI on Seller Product Form (`P1` Fixed)
- **Panel:** Seller Panel (Products / Pricing)
- **Page and route:** `/dashboard/seller?tab=products` (`frontend/src/pages/SellerDashboard.tsx`)
- **Exact option or button:** Add/Edit Product Form (`addProduct`, `startEditProduct`, `resetProductForm`)
- **Existing implementation:** Backend (`product.routes.ts` & `utils/b2bPricing.ts`) and TypeScript types (`Product.locationPrices?: Record<string, number> | null`) supported city/state unit price overrides, and Quote/Checkout resolved them, but `SellerDashboard.tsx` had no inputs to create, view, edit, or clear `locationPrices`.
- **Actual defect:** Sellers could not configure location-based pricing from the panel without raw API requests.
- **Root cause:** Field was added to backend/buyer pricing engine without a seller form section.
- **Fix applied:** Added `"Location-based pricing"` section (city/state input, INR/unit input, Add Region / Remove buttons) synced cleanly with `resetProductForm`, `startEditProduct`, and `addProduct` submission payload.
- **Test result:** Verified with `tsc --noEmit` & `vite build`; `routes_smoke.test.tsx` renders `SellerDashboard?tab=products`.
- **Remaining dependency:** Live Postgres round-trip save test pending DB startup.

---

## Seller Functions Audited
- **Dashboard & KPIs, Store Profile, Facility & Certifications, Payout Accounts, Statements, Pricing Intelligence, CRM Leads, Warehouse Expansion, Bulk Upload, Returns, Notifications, API Keys, Subscriptions:** All inspected across `SellerDashboard.tsx` and `components/seller/*.tsx`; backend APIs verified mounted under `/api/sellers`, `/api/products`, `/api/bulk-upload`, `/api/seller-finance`, `/api/warehouse`, `/api/returns`, `/api/seller-crm`, `/api/seller-tasks`.
- **Remaining Environment Dependencies:** Live Shiprocket token (for AWB/label generation in production), Razorpay Route / Cashfree payout KYC keys, and live S3/Cloudinary storage if not using local disk.
