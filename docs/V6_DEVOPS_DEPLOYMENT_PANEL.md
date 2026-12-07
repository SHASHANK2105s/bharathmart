# BHARATHMART V6 — DEVOPS & DEPLOYMENT PANEL

- **Business Owner:** `DEVOPS_ENGINEER` (with `SUPER_ADMIN` approval authority for Production releases)
- **Backend Route:** `backend/src/routes/devopsV6.routes.ts` (`/api/v6/devops/*`)
- **Frontend Component:** `frontend/src/components/admin/v6/DevOpsV6Panel.tsx`
- **Database Models:** `ReleaseRecord`, `DeploymentEvent`, `RecoveryRunbook`, `PlatformConfig`

## Implemented Capabilities
1. **Environment & Health Dashboard**: Aggregates Production vs Staging status, Backend uptime/latency/error rate, PostgreSQL connectivity and `_prisma_migrations` status, Redis status, AI sidecar health (`ai-core`, `ai-production`, `ai-recommendation`, `ai-search`), and on-demand TLS/SSL certificate expiry check (`probeSsl=1`).
2. **Release Governance**: Tracks release history, release notes, git commit SHA, `buildVerified`, `testVerified`, `rollbackReady`, and `previousVersionTag`.
3. **Feature Flags & Maintenance Mode**: Updates `PlatformConfig.featureFlags` and `maintenanceState` with mandatory audit reason and `DeploymentEvent` + `AdminAuditLog` recording.
4. **Recovery Runbooks**: Pre-seeded operational runbooks for rollback, DB failover/restore, and Redis/AI degradation.

## Safety Controls Enforced
- Never exposes environment secrets or database credentials.
- No arbitrary shell command execution endpoints.
- Production releases start in `PENDING_APPROVAL` and cannot be deployed (`403 PRODUCTION_APPROVAL_REQUIRED`) until approved by `SUPER_ADMIN` (creator cannot self-approve: `403 SEPARATION_OF_DUTIES`).
- Never runs destructive migrations automatically.
