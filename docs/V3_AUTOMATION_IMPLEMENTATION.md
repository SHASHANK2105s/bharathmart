# BharathMart V3 — Automation & Operations Implementation Summary

**Repository:** `C:\samp`  
**Date:** 2026-12-05  
**Migration:** `20261205120000_bharathmart_v3_ops_automation` (additive, non-destructive)

---

## 1. Features Already Implemented (Preserved)
- Hybrid B2C + B2B Marketplace (`order.routes.ts`, `inquiry.routes.ts`, `quotation.routes.ts`, `freight.routes.ts`, `ads.routes.ts`, `sellerIntelligence.routes.ts`, `sellerCrm.routes.ts`, `sellerFinance.routes.ts`, `finance.routes.ts`, `escrow.routes.ts`, `adminV2.routes.ts`).
- Existing health endpoints (`GET /api/health/live`, `GET /api/health/ready`, `GET /api/health/metrics`) preserved and enriched.
- Existing `SUPER_ADMIN` / `ADMIN` / `FINANCE_ADMIN` RBAC and PostgreSQL `AdminAuditLog`.
- Existing 4 Python FastAPI AI microservices (`ai-core`, `production`, `recommendation`, `search`) and Node Prisma fallback paths.

## 2. New Capabilities Added

### 2.1 Marketplace Command Center (Phase 2)
- **Backend**: `backend/src/services/commandCenter.service.ts`, `backend/src/routes/commandCenter.routes.ts` (`/api/admin/v3/command-center`).
- **Metrics (17 KPIs)**: Total orders, orders awaiting processing, failed orders, payment failures, pending refunds, pending settlements, delayed shipments, open disputes, pending seller KYC, pending product approvals, unanswered RFQs (>24h), failed background jobs (DLQ), integration outages, database health + latency, AI service health, notification failures, critical security alerts.
- **Exception Queue (`OpsAlert` + `OpsAlertActivity`)**: Syncs live exceptions, supports date range, severity, category, status, assignee, and text search filters, CSV export (`/export`), acknowledgement, employee assignment, resolution notes, activity timeline, and workflow drill-down.

### 2.2 Workflow Automation Engine (Phase 3)
- **Backend**: `backend/src/services/workflowEngine.service.ts`, `backend/src/routes/workflow.routes.ts` (`/api/admin/v3/workflows`).
- **Capabilities**: 17 supported triggers (`SELLER_REGISTRATION` .. `SUPPORT_TICKET_OVERDUE`), 8 actions (`SEND_NOTIFICATION`, `CREATE_TASK`, `ASSIGN_EMPLOYEE`, `SCHEDULE_REMINDER`, `UPDATE_PERMITTED_STATUS`, `GENERATE_DOCUMENT`, `ESCALATE_EXCEPTION`, `CREATE_AUDIT_RECORD`), condition evaluation (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `contains`, `in`), loop guard (`MAX_WORKFLOW_DEPTH = 3`), execution `dedupKey`, versioning, enable/disable toggle, manual replay, and automatic human-approval gating (`ApprovalRequest`) for sensitive financial/account actions.

### 2.3 Durable Background Jobs & Transactional Outbox (Phase 4)
- **Backend**: `backend/src/services/jobQueue.service.ts`, `backend/src/services/outbox.service.ts`, `backend/src/services/jobHandlers.ts`, `backend/src/services/cronLock.service.ts`, `backend/src/jobs/v3AutomationScheduler.ts`.
- **Capabilities**: PostgreSQL-backed `BackgroundJob` (priority 1–10, `dedupKey`, exponential backoff, `timeoutMs`), `DeadLetterJob` + safe replay (`replayDeadLetterJob`), `WorkerHeartbeat` + stale lease recovery (`recoverStaleLockedJobs`), `OutboxEvent` atomic transactional outbox + dispatcher, and distributed `CronLease` locking.

### 2.4 Unified Support, Knowledge Base & AI Copilot (Phase 5)
- **Backend**: `backend/src/routes/support.routes.ts`, `backend/src/routes/kb.routes.ts`, `backend/src/services/supportAi.service.ts`.
- **Capabilities**: 11 ticket categories, priority levels (`LOW`/`MEDIUM`/`HIGH`/`URGENT`), SLA deadlines + overdue escalation sweeper, staff assignment, internal-only staff notes (`isInternal`), ticket reopening (`reopenCount`), CSAT rating (`1–5`), searchable `KnowledgeBaseArticle` center, and advisory-only AI triage (classification, KB recommendations, thread summary, next steps, draft reply — never auto-refunding).

### 2.5 Financial Reconciliation & Immutable Ledger (Phase 6)
- **Backend**: `backend/src/services/ledger.service.ts`, `backend/src/routes/reconciliation.routes.ts` (`/api/admin/v3/reconciliation`).
- **Capabilities**: Paise-exact immutable `FinancialLedgerEntry` (`ORDER_CAPTURE`, `COMMISSION`, `SHIPPING_FEE`, `TCS_WITHHOLDING`, `SELLER_PAYABLE`, `ADJUSTMENT`), `WebhookEventLog` deduplication across Razorpay & Cashfree webhooks, `ReconciliationRecord` matching & discrepancy detection (`UNMATCHED_ORDER`, `UNMATCHED_GATEWAY`, `AMOUNT_MISMATCH`, `DUPLICATE_DETECTED`, `DELAYED_CONFIRMATION`, `FAILED_REFUND`, `SETTLEMENT_DIFF`), manual investigation/resolution with compensating ledger adjustments, payout approval requests, and CSV export.

