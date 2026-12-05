# BharathMart V3 — Enterprise Reliability & Recovery Report

**Repository:** `C:\samp`  
**Date:** 2026-12-05  

---

## 1. Reliability & Fault-Tolerance Architecture

| Failure Domain | V2 Risk | V3 Mitigation Implemented |
|---|---|---|
| **Background Job Loss** | `taskQueue.ts` held jobs only in process RAM; process crash lost in-flight tasks. | Durable PostgreSQL `BackgroundJob` table with priority ordering, exponential backoff retries, `timeoutMs` enforcement, `WorkerHeartbeat`, stale-lock lease recovery (`recoverStaleLockedJobs`), `DeadLetterJob` retention, and safe manual replay. |
| **Dual-Write / Notification Loss** | Order/payment DB commits could succeed while async notifications or webhooks failed silently. | Transactional `OutboxEvent` written inside the same Prisma `$transaction` as `Order` creation and dispatched asynchronously with retry tracking (`outbox.service.ts`). Seller webhooks routed through durable `WEBHOOK_DELIVERY` jobs. |
| **Multi-Replica Cron Duplication** | `node-cron` jobs (`boostExpiry`, `subscribeAndSaveBilling`) ran uncoordinated across instances. | PostgreSQL `CronLease` distributed lock (`withCronLease`) ensures only one instance executes each scheduled sweep per lease window. |
| **Inventory Overselling & Ghost Holds** | Concurrent checkout race risks; abandoned unpaid online/UPI checkouts held stock indefinitely. | Conditional `updateMany({ where: { id, stock: { gte: qty } } })` + `StockReservation` (15m TTL) + minute-by-minute `expireStaleStockReservations()` restoring `Product`/`Variant`/`Offer` & `InventoryBalance` and cancelling unpaid `PLACED` orders. |
| **Duplicate Webhooks & Refunds** | Repeated Razorpay/Cashfree webhook deliveries lacked event deduplication; failed gateway refunds silently marked orders `REFUNDED`. | `WebhookEventLog` (`idempotencyKey` unique) deduplicates replays; `executeOrderRefund` returns `ok: boolean` and raises `CRITICAL` `OpsAlert` on failure without falsely marking orders `REFUNDED`. |
| **Privilege Escalation & Self-Approval** | `switch-role` allowed self-promotion to `ENGINEER`/`CLIENT`/`SUPPLIER`/`DISTRIBUTOR`; no separation of duties on payouts/refunds. | Self-service `switch-role` restricted to `BUYER`/`SELLER` (logs `SecurityEventLog` on escalation attempts); `ApprovalRequest` enforces `initiatorId !== approverId` on financial/high-risk actions. |
| **Backup Reliability** | `backup-db.ps1` silently wrote a 4-line simulation file if `pg_dump` was missing; zero restore testing existed. | `backup.service.ts` + `backup-db.ps1` fail explicitly without `pg_dump`; `BackupSnapshot` records SHA-256 checksums, and `testBackupRestoration` restores full dumps into a temporary PostgreSQL database to verify table integrity before dropping the scratch DB. |

## 2. Observability & Self-Monitoring (Phase 11)
- **Correlation Propagation**: `src/lib/logger.ts` uses Node `AsyncLocalStorage` (`runWithCorrelation`) paired with `requestIdMiddleware.ts` (`X-Request-Id`, `X-Correlation-Id`, `X-Response-Time`) so HTTP requests, structured JSON logs, telemetry rows, background jobs, and workflow executions share a traceable correlation ID while automatically redacting sensitive keys (`password`, `secret`, `token`, `apiKey`, `panNumberEnc`, `accountNumberEnc`).
- **Health Endpoints**:
  - `GET /api/health/live`: Process uptime, PID, RSS/heap memory.
  - `GET /api/health/ready`: Active PostgreSQL `SELECT 1`, Redis `ping` (if configured), `uploads/` write-read-delete storage probe, and maintenance gate state.
  - `GET /api/health/metrics` (`ADMIN` / `SUPER_ADMIN` protected): Process/OS CPU & memory, 5-minute HTTP P50/P95 latency & error rate, durable background queue counts, and open `OpsAlert` count.
- **Automated Self-Monitoring Rules (`evaluateSelfMonitoringRules`)**: Evaluates DB availability, 5xx error rate (>5%), P95 latency (>2000ms), queue backlog (>100 pending), and repeated DLQ failures (>=5), raising deduplicated `OpsAlert` entries automatically.

## 3. Recovery Procedures
1. **Dead-Letter Job Recovery**: Open Admin Panel -> `Jobs, Outbox & Health` -> inspect `DeadLetterJob` error message -> fix root cause -> click **Replay Safely** (`POST /api/admin/v3/jobs/:dlqId/replay`).
2. **Stuck Worker Lease Recovery**: Automatically reclaimed after 2 minutes by `recoverStaleLockedJobs()` on worker ticks, or triggered immediately via `POST /api/admin/v3/jobs/drain`.
3. **Database Disaster Recovery**:
   - Create snapshot: `POST /api/admin/v3/backups` (`FULL_DB` or `CONFIG_SNAPSHOT`) or run `scripts/backup-db.ps1` / `scripts/backup-db.sh`.
   - Verify integrity before relying on any backup: `POST /api/admin/v3/backups/:id/test-restore` (verifies SHA-256 and restores into a scratch DB).
   - Production restore: restore verified `.sql` dump via `psql` into a clean target database after placing API in maintenance mode (`POST /api/admin/system/maintenance`), then run `npx prisma migrate status`.
4. **Failed Refund / Unmatched Payment Recovery**: Navigate to Admin Panel -> `Command Center` or `Reconciliation & Ledger` -> inspect `FAILED_REFUND` / `UNMATCHED_ORDER` / `DELAYED_CONFIRMATION` -> verify gateway dashboard -> resolve with audit note and compensating `ADJUSTMENT` ledger entry (`POST /api/admin/v3/reconciliation/records/:id/resolve`).
