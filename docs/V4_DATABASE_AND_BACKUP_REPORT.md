# BharathMart V4 — Database, Performance & Backup Recovery Report

**Database Engine:** PostgreSQL 16/18 (`bharathmart_v2_dev` verified locally; `pgvector/pgvector:pg16` in Docker Compose)  
**ORM & Migrations:** Prisma v5.22.0 (`56` applied migrations, zero drift against `schema.prisma`)  
**Backup & Restore Test Date:** 2026-12-05

---

## 1. Connectivity, Pool & Schema Verification
- **Connection Pool (`backend/src/lib/prisma.ts`)**: Enforces `connection_limit=20&pool_timeout=30` automatically if omitted from `DATABASE_URL`, includes slow-query warning logger (`>= 200ms`), and fails closed in `NODE_ENV=production` when `DATABASE_URL` is missing.
- **Migrations Status**: `npx prisma migrate deploy` and `npx prisma validate` pass with `56` applied migrations up to and including `20261205120000_bharathmart_v3_ops_automation`.
- **PostgreSQL Extensions**: Required extensions `pgvector` and `pgcrypto` documented for Railway provisioning (`docker-compose.yml` uses `pgvector/pgvector:pg16`).
- **Privacy / Deletion Compliance**: `POST /api/privacy/delete-account` scrubs PII (password-confirmed soft-delete preserving financial/order audit integrity) and clears active sessions, refresh tokens, push tokens, and notification preferences.

---

## 2. Phase 12 Live Backup & Isolated Scratch Restore Verification
Executed cleanly against an isolated scratch PostgreSQL database (`test_backup_restore.js`):
- **Backup Snapshot Created**: ID `cmxa39ih70000kxtybul8iz04` (`FULL_DB` via `pg_dump`)
- **Backup Size**: `1,499,248` bytes (`COMPLETED`)
- **SHA-256 Digest Verified**: `6a43513656f5dc3b` (prefix logged cleanly)
- **Scratch Restore Verification**: Restored cleanly into a temporary PostgreSQL database -> **123 tables verified**, then dropped scratch DB cleanly without touching dev/prod databases.
- **RBAC Protection**: Database backup creation, test-restore triggers, and retention pruning (`POST /api/admin/v3/backups*`) locked strictly to `SUPER_ADMIN`.

---

## 3. Phase 18 Observed API Latency & Concurrency Measurements
Measured over HTTP (`127.0.0.1:4029` -> PostgreSQL `bharathmart_v2_dev`, 10 samples per endpoint, `200 OK`):

| Endpoint | Observed Status | P50 Latency | P95 Latency | Max Latency |
|---|---|---|---|---|
| `GET /api/health/ready` | `200 OK` | `4.5 ms` | `6.1 ms` | `6.1 ms` |
| `GET /api/products` | `200 OK` | `16.9 ms` | `26.6 ms` | `26.6 ms` |
| `GET /api/admin/stats` | `200 OK` | `29.3 ms` | `106.3 ms` | `106.3 ms` |
| `GET /api/admin/v3/command-center` | `200 OK` | `36.8 ms` | `38.0 ms` | `38.0 ms` |
| `GET /api/admin/v3/reconciliation/summary` | `200 OK` (`FINANCE_ADMIN`) | `9.0 ms` | `14.2 ms` | `14.2 ms` |
| `GET /api/admin/v3/bi` | `200 OK` | `17.8 ms` | `25.8 ms` | `25.8 ms` |
| `GET /api/seller-tasks/today` | `200 OK` | `21.0 ms` | `28.6 ms` | `28.6 ms` |
| `GET /api/buyer-assistant/hub` | `200 OK` | `10.6 ms` | `14.1 ms` | `14.1 ms` |

- **Concurrency Stress Check**: 3 simultaneous `POST /api/orders/checkout` requests competing for `2` units of stock resolved via atomic conditional DB decrement + `StockReservation` -> **exact `1` winner, `0` oversell, remaining stock = `0`**.

---

## 4. Documented Recovery Runbook
1. **Routine Automated Snapshot**: Enable daily cron or `SUPER_ADMIN` manual trigger (`POST /api/admin/v3/backups` or `scripts/backup-db.ps1` / `scripts/backup-db.sh`).
2. **Pre-Release Restore Drill**: Run `POST /api/admin/v3/backups/:id/test-restore` as `SUPER_ADMIN` (never against production directly).
3. **Production Disaster Recovery**:
   - `SUPER_ADMIN` enables maintenance mode (`POST /api/admin/system/maintenance` with `{ active: true }`).
   - Verify SHA-256 of verified dump file, restore into target Railway PostgreSQL database with `psql < backup.sql`.
   - Validate `npx prisma migrate status` and disable maintenance mode only after `GET /api/health/ready` passes.
