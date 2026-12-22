# BHARATHMART — DATABASE AND DATA INTEGRITY REPORT

**Database Engine Tested:** Isolated PostgreSQL 18.4 cluster (`127.0.0.1:15432`) with `pgcrypto` enabled  
**Prisma Schema & Migrations:** `5,074` lines in `backend/prisma/schema.prisma`; `60 / 60` migrations deployed via `npx prisma migrate deploy` with zero errors (`npx prisma validate` PASSED).  
**Seed Data Loaded:** `npm run seed` + `npm run seed:technopac` (`322` Technopac machines across `12` industrial categories + synthetic demo accounts).

---

## 1. Verified Schema, Relations & Financial Precision
1. **Migration Gracefulness:** `20260818140000_ai_search_intelligence` includes safe fallback handling when `pgvector` extension is absent on standard PostgreSQL builds; all remaining 59 migrations + core tables deployed cleanly.
2. **Encryption at Rest (`SellerPayoutAccount`):** Verified directly via Prisma lookup after `PUT /api/sellers/me/payout-account`: plaintext `123456789012` is NOT present in `accountNumberEnc` (AES-256-GCM authenticated ciphertext verified in both `encryption.test.ts` and `qa_api_db_suite.mjs`).
3. **Money & GST Integrity (`FinancialLedgerEntry`, `GstCreditDebitNote`):**
   - Double-entry ledger balance enforced on checkout capture, UPI verification (`final_production_audit.test.ts`), return refund (`B2C-08`), and **newly repaired pre-dispatch order cancel refund (`B2C-06`)**.
   - Idempotency keys (`grp_refund_cancel_<orderId>`, `ret_<returnId>`) prevent duplicate ledger entries across retries.
4. **Stock & Concurrency Guarantees (`CONC-01` & `v3_reliability_and_ops.test.ts`):**
   - Live concurrency test: `5` parallel `POST /api/orders/checkout` requests competing for `stock = 2` (`qty = 1` each) resulted in **strictly 2 succeeded orders and 3 rejections**, with final PostgreSQL `Product.stock === 0`.
   - `DB-01` invariant check across entire DB after all suites: **`prisma.product.count({ where: { stock: { lt: 0 } } }) === 0`**.
5. **Cross-Tenant Data Isolation (`B2B-03`, `SEC-01`, `SEC-02`, `B2C-07`, `B2B-04`):**
   - `NegotiatedContractPrice` scoped by `buyerProfileId + sellerId + productId`; Buyer 1's ₹17,500 contract rate never leaked to Buyer 2 (`pricing-preview` returned ₹22,000 slab).
   - Return over-claim prevention and atomic double-refund lock (`returnRequest.updateMany`) verified in `v7_launch_assurance.test.ts`.
