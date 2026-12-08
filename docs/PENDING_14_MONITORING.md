# PENDING 14 — Production Monitoring & Alerting Readiness

**Modules Verified & Updated:** `backend/src/services/observability.service.ts`, `backend/src/routes/health.routes.ts`, `backend/src/routes/v7Ops.routes.ts`, `backend/src/services/commandCenter.service.ts`, `backend/src/services/integrationHealth.service.ts`

## 1. Observed Telemetry & Alert Coverage
- **Endpoints Implemented:**
  - `GET /api/health` (DB query latency, Redis fallback status, uptime)
  - `GET /api/v7/ops/status` (public status summary)
  - Operations Command Center (`observability.service.ts` monitors API P95/P99 latency, 5xx HTTP errors, DB health, Redis state, queue retries/DLQ failures, payment/webhook/shipping/email/storage integration health via `integrationHealth.service.ts`, and AI microservice circuit fallbacks).
- **External Alert Forwarding Implemented in V9 (`dispatchExternalAlert`):**
  - Newly created `OpsAlert` records forward a structured JSON payload (`severity`, `category`, `title`, `description`, `drillDownPath`, `timestamp`) to `process.env.ALERT_WEBHOOK_URL` (5s timeout) gated by `isSafeRemoteUrlAsync` SSRF validation.
  - Verified in `backend/tests/v9_production_activation.test.ts` (loopback SSRF blocked + unconfigured graceful return).

## 2. External Monitoring Gaps (Must Provision Before Go-Live)
1. **No `ALERT_WEBHOOK_URL` Configured Yet:** Alerts are persisted inside PostgreSQL `OpsAlert` but do not currently reach a live Slack channel or PagerDuty incident rotation until `ALERT_WEBHOOK_URL` is set in Railway Variables and tested once with a synthetic non-critical alert.
2. **External Uptime Probe Needed:** Configure BetterStack / UptimeRobot (`1-minute` check on `https://bharathmart.in/api/health`) so complete server/DNS outages alert independently of the app container.

## 3. Incident Response Runbook Summary
- **API 5xx Spike / Crash Loop:** Check Railway deploy logs & `GET /api/health`; rollback Railway service to previous healthy deployment snapshot if error rate > 2%.
- **Payment / Shiprocket Webhook Failure:** Inspect `WebhookDelivery` / `IntegrationIncident` logs in Operations Command Center, trigger safe manual replay (`retry`), verify `RAZORPAY_WEBHOOK_SECRET` / `SHIPROCKET_WEBHOOK_SECRET`.
- **DB Exhaustion / Slow Queries:** Check connection pool settings (`connection_limit`), slow query warnings (`>= 200ms` logged automatically), and PostgreSQL CPU/IOPS metrics in Railway.
- **ClamAV Down:** Uploads to `/verification-doc` fail closed cleanly with `503` (zero unscanned leakage); restart ClamAV sidecar and verify port `3310`.
