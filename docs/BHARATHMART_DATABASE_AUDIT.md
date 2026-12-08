# BharathMart — Database & Prisma Audit Report

**Date:** 2026-12-08  
**Engine / ORM:** PostgreSQL + Prisma `^5.19.1` (`@prisma/client 5.22.0`)

- **Migration Integrity**: `60 migrations` in `backend/prisma/migrations` deployed cleanly onto `bharathmart_v2_dev`; `npx prisma validate` exits `0`.
- **Latest Hybrid Migration**: `20261208100000_bharathmart_hybrid_catalogue_pricing` adds 9 nullable/defaulted columns on `"Product"` (`sku`, `manufacturer`, `countryOfOrigin`, `unitOfMeasurement`, `packagingDetails`, `warrantyMonths`, `leadTimeDays`, `isReturnEligible`, `locationPrices`) with zero destructive statements.
- **Transactional Safety & Precision**: Integer paise arithmetic (`money.ts`) used in `ledger.service.ts` & `order.routes.ts`; atomic stock decrements (`stock: { gte: qty }`), `FOR UPDATE` return quantity locking (`returns.routes.ts`), conditional double-refund claim, and `AccountingPeriod` `LOCKED` ledger guard verified.
- **Connection & Cleanup**: `connection_limit=20&pool_timeout=30` enforced automatically; `pg_stat_activity` peaked at `15/20` under benchmark load; synthetic test cleanup verified (`0` `@bharathmart.test` rows remaining).
