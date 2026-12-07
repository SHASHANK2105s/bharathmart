# BHARATHMART V6 — SECURITY & RISK MANAGEMENT PANEL

- **Business Owner:** `SECURITY_OFFICER`
- **Backend Route:** `backend/src/routes/securityRiskV6.routes.ts` (`/api/v6/security-risk/*`)
- **Frontend Component:** `frontend/src/components/admin/v6/SecurityRiskV6Panel.tsx`
- **Database Models:** `SecurityIncident`, `SecurityIncidentEvent`, `FraudRiskCase`, `SecurityScanReport`, `LoginHistory`, `SecurityEventLog`, `RefreshToken`, `AdminAuditLog`

## Implemented Capabilities
1. **Security Monitoring**: Suspicious login alerts, 14-day failed login trends, brute-force IP spikes, rate-limit hit counters, privileged account `AdminAuditLog` stream, admin MFA adoption coverage, and user session inspection/revocation.
2. **Incident Management**: Full lifecycle (`OPEN` -> `TRIAGED` -> `INVESTIGATING` -> `CONTAINED` -> `RESOLVED` -> `POSTMORTEM_COMPLETE`) with officer assignment, evidence URLs, escalation, post-incident reports, and chronological `SecurityIncidentEvent` timeline.
3. **Fraud & Risk Investigation**: Manual investigation queue (`FraudRiskCase`) across buyers, sellers, orders, payouts, and products, linked to duplicate account `DataQualityIssue` signals and `Report` abuse items.
4. **Vulnerability & Configuration Checks**: `POST /api/v6/security-risk/scans/run` inspects runtime JWT secret entropy, ClamAV `AV_SCAN_MODE`, CORS posture, dependency counts, and privileged MFA gaps.

## Guardrails Enforced
- **No Synthetic Security Score**: Every metric is derived from persisted logs and scan outputs with an explicit `evidenceNote`.
- **No Unverified AI Auto-Suspension**: `FraudRiskCase.autoSuspended` defaults to `false`; all account/payout actions require human Security Officer review and decision rationale.
