# BharathMart V3 — Reliability & Phased Implementation Plan

**Repository:** `C:\samp`  
**Date:** 2026-12-05  

---

## 1. Architectural Principles

1. **Additive, Non-Breaking Evolution**: Preserve all existing V1/V2 TypeScript, Prisma, Express, React/Vite, Expo, and FastAPI modules. Never drop/reset production databases (`bharathmart`). All local verification targets `bharathmart_v2_dev` (`postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev`) and isolated Vitest test suites.
2. **Database-Backed Durability First**: Because Redis is optional in local/single-container environments, durable queues (`BackgroundJob`, `OutboxEvent`, `DeadLetterJob`), distributed cron leases (`WorkerHeartbeat` / PostgreSQL advisory locks), correlation telemetry, and OTP/rate-limit consistency must persist cleanly in PostgreSQL with Redis acceleration when available.
3. **Financial & AI Guardrails**:
   - Integer minor-unit (paise) arithmetic (`utils/money.ts`) across all ledger, reconciliation, and payout calculations.
   - Immutable `FinancialLedgerEntry` rows; adjustments recorded strictly as new compensating entries.
   - Separation of duties (`initiatorId !== approverId`) for high-risk payouts, refunds, commission overrides, and suspensions.
   - AI services (`ai-core`, `production`, Node fallbacks) classify, summarize, forecast, and recommend only—never auto-issuing refunds, auto-committing inventory purchases, or auto-banning accounts.
4. **Honest Health & Integrations**: Integration probes verify live connectivity, latency, and credentials without leaking secrets; unconfigured adapters report `UNCONFIGURED` or `DEGRADED`, never `HEALTHY`.

---

## 2. Database Schema Additions (`20261205120000_bharathmart_v3_ops_automation`)

Additive Prisma models & fields to support Phases 2–17:
- **Command Center & Alerts**: `OpsAlert`, `OpsAlertActivity`
- **Workflow Automation**: `WorkflowDefinition`, `WorkflowExecution`, `WorkflowApprovalRequest`
- **Background Jobs & Outbox**: `BackgroundJob`, `OutboxEvent`, `DeadLetterJob`, `WorkerHeartbeat`
- **Unified Support & KB**: `KnowledgeBaseArticle`, plus additive fields on `SupportTicket` (`priority`, `assignedToId`, `slaDueAt`, `escalatedAt`, `escalatedReason`, `csatRating`, `csatComment`, `reopenCount`, `orderId`, `sellerId`, `aiSummary`, `aiSuggestedCategory`) and `SupportTicketMessage` (`isInternal`, `attachments`)
- **Financial Reconciliation & Ledger**: `FinancialLedgerEntry`, `ReconciliationRecord`, `WebhookEventLog`
- **Inventory Intelligence**: `StockReservation`, `InventoryDiscrepancy`
- **Seller Task Center**: `SellerTask`
- **Integration Health & Observability**: `IntegrationHealthCheck`, `TelemetryMetricLog`, `AlertRule`
- **Internal Team & Approvals**: `InternalEmployee`, `ApprovalRequest`
- **Backup, Exports, Cost, Security & Data Quality**: `BackupSnapshot`, `DataExportJob`, `PlatformUsageLog`, `UsageQuotaConfig`, `SecurityEventLog`, `DataQualityIssue`

---

## 3. Staged Execution Roadmap

| Stage | Scope | Verification Gate |
|---|---|---|
| **Stage 1 (Done)** | Phase 1 Operational Audit, Gap Analysis & Reliability Plan | `docs/V3_OPERATIONAL_AUDIT.md`, `V3_AUTOMATION_GAP_ANALYSIS.md`, `V3_RELIABILITY_PLAN.md` |
| **Stage 2** | Additive Prisma schema migration + Prisma client generation on `bharathmart_v2_dev` | `npx prisma migrate deploy` / `npx prisma generate` + `tsc --noEmit` |
| **Stage 3** | Phases 4, 10, 11, 14, 17: Durable Job Runner + Outbox + Cron Locks, Integration Health, Observability + `/api/health/*`, Backup/DR service & fixed scripts, Security/Auth fixes (`switch-role`, `otp.ts`, `refundHelper.ts`, `webhookDelivery.ts`) | Unit + integration tests for job retry/DLQ/replay, worker lease recovery, outbox, backup restore check, security RBAC |
| **Stage 4** | Phases 2, 3, 13: Marketplace Command Center, Workflow Automation Engine, Internal Team & Separation-of-Duties Approvals | Backend route & engine tests + workflow loop/approval tests |
| **Stage 5** | Phases 5, 6, 7: Unified Support + KB + AI Copilot, Financial Reconciliation & Immutable Ledger, Transactional Stock Reservation + Expiry + Exception Center | Concurrency oversell tests, duplicate webhook/refund tests, unmatched txn tests, SLA escalation tests |
| **Stage 6** | Phases 8, 9, 12, 15, 16: Seller Task Center, Buyer Smart Assistance, Business Intelligence & Forecasting, Automated Data Exports, Platform Cost & Resource Management | Export RBAC/expiry tests, BI grounded aggregation tests, Seller task sync tests |
| **Stage 7** | Frontend Web UI: Admin Command Center, Workflows, Jobs, Integrations, Reconciliation, Team Approvals, BI, DR/Exports, Cost/Security, Support KB; Seller Task Center & Inventory Exceptions; Buyer Smart Assistance | `npx tsc --noEmit`, `npm run build`, React Testing Library UI tests |
| **Stage 8** | Mobile Operations (`C:\samp\mobile`): Status/Address bug fixes, Offline Mutation Queue + Idempotent Sync, Seller Task Center, Admin Alerts/Approvals, Buyer Assistant | Static JSX/TS parse + mobile offline queue & helper unit tests |
| **Stage 9** | Phase 19 Full Verification (all 17 scenarios) + Live HTTP verification against `bharathmart_v2_dev` + Final 6 V3 Deliverables (`V3_AUTOMATION_IMPLEMENTATION.md`, `V3_RELIABILITY_REPORT.md`, `V3_INTEGRATION_HEALTH.md`, `V3_FINAL_TEST_REPORT.md`, `V3_PRODUCTION_READINESS.md`) | 100% pass across Backend `tsc` + `vitest`, Frontend `tsc` + `build` + `vitest`, Mobile checks, Python `py_compile`, and live HTTP suite |
