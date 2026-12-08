# PENDING 03 — Redis Activation & Background Job Processing

**Inspected Modules:** `backend/src/lib/redis.ts`, `backend/src/services/jobQueue.service.ts`, `backend/src/services/cronLock.service.ts`, `backend/src/index.ts`

## 1. Is Redis Mandatory for Current Operation?
- **No for single-instance durability, YES for multi-replica rate-limit & OTP sync.**
- **Existing PostgreSQL Alternative:**
  - `jobQueue.service.ts` implements durable job queueing (`backgroundJob` + `deadLetterJob`), worker lease recovery (`STALE_LOCK_MS = 120000`), exponential retry backoff, and DLQ `raiseOperationalAlert` directly on **PostgreSQL**.
  - `cronLock.service.ts` (`withCronLease`) uses transactional PostgreSQL leases (`CronLease`) to prevent duplicate billing/reconciliation sweeps across replicas.
  - `lib/redis.ts` cleanly returns `null` when `REDIS_URL` is unset (`lazyConnect: true`, `maxRetriesPerRequest: 1`) so health/runtime degrade gracefully without crashing.

## 2. Graceful Shutdown & Runtime Lifecycle Verified
- `backend/src/index.ts` lines 380–407 register `SIGTERM` and `SIGINT` handlers that close `httpServer`, call `stopV3OperationsRuntime()`, run `prisma.$disconnect()`, and execute `redis.quit()` cleanly within a 10s drain window.

## 3. Production Activation Actions (External)
1. Provision Railway **Redis 7** service and wire private `REDIS_URL` (with `default:<password>@redis.railway.internal:6379`).
2. Verify `/api/health` transitions Redis check from `"Redis unconfigured (graceful fallback active)"` to live `PONG`.
3. Exercise one background retry -> DLQ -> recovery trace via Operations Command Center once live DB + Redis are active.