### 2.6 Inventory & Order Intelligence (Phase 7)
- **Backend**: `backend/src/services/stockReservation.service.ts`, `backend/src/routes/inventoryOps.routes.ts` (`/api/inventory-ops`).
- **Capabilities**: Transactional `StockReservation` (15-min hold) created atomically during `POST /api/orders/checkout` alongside `InventoryBalance` & `StockMovement` updates, automated TTL expiry restoring stock & cancelling unpaid abandoned orders, `InventoryDiscrepancy` scanner, bulk stock update endpoint, and seller demand/reorder advisory (`forecastDemandForSeller`).

### 2.7 Seller Task Center, Buyer Smart Assistance, BI, Exports & Cost Ops (Phases 8, 9, 12, 13, 15, 16, 17)
- **Seller Tasks**: `backend/src/routes/sellerTasks.routes.ts` (`/api/seller-tasks/today`) aggregating 11 operational task types with priorities, due dates, bulk actions, and history.
- **Buyer Smart Assistance**: `backend/src/routes/buyerAssistant.routes.ts` (`/api/buyer-assistant/hub`, `/recommend`) with verified catalog reorder assistant, refund/delivery tracker, GST invoices, and grounded recommendations.
- **Business Intelligence**: `backend/src/routes/bi.routes.ts` (`/api/admin/v3/bi`) separating `HISTORICAL_FACT` metrics from `FORECAST` 30-day projections with confidence levels.
- **Internal Team & Approvals**: `backend/src/routes/teamApproval.routes.ts` (`/api/admin/v3/team`) enforcing separation of duties (`initiatorId !== approverId`) and `approvalLimitInr`.
- **Automated Exports**: `backend/src/routes/exports.routes.ts` (`/api/exports`) supporting CSV, XLSX (`exceljs`), and PDF (`pdfkit`) across 12 entities with RBAC scoping, 24h expiry, and `AdminAuditLog`.
- **Platform Cost & Security/Quality**: `backend/src/routes/costOps.routes.ts` (`/api/admin/v3/cost-ops`), `backend/src/services/securityQuality.service.ts` + `v3Ops.routes.ts`.

## 3. Existing Capabilities Improved
- `auth.routes.ts`: Fixed `switch-role` privilege escalation (blocked `ENGINEER`/`CLIENT`/`SUPPLIER`/`DISTRIBUTOR`/`AGENT` self-switch + logged `SecurityEventLog`), guarded `devCode` in `production`, added `AUTH_LOGIN`/`AUTH_FAILED` audit logging.
- `otp.ts`: Added `verifyOtpDetailedAsync` checking Redis before in-memory fallback for multi-replica OTP reliability.
- `rateLimit.ts`: Upgraded `aiLimiter`, `proposalLimiter`, and `chatbotLimiter` to Redis-backed stores.
- `refundHelper.ts`, `returns.routes.ts`, `dispute.routes.ts`: Fixed refund error masking (`ok: boolean`), prevented false `REFUNDED` order status on failed gateway refunds or partial item returns, and raised `OpsAlert` on refund failures.
- `order.routes.ts` & `payment.routes.ts`: Added `WebhookEventLog` deduplication, `usedCount: { gt: 0 }` coupon guard, `StockReservation` + `OutboxEvent` integration, and Cashfree `Payment` upsert.
- `shipping.routes.ts`: Added transactional stock restoration & reservation release on Shiprocket `CANCELLED` webhook.
- `webhookDelivery.ts` & `taskQueue.ts`: Routed seller order webhooks through durable `WEBHOOK_DELIVERY` jobs with retries/backoff.
- `scripts/backup-db.ps1`: Removed fake simulation fallback when `pg_dump` is missing (fails explicitly with exit code 1).

## 4. Screens & Mobile Modules Changed / Added
- **Admin Web (`frontend/src/pages/AdminPanel.tsx`)**: Added `CommandCenterTab.tsx`, `WorkflowAutomationTab.tsx`, `JobsAndIntegrationsTab.tsx`, `ReconciliationTab.tsx`, `TeamAndApprovalsTab.tsx`, `BusinessIntelligenceTab.tsx`, `BackupsExportsCostTab.tsx`, and upgraded `SupportTicketsTab.tsx`.
- **Seller Web (`frontend/src/pages/SellerDashboard.tsx`)**: Added `SellerTasksTab.tsx` ("Today's Tasks") and `InventoryExceptionsPanel.tsx`.
- **Buyer Web (`frontend/src/pages/BuyerDashboard.tsx`)**: Added `BuyerAssistantTab.tsx` ("Smart Assistant") and upgraded `SupportTab.tsx` with Knowledge Base search, 11 categories, priority, reopen, and CSAT rating.
- **Mobile (`C:\samp\mobile`)**: Fixed `SellerHubScreen.js` (`PLACED`/`SHIPPED` status bugs) and `OrderDetailScreen.js` (removed hardcoded Mumbai/BlueDart/Prime fallbacks); added `src/lib/offlineQueue.js` (idempotent offline sync queue), `SellerTasksScreen.js`, `AdminOpsScreen.js`, and `BuyerAssistantScreen.js`, wired into `AppNavigator.js`, `AccountScreen.js`, and `client.js`.
