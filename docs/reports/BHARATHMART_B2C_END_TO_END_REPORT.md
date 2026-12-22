# BHARATHMART — B2C END-TO-END TEST REPORT

**Journey Tested:** Homepage -> Discovery & Search -> Product Detail -> Wishlist -> Persistent Cart -> Address Book -> COD Cap / Mock Payment -> Fulfillment Lifecycle -> GST Invoice PDF -> Return & Refund + Credit Note + Pre-Dispatch Paid Cancel Refund.

---

## 1. Execution Results (`qa_api_db_suite.mjs` + Chrome CDP `task-722` + `final_production_audit.test.ts`)
1. **Discovery & Storefront Navigation (Chrome CDP):** Homepage `/`, `/search?q=vacuum` (with resilient keyword fallback when AI Python service is offline), `/deals`, `/compare`, `/wishlist`, `/products/:id`, `/sellers/:id` all rendered with `0` uncaught JS exceptions and `0` HTTP 500s.
2. **Product Detail -> Cart -> Checkout (`Chrome CDP` + `qa_api_db_suite.mjs`):**
   - Verified Buyer login (`buyer@technomart.local`) landed cleanly on `/dashboard/buyer`.
   - Clicked `"Add to Cart"` on B2C product detail -> loaded `/cart` (`2,997` chars) -> loaded `/checkout` (`2,954` chars).
   - Validated negative cart qty rejected (`400`), valid add persisted (`201`), Wishlist add/get/remove round-tripped (`201`/`200`).
3. **Address Validation (`B2C-03`):**
   - Valid 6-digit pincode (`641001`) + Indian mobile created (`201`); invalid pincode `123` / phone `111` rejected (`400`).
4. **Online Checkout + Pre-Dispatch Cancellation Refund (`B2C-05`, `B2C-06`):**
   - Stock decremented atomically `10 -> 8` on order placement.
   - Buyer cancellation before dispatch (`POST /api/orders/:id/cancel`) restored stock `8 -> 10`, triggered `executeOrderRefund` (`paymentStatus: "mock_refunded"`), created `grp_refund_cancel_<orderId>` rows in `FinancialLedgerEntry`, and dispatched notifications to both buyer and seller.
5. **COD Cap, Full Fulfillment, GST Invoice PDF & Return Refund (`B2C-07A`, `B2C-07`, `B2C-08`):**
   - COD checkout exceeding ₹50,000 cap rejected (`400`); ₹25,000 COD order succeeded (`201`).
   - Seller progressed order `PLACED -> CONFIRMED (MOCK Tracking assigned) -> SHIPPED -> DELIVERED`, awarding buyer `250` loyalty points.
   - `GET /api/orders/:id/invoice` returned valid `%PDF` binary stream for buyer and HTTP `403` for unrelated Buyer 2.
   - Buyer Return (`POST /returns`) -> Seller Approve -> Picked up -> Inspection Passed -> Refund (`PATCH /returns/:id/refund`) issued GST Credit Note (`GstCreditDebitNote`) and restored stock.
6. **Direct UPI UTR Flow (`final_production_audit.test.ts` + `v9_audit_hardening.test.ts`):** Verified duplicate UTR rejection (`409`) and atomic UTR capture ledger entries (`PASS`).
