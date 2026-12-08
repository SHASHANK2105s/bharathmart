# BharathMart — Final Database & Data Integrity Report

**Audit Date:** 2026-12-08  
**Engine & ORM:** PostgreSQL (local PG18 / Docker `pgvector/pgvector:pg16`) + Prisma ORM `^5.19.1`

---

## 1. Schema & Migration Verification
- **Command results observed (`bharathmart_v2_dev`)**:
  - `npx prisma validate` -> `The schema at prisma\schema.prisma is valid 🚀` (Exit `0`).
  - `npx prisma migrate status` -> `59 migrations found in prisma/migrations`, `Database schema is up to date!`.
  - Additive V7 migration [20261207180000_bharathmart_v7_launch_assurance](file:///C:/samp/backend/prisma/migrations/20261207180000_bharathmart_v7_launch_assurance/migration.sql) uses only safe additive `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, enum value additions, and `CREATE INDEX IF NOT EXISTS`. Zero destructive drops or resets.
- **Data Integrity Check**: Verified `Remaining synthetic users: 0` and `AccountingPeriods count: 0` in `bharathmart_v2_dev` after test runs completed.

## 2. Connection Pooling, Slow Query Observability & Indexes
- `backend/src/lib/prisma.ts`:
  - Enforces `DATABASE_URL` presence when `NODE_ENV === "production"` (throws startup configuration error if absent).
  - Appends `connection_limit=20&pool_timeout=30` if omitted from connection string.
  - Emits slow query warnings (`>= 200ms`) via `prisma.$on("query")` without printing parameter payloads.
  - `pg_stat_activity` observed `15 / 20` active connections under concurrent local benchmark load without exhaustion.
- Performance indexes verified across high-traffic tables (`User`, `RefreshToken`, `SellerPayoutAccount`, `Product`, `CartItem`, `Order`, `BackgroundJob`, `FinancialLedgerEntry`).

## 3. Financial Precision & Transaction Safety
- Integer-paise monetary arithmetic enforced via `backend/src/utils/money.ts` (`toPaise`, `fromPaise`, `percentOfPaise`, `multiplyPaise`) in `ledger.service.ts` and billing/settlement flows.
- Order checkout (`order.routes.ts`) executes atomic stock decrements (`where: { id, stock: { gte: qty } }`) inside `prisma.$transaction`, paired with `idempotencyKey` and `StockReservation` tracking (`stockReservation.service.ts`).
- `verify-upi` hardened in this audit with atomic conditional `updateMany` + single `ORDER_CAPTURE` immutable ledger entry (`idempotencyKey: ledger_cap_${order.id}`).
- `returns.routes.ts` enforces `FOR UPDATE` transactional quantity locking against concurrent return over-claims and atomic `PICKED_UP -> REFUNDED` claim preventing double-refunds.
- `AccountingPeriod` `LOCKED` guard in `ledger.service.ts` blocks mutating ledger entries inside closed fiscal periods.

## 4. Production Migration Command (Safe Runbook)
```bash
cd backend
npx prisma migrate deploy
```
*(Never run `prisma migrate reset` or `prisma db push --force-reset` against production.)*
