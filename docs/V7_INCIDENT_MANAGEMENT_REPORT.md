# BharathMart V7 — Incident Management Report

## 1. Existing Modules Reused & Extended
- Reused V3 `AlertRule`, `SystemAlert`, and Operations Command Center (`backend/src/services/commandCenter.service.ts`, `backend/src/routes/v3Ops.routes.ts`).
- Reused V6 Security Incident patterns where applicable, separating SRE operational availability incidents from Security incidents while cross-linking in the Command Center.

## 2. Database & API Implementation
- **Model**: `SreIncident` added in `backend/prisma/schema.prisma` (`20261207180000_bharathmart_v7_launch_assurance`).
- **Automated Incident Creation**: In `observability.service.ts`, breached DB-driven `AlertRule` thresholds (respecting configured cooldown windows) and synthetic/SLO breaches can automatically open an `SreIncident` without flooding duplicate alerts.
- **Lifecycle Fields**:
  - `severity` (`SEV1`–`SEV4`)
  - `status` (`OPEN`, `ACKNOWLEDGED`, `MITIGATED`, `RESOLVED`, `POSTMORTEM_COMPLETE`)
  - `ownerId` / assignee, `acknowledgedAt`, `resolvedAt`
  - **Metrics**: Calculated Mean Time to Acknowledge (`MTTA`) and Mean Time to Resolve (`MTTR`)
  - **Timeline & RCA**: Structured timeline entries, recovery actions, resolution verification notes, Root Cause Analysis (`rcaSummary`), and preventive action items.
- **API Endpoints** (`backend/src/routes/v3Ops.routes.ts`):
  - `GET /api/admin/v3/sre/incidents` — Search, filter by severity/status, paginated list
  - `POST /api/admin/v3/sre/incidents` — Manual or automated incident creation
  - `PATCH /api/admin/v3/sre/incidents/:id` — Acknowledgement, escalation, mitigation/resolution, verification, RCA, and preventive action updates
- **UI**: Integrated into `frontend/src/components/admin/SystemOpsTab.tsx`.

## 3. Verification
- Covered in `backend/tests/v7_launch_assurance.test.ts` and `npm run build` / `npx vitest run` (all 17 backend test suites passing).
