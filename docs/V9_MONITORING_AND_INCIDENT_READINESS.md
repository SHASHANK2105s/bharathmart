# V9 Monitoring, Alerting & Incident Readiness Report

**Modules Verified & Extended:** `backend/src/services/observability.service.ts`, `backend/src/routes/v7Ops.routes.ts`, `backend/src/services/commandCenter.service.ts`, `backend/src/services/integrationHealth.service.ts`

---

## 1. Software Telemetry & Self-Monitoring State
- **Health Endpoints:**
  - `GET /api/health` (DB ping, uptime, dependency status)
  - `GET /api/v7/ops/status` (public service status feed)
  - Internal SRE SLO/SLI evaluator (`observability.service.ts` checks P95/P99 latency, 5xx error rates, DB latency, memory RSS, dead-letter queue size).
- **V9 External Alerting Upgrade (`dispatchExternalAlert`):**
  - Previously, `raiseOperationalAlert` persisted `OpsAlert` records only inside PostgreSQL.
  - V9 added non-blocking outbound JSON webhook delivery when `ALERT_WEBHOOK_URL` is configured, protected by `isSafeRemoteUrlAsync` SSRF validation and tested in `backend/tests/v9_production_activation.test.ts`.

## 2. Production Incident Configuration Required (External)
1. Provision an external **Uptime Monitor** (BetterStack / UptimeRobot / Pingdom) polling `https://bharathmart.in/api/health` every 60 seconds with email/SMS/Slack paging.
2. Create a Slack Incoming Webhook or PagerDuty Events bridge and set `ALERT_WEBHOOK_URL` in Railway Backend Variables so critical runtime `OpsAlert` events page on-call engineers immediately.
3. Follow the rollback procedure if post-deploy 5xx error rate exceeds 2% or migrations fail: revert Railway Backend/Frontend deployment to previous healthy snapshot, restore DB snapshot if destructive schema change occurred (avoid destructive migrations without down-safe window).
