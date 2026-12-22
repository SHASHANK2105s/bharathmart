# BHARATHMART — API TEST RESULTS

**Total Backend Route Files:** `91` modules in `backend/src/routes/`  
**Total HTTP Route Handlers Discovered:** `673` endpoints  
**Verification Execution Modes:**
1. **Live Express Server + Isolated PostgreSQL 18 (`qa_api_db_suite.mjs`):** `40 / 40` end-to-end multi-user assertions **PASSED**.
2. **Backend Vitest Integration & Unit Suites (`task-691`, Live PG18):** **`21 / 21` test files passed (`130 / 130` tests passed, `0` failed, `0` skipped)**.
3. **Standalone Domain Scripts (`task-691`, Live PG18):** BuyBox (`5 / 5` passed), Media Filtration (`17 / 17` passed).

---

## 1. Domain Coverage Breakdown
| API Domain | Key Endpoints Exercised Live | Valid / Invalid / Auth / IDOR Assertions | Outcome |
|---|---|---|---|
| **Auth & Session Security** (`auth.routes.ts`) | `/register`, `/login`, `/otp/request`, `/otp/verify`, `/refresh`, `/me`, `/switch-role`, `/logout` | Valid signup `201`, dup email `409`, missing agent phone `400`, wrong pass `401`, wrong OTP `401`, refresh rotation + replay `401`, role escalation `403`, banned user `403`, guest `401` | **PASS** |
| **Catalog, Search & Pricing** (`product.routes.ts`, `category.routes.ts`, `aiSearch.routes.ts`, `aiMajor.routes.ts`) | `GET /categories`, `POST /products`, `PUT /products/:id`, `GET /products?q=`, `GET /products/:id/pricing-preview`, `POST /ai-search/search`, `POST /ai/v5/compatibility/check` | Unverified seller `403`, AI price realism `422` caught unrealistically low ₹1k machinery price, cross-seller edit IDOR `403`, SQLi query safe `200`, Contract > Location > Slab > Base precedence `200`, offline AI fallback `200` (after CORS loopback fix) | **PASS** |
| **Cart, Wishlist, Addresses** (`cart.routes.ts`, `wishlist.routes.ts`, `address.routes.ts`) | `POST/GET/DELETE /wishlist/:productId`, `POST /cart/items`, `POST /addresses` | Negative qty `400`, B2B product in B2C cart `400`, bad PIN/phone `400`, valid persistence `201` | **PASS** |
| **Orders, Payments, Webhooks & Invoices** (`order.routes.ts`, `payment.routes.ts`, `reconciliation.routes.ts`) | `POST /orders/checkout`, `POST /orders/:id/cancel`, `PATCH /orders/:id/status`, `GET /orders/:id/invoice`, `POST /orders/webhook/razorpay` | COD > ₹50k `400`, paid cancel refund + ledger reversal `200`, cross-seller status `403`, cross-buyer invoice `403`, `%PDF` valid stream, 5x parallel stock race (`2` ok / `3` rejected), duplicate webhook idempotency | **PASS** *(mock/simulated payment gateways)* |
| **Returns, Disputes & Refunds** (`returns.routes.ts`, `dispute.routes.ts`) | `POST /returns`, `PATCH /:id/approve|picked-up|inspect|refund` | Full RMA flow, over-claim blocked, atomic double-refund lock, GST Credit Note created | **PASS** |
| **B2B Procurement & Portals** (`buyerProfile.routes.ts`, `inquiry.routes.ts`, `quotation.routes.ts`, `b2bProcurement.routes.ts`, `industrialPortals.routes.ts`) | `PUT /buyer-profile/me`, `POST /inquiries`, `POST /inquiries/:id/quotations`, `PATCH /quotations/:id/accept`, `POST /quotations/:id/convert-to-order`, `GET /quotations/:id/proforma`, `PATCH /portal/service/ticket/:id/status` | Bad GSTIN `400`, Proforma `%PDF` `200`, cross-buyer quote `403`, pending agent `403`, approved agent `200` | **PASS** |
| **Uploads & Private KYC** (`upload.routes.ts`, `bulkUpload.routes.ts`, `seller.routes.ts`) | `POST /uploads/verification-doc`, `GET /uploads/private/:file`, `PUT /sellers/me/payout-account`, `POST /bulk-upload/products` | Guest `401`, unrelated buyer `403`, owner/admin `200`, encrypted bank `accountNumberEnc`, bad CSV safe | **PASS** |
| **Admin, Support, RBAC & V3–V7 Ops** (`admin.routes.ts`, `adminV2.routes.ts`, `support.routes.ts`, `v3Ops.routes.ts`, `teamApproval.routes.ts`, `v6/*.routes.ts`) | `/admin/sellers/*`, `/admin/products/*`, `/admin/users/:id/ban`, `/support`, `/admin/v3/jobs`, `/backups`, `/security-events`, `/v6/*` | `panel_rbac_parity.test.ts` + `v6_enterprise_panels.test.ts` + `v7_launch_assurance.test.ts` | **PASS** |

**Transparency Note:** While all high-risk workflows, CRUD resources, RBAC boundaries, and 130 Vitest assertions executed against real PostgreSQL handlers, individual trivial read/update sub-endpoints among the `673` total handlers (such as static banners/marketing V5 variants not hit individually in `qa_api_db_suite.mjs`) rely on `tsc` + route middleware tests rather than individual negative payload fuzzing per endpoint.
