# BharathMart Database & Migration Audit (`backend/prisma/schema.prisma`)

**Schema Scale Observed:** **`192` models**, **`42` enums**, **`306` `@@index` declarations**, **`22` `@@unique` constraints**, `5,074` lines, **`60` Prisma migrations** (`all applied and up to date` in local `bharathmart_v2_dev`).

---

## 1. Database Verification Results (Observed)
- `npx prisma validate`: **Passed**
- `npx prisma migrate status`: **`60 migrations found` — Database schema is up to date!**
- `npx prisma generate`: **Generated Prisma Client `v5.22.0`**
- **Development DB Synthetic Cleanliness:** Verified **0** `@bharathmart.test` synthetic users remaining (`20` seeded users, `12` sellers, `326` products, `7` inquiries, `0` orders, `0` DLQ).

## 2. Critical Schema & Financial Integrity Findings
1. **Binary `Float` Monetary Columns [P0 Structural Debt]**:
   - Newer accounting tables (`FinancialLedgerEntry.amountPaise`, `ReconciliationRecord.*Paise`, `GstCreditDebitNote.*Paise`) correctly use integer `Int` paise.
   - Core order/cart/escrow/product/quotation columns (`Order.totalAmount`, `OrderItem.price`, `Payment.amount`, `EscrowTransaction.*`, `Quotation.*`, `BuyerPurchaseOrder.*`) still store `Float` rupees—risking rounding drift if not converted through `utils/money.ts` integer-paise arithmetic. *Zero breaking schema migrations were added in this audit per safety rules.*
2. **Unconstrained Scalar Foreign Keys [P1]**:
   - Financial/ledger/warranty/compliance tables (`FinancialLedgerEntry`, `ReconciliationRecord`, `StockReservation`, `GstCreditDebitNote`, `WarrantyRegistration`, `WarrantyClaim`, `DataSubjectRequest`, `ApiKeyUsageLog`) store `orderId`/`sellerId`/`buyerId`/`productId` as plain strings without `@relation` constraints.
3. **Cascade-Delete Risks on Statutory Records [P1]**:
   - `Payment.order`, `EscrowTransaction.order`, `OrderShipment.order`, `BuyerPurchaseOrder`, `WarehouseSupplierPO`, `GoodsReceiptNote`, and `StockMovement` specify `onDelete: Cascade` instead of `Restrict`—risking accidental erasure of 8-year Indian tax/financial audit trails if parent records are hard-deleted rather than soft-deleted.
4. **Missing Hot Indexes [P2]**:
   - Unindexed hot FK/date columns identified (e.g., `SupportTicket.orderId/sellerId`, `WarrantyRegistration.orderId/productId`, `StockReservation.warehouseId`, `GstCreditDebitNote.returnRequestId`, and `createdAt` across high-growth operational tables).
5. **Unused Model (`ProductEmbedding`)**: Written directly via raw `pgvector` SQL by `ai-services/search` (requires `CREATE EXTENSION vector` on production Railway Postgres).
