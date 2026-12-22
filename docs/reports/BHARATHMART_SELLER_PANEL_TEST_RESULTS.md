# BHARATHMART — SELLER PANEL TEST RESULTS

**Scope:** `/dashboard/seller` (`SellerDashboard.tsx`, `SellerLayout.tsx`, and 28 components under `frontend/src/components/seller/`).

---

## 1. Execution Evidence Summary
- **Chrome CDP Live Session (`retail.seller@technomart.local`, `task-722`):**
  - Login redirect landed cleanly on `/dashboard/seller` (`UI-SELLER-LOGIN-REDIRECT: true`).
  - **All `16 / 16` Seller tabs** (`overview`, `products`, `orders`, `returns`, `profile`, `facility`, `payoutAccount`, `statements`, `pricing`, `leads`, `warehouse`, `bulkUpload`, `analytics`, `subscription`, `apiKeys`, `notifications`) rendered cleanly with `0` console errors and `0` HTTP 500s.
  - **Location Pricing Editor UI (`UI-SELLER-LOC-PRICE: true`):** Verified adding `Maharashtra` + `₹950` in `/dashboard/seller?tab=products` rendered the region price chip inside the product form.
- **Live API + DB End-to-End Operations (`qa_api_db_suite.mjs` + Backend Vitest):**
  - `SEL-01`: Unverified seller blocked from creating products (`403 SELLER_NOT_VERIFIED`).
  - `SEL-02`: Private KYC upload (`POST /api/uploads/verification-doc`) stored cleanly into `/api/uploads/private/...`; guest (`401`) and unrelated buyer (`403`) blocked; seller owner (`200`) and admin (`200`) permitted.
  - `SEL-03`: Bank details (`PUT /api/sellers/me/payout-account`) persisted to `SellerPayoutAccount.accountNumberEnc` with plaintext absent from DB column (AES-256-GCM encryption verified).
  - `SEL-04`: Verified B2C seller created product (`POST /api/products`, realistic pricing check passed -> `PENDING`), Admin activated it (`ACTIVE`), and rival Seller B attempt to `PUT /products/:id` rejected (`403`).
  - `SEL-05`: Bulk CSV invalid column test (`POST /api/bulk-upload/products`) returned clean validation handling without 500.
  - **Order Lifecycle & Pre-Dispatch Cancel Refund:** Seller `PATCH /api/orders/:id/status` (`CONFIRMED -> SHIPPED -> DELIVERED`) and `PATCH /api/returns/:id/approve|picked-up|inspect|refund` verified end-to-end against Postgres (`GstCreditDebitNote` generated, stock restored). Cross-seller status change blocked (`403`).
  - **API Key Governance & Variant IDOR:** Verified in `v7_launch_assurance.test.ts` and `v9_audit_hardening.test.ts` (**PASS**).

## 2. Fixes Applied & Re-Verified
- **Company Profile Private KYC Viewer (`CompanyProfileTab.tsx`):** Fixed 401 when opening submitted KYC doc by replacing raw `<a>` with authenticated `openProtectedFile(api, verification.docUrl!)`.
- **Seller Location Pricing UI (`SellerDashboard.tsx`):** Added city/state override rows to Add/Edit Product form wired to `locationPrices`.
- **Order Status Error Banner (`SellerDashboard.tsx`):** Added `try/catch` + `orderActionError` banner in `updateOrderStatus`.
- **Pre-Dispatch Seller Cancel Concurrency & Refund (`order.routes.ts`):** Added atomic `tx.order.updateMany` + refund & ledger orchestration when seller cancels an already-paid order.
