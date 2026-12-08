# BharathMart — Final Monitoring & Alerting Report

**Audit Date:** 2026-12-08  
**Modules Audited:** `backend/src/services/observability.service.ts`, `backend/src/services/integrationHealth.service.ts`, `backend/src/routes/health.routes.ts`, `backend/src/routes/v3Ops.routes.ts`, `frontend/src/components/admin/SystemOpsTab.tsx`

---

## 1. Telemetry & SRE Controls Verified
- **Health & Readiness Endpoints**: `GET /api/health` (live), `GET /api/health/ready`, `GET /api/health/status` (public status summary).
- **Metrics & SLOs**: Request ring buffer tracks uptime %, RPM throughput, P50/P95/P99 HTTP latency, 4xx/5xx error rates, DB latency (`pg_stat_activity`), active connections, queue depth, dead-letter jobs, Node heap/RSS memory, CPU %, integration probes (`database`, `redis`, `razorpay`, `cashfree`, `shiprocket`, `smtp`, `clamav`, `ai-*`), and configurable `SloDefinition` + `SloMeasurementSnapshot` error budgets.
- **Automated Incident Management & Alerting**: DB-driven `AlertRule`s with cooldown protection emit `SystemAlert`s and auto-create `SreIncident` records (`OPEN -> ACKNOWLEDGED -> MITIGATED -> RESOLVED -> POSTMORTEM_COMPLETE`) tracking MTTA, MTTR, RCA, and preventive actions.
- **Non-Financial Synthetic Journeys**: Periodic 15-minute `runSyntheticJourneys()` verifies core login/search/cart/checkout-readiness/seller/admin/DB paths cleanly without triggering live payments or shipments.

## 2. Production Operational Recommendations
- Configure external uptime webhook/Slack/PagerDuty alert sinks and central log shipping (e.g., Railway log drain to BetterStack/Datadog/Grafana Loki) for out-of-process alerting if the API container restarts.
