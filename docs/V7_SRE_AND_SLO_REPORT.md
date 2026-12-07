# BharathMart V7 — Site Reliability Engineering (SRE) & SLO Report

## 1. Scope & Existing Modules Reused
Instead of building an isolated SRE backend, V7 extended the existing V3/V4 observability stack:
- `backend/src/services/observability.service.ts` — Extended HTTP latency ring buffer, P95/P99 percentile calculation, per-minute throughput (`rpm`), DB/worker/external provider health probing, and V7 SLO/Synthetic/Capacity engines.
- `backend/src/routes/v3Ops.routes.ts` — Extended Admin Operations Command Center API (`/api/admin/v3/*`).
- `backend/src/routes/health.routes.ts` — Extended public status summary (`GET /api/health/status`) alongside live/ready probes.
- `backend/src/jobs/v3AutomationScheduler.ts` — Scheduled periodic synthetic journeys (every 15 minutes) and capacity snapshots.
- `frontend/src/components/admin/SystemOpsTab.tsx` — Extended Admin System Operations UI with SLIs/SLOs, Synthetics, Capacity, and Launch Assurance views.

## 2. Database Models Added (`backend/prisma/schema.prisma`)
- `SloDefinition`: Configurable SLI targets (`availability`, `latency_p95`, `latency_p99`, `error_rate`, `job_processing`, `notification_delivery`, `payment_availability`), target value, warning threshold, evaluation window (`windowMinutes`), and status.
- `SloMeasurementSnapshot`: Time-series evaluation records storing measured SLI value, remaining error budget percentage, and status (`HEALTHY`, `AT_RISK`, `BREACHED`).
- `SyntheticCheckRun`: Records automated non-financial journey check outcomes, duration (`durationMs`), failure details, and environment metadata.
- `CapacitySnapshot`: Captures active Node heap/RSS memory, CPU usage percentages, PostgreSQL active/pool database connections, table/database storage size, Redis connectivity/memory status, background queue depth, API throughput (`rpm`), and generated capacity alerts/recommendations (manual approval required — zero auto-scaling of paid infra).

## 3. Service Level Indicators & Objectives
Implemented in `observability.service.ts` and exposed via `GET /api/admin/v3/sre/slos`, `POST /api/admin/v3/sre/slos`, and `POST /api/admin/v3/sre/slos/evaluate`:
- Tracks Availability %, P95 and P99 API latency, HTTP error rate %, PostgreSQL response time, Background queue processing latency & worker availability, failed scheduled jobs, notification delivery readiness, and payment integration readiness.
- Error budget burn status transitions (`HEALTHY` / `AT_RISK` / `BREACHED`) persisted in `SloMeasurementSnapshot`.

## 4. Non-Financial Synthetic Monitoring
Implemented `runSyntheticJourneys()` in `observability.service.ts` and exposed via `GET /api/admin/v3/sre/synthetics` and `POST /api/admin/v3/sre/synthetics/run`:
- Executes non-financial read/readiness checks covering:
  - Buyer login readiness
  - Product search
  - Product details
  - Cart operations readiness
  - Checkout readiness (non-transactional)
  - Seller login & Seller order access readiness
  - Admin dashboard readiness
  - API health & Database readiness
- **Safety guarantee**: Synthetic tests NEVER trigger real Razorpay/Cashfree payments, real payouts, or real Shiprocket shipments.

## 5. Verification Status
- `backend/tests/v7_launch_assurance.test.ts` (5/5 tests passing) verified SLO creation/evaluation, non-financial synthetic journey execution, and capacity snapshot collection against `bharathmart_v2_dev`.
- Redis, live payment gateway webhooks, and external SMS/SMTP probes accurately report degraded/unconfigured when their environment credentials are absent rather than fabricating healthy metrics.
