# V9 Redis & Background Job Processing Report

**Modules Inspected:** `backend/src/lib/redis.ts`, `backend/src/services/jobQueue.service.ts`, `backend/src/services/cronLock.service.ts`

---

## 1. Architecture & Fallback Assessment
- **Durable Background Job Queue (`jobQueue.service.ts`):** Backed cleanly by **PostgreSQL** (`backgroundJob` and `deadLetterJob` models), using `WORKER_ID` row-locking, stale lock recovery (`STALE_LOCK_MS = 2 * 60 * 1000`), bounded retries with exponential backoff, and operational dead-letter alerting (`raiseOperationalAlert`).
- **Distributed Cron Leases (`cronLock.service.ts`):** Uses `withCronLease` over PostgreSQL `CronLease` table inside transactional updates so multi-replica deployments never double-execute subscription billing or reconciliation sweeps.
- **Redis (`redis.ts`):** Optional at boot (`REDIS_URL` unset returns `null` safely with graceful degradation for single-instance operation). In multi-replica production deployments, provisioning Redis enables synchronized distributed OTP rate-limiting and fast cache invalidation (`cacheGet` / `cacheSet` / `cacheInvalidate`).

## 2. Production Activation Actions
1. Provision Railway **Redis 7** plugin and wire `REDIS_URL` to backend service.
2. Monitor dead-letter queue count via Operations Command Center (`/api/ops/jobs` and `/api/v7/ops/status`).
3. Keep `WORKER_ID` distinct per Railway replica (`os.hostname()-pid` default already guarantees per-container uniqueness).
