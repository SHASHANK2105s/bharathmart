-- BharathMart V3 Forward-Only Additive Migration (Strictly Non-Destructive)
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'OPS_ALERT';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WORKFLOW_NOTIFICATION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'APPROVAL_REQUIRED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SUPPORT_TICKET_UPDATE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'STOCK_RESERVATION_EXPIRING';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EXPORT_READY';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SupportTicketCategory" ADD VALUE IF NOT EXISTS 'SHIPPING';
ALTER TYPE "SupportTicketCategory" ADD VALUE IF NOT EXISTS 'REFUND';
ALTER TYPE "SupportTicketCategory" ADD VALUE IF NOT EXISTS 'RETURN';
ALTER TYPE "SupportTicketCategory" ADD VALUE IF NOT EXISTS 'SELLER_COMPLAINT';
ALTER TYPE "SupportTicketCategory" ADD VALUE IF NOT EXISTS 'PRODUCT_COMPLAINT';
ALTER TYPE "SupportTicketCategory" ADD VALUE IF NOT EXISTS 'RFQ_COMPLAINT';
-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS     "aiNextSteps" JSONB,
ADD COLUMN IF NOT EXISTS     "aiSuggestedCategory" TEXT,
ADD COLUMN IF NOT EXISTS     "aiSummary" TEXT,
ADD COLUMN IF NOT EXISTS     "assignedToId" TEXT,
ADD COLUMN IF NOT EXISTS     "assignedToName" TEXT,
ADD COLUMN IF NOT EXISTS     "csatComment" TEXT,
ADD COLUMN IF NOT EXISTS     "csatRating" INTEGER,
ADD COLUMN IF NOT EXISTS     "escalatedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "escalatedReason" TEXT,
ADD COLUMN IF NOT EXISTS     "orderId" TEXT,
ADD COLUMN IF NOT EXISTS     "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
ADD COLUMN IF NOT EXISTS     "reopenCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS     "sellerId" TEXT,
ADD COLUMN IF NOT EXISTS     "slaDueAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "SupportTicketMessage" ADD COLUMN IF NOT EXISTS     "attachments" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS     "isInternal" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE IF NOT EXISTS "OpsAlert" (
    "id" TEXT NOT NULL,
    "alertKey" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "drillDownPath" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedToId" TEXT,
    "assignedToName" TEXT,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpsAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OpsAlertActivity" (
    "id" TEXT NOT NULL,
    "alertId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpsAlertActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkflowDefinition" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "triggerEvent" TEXT NOT NULL,
    "conditions" JSONB,
    "actions" JSONB NOT NULL,
    "retryMax" INTEGER NOT NULL DEFAULT 3,
    "retryBackoffMs" INTEGER NOT NULL DEFAULT 2000,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkflowExecution" (
    "id" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "workflowVersion" INTEGER NOT NULL DEFAULT 1,
    "triggerEvent" TEXT NOT NULL,
    "dedupKey" TEXT,
    "correlationId" TEXT,
    "entityType" TEXT,
    "entityId" TEXT,
    "depth" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "inputPayload" JSONB,
    "actionResults" JSONB,
    "errorMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BackgroundJob" (
    "id" TEXT NOT NULL,
    "jobType" TEXT NOT NULL,
    "dedupKey" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 5,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "result" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 4,
    "timeoutMs" INTEGER NOT NULL DEFAULT 30000,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedBy" TEXT,
    "lockedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "correlationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BackgroundJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OutboxEvent" (
    "id" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "dedupKey" TEXT,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "dispatchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DeadLetterJob" (
    "id" TEXT NOT NULL,
    "originalJobId" TEXT NOT NULL,
    "jobType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "errorMessage" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "replayedAt" TIMESTAMP(3),
    "replayedById" TEXT,
    "replayedJobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeadLetterJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WorkerHeartbeat" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "pid" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "activeJobs" INTEGER NOT NULL DEFAULT 0,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,

    CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CronLease" (
    "jobName" TEXT NOT NULL,
    "lockedBy" TEXT NOT NULL,
    "leaseUntil" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,

    CONSTRAINT "CronLease_pkey" PRIMARY KEY ("jobName")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KnowledgeBaseArticle" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audience" TEXT NOT NULL DEFAULT 'ALL',
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "helpfulCount" INTEGER NOT NULL DEFAULT 0,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeBaseArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FinancialLedgerEntry" (
    "id" TEXT NOT NULL,
    "entryGroupId" TEXT NOT NULL,
    "orderId" TEXT,
    "paymentId" TEXT,
    "sellerId" TEXT,
    "buyerId" TEXT,
    "entryType" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "idempotencyKey" TEXT NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "description" TEXT NOT NULL,
    "isReversal" BOOLEAN NOT NULL DEFAULT false,
    "parentEntryId" TEXT,
    "actorId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinancialLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ReconciliationRecord" (
    "id" TEXT NOT NULL,
    "orderId" TEXT,
    "paymentId" TEXT,
    "provider" TEXT NOT NULL,
    "externalRef" TEXT,
    "expectedPaise" INTEGER NOT NULL,
    "actualPaise" INTEGER NOT NULL,
    "discrepancyPaise" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'MATCHED',
    "resolutionNote" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "approvalRequestId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReconciliationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WebhookEventLog" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "signatureValid" BOOLEAN NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROCESSED',
    "errorMessage" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEventLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StockReservation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "offerId" TEXT,
    "warehouseId" TEXT,
    "orderId" TEXT,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "InventoryDiscrepancy" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "warehouseId" TEXT,
    "productId" TEXT NOT NULL,
    "expectedQty" INTEGER NOT NULL,
    "actualQty" INTEGER NOT NULL,
    "deltaQty" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolvedNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryDiscrepancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SellerTask" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "taskType" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "actionPath" TEXT,
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "dedupKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SellerTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "IntegrationHealthCheck" (
    "id" TEXT NOT NULL,
    "serviceKey" TEXT NOT NULL,
    "serviceName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "configured" BOOLEAN NOT NULL DEFAULT false,
    "latencyMs" DOUBLE PRECISION,
    "errorRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lastSuccessAt" TIMESTAMP(3),
    "lastFailureAt" TIMESTAMP(3),
    "lastError" TEXT,
    "details" JSONB,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationHealthCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TelemetryMetricLog" (
    "id" TEXT NOT NULL,
    "metricType" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "statusCode" INTEGER,
    "correlationId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelemetryMetricLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AlertRule" (
    "id" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "metricType" TEXT NOT NULL,
    "threshold" DOUBLE PRECISION NOT NULL,
    "comparison" TEXT NOT NULL DEFAULT 'GT',
    "severity" TEXT NOT NULL DEFAULT 'HIGH',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "cooldownMin" INTEGER NOT NULL DEFAULT 15,
    "lastTriggeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AlertRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "InternalEmployee" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "approvalLimitInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "workQueues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "supervisorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InternalEmployee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ApprovalRequest" (
    "id" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountInr" DOUBLE PRECISION,
    "initiatorId" TEXT NOT NULL,
    "initiatorEmail" TEXT,
    "approverId" TEXT,
    "approverEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "decisionNote" TEXT,
    "payload" JSONB,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BackupSnapshot" (
    "id" TEXT NOT NULL,
    "backupType" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "sha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "restoreTestedAt" TIMESTAMP(3),
    "restoreTestStatus" TEXT,
    "restoreTestDetails" TEXT,
    "retentionUntil" TIMESTAMP(3) NOT NULL,
    "triggeredById" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BackupSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DataExportJob" (
    "id" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByRole" TEXT NOT NULL,
    "scopeSellerId" TEXT,
    "entityType" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "filters" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "filePath" TEXT,
    "fileName" TEXT,
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "downloadCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataExportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PlatformUsageLog" (
    "id" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "units" DOUBLE PRECISION NOT NULL,
    "estimatedCostInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "correlationId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "UsageQuotaConfig" (
    "id" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "dailyLimit" DOUBLE PRECISION NOT NULL,
    "monthlyLimit" DOUBLE PRECISION NOT NULL,
    "alertThresholdPct" DOUBLE PRECISION NOT NULL DEFAULT 80,
    "unitCostInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageQuotaConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SecurityEventLog" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "userId" TEXT,
    "email" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityEventLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DataQualityIssue" (
    "id" TEXT NOT NULL,
    "issueType" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" JSONB,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "dedupKey" TEXT,
    "resolvedById" TEXT,
    "resolvedNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataQualityIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "OpsAlert_alertKey_key" ON "OpsAlert"("alertKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OpsAlert_status_severity_createdAt_idx" ON "OpsAlert"("status", "severity", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OpsAlert_category_status_idx" ON "OpsAlert"("category", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OpsAlert_assignedToId_status_idx" ON "OpsAlert"("assignedToId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OpsAlertActivity_alertId_createdAt_idx" ON "OpsAlertActivity"("alertId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkflowDefinition_triggerEvent_isEnabled_idx" ON "WorkflowDefinition"("triggerEvent", "isEnabled");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WorkflowExecution_dedupKey_key" ON "WorkflowExecution"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkflowExecution_workflowId_createdAt_idx" ON "WorkflowExecution"("workflowId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkflowExecution_status_createdAt_idx" ON "WorkflowExecution"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BackgroundJob_dedupKey_key" ON "BackgroundJob"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackgroundJob_status_priority_runAt_idx" ON "BackgroundJob"("status", "priority", "runAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackgroundJob_jobType_status_idx" ON "BackgroundJob"("jobType", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackgroundJob_lockedAt_idx" ON "BackgroundJob"("lockedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "OutboxEvent_dedupKey_key" ON "OutboxEvent"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OutboxEvent_status_createdAt_idx" ON "OutboxEvent"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OutboxEvent_aggregateType_aggregateId_idx" ON "OutboxEvent"("aggregateType", "aggregateId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DeadLetterJob_jobType_createdAt_idx" ON "DeadLetterJob"("jobType", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DeadLetterJob_replayedAt_idx" ON "DeadLetterJob"("replayedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WorkerHeartbeat_workerId_key" ON "WorkerHeartbeat"("workerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WorkerHeartbeat_lastSeenAt_idx" ON "WorkerHeartbeat"("lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeBaseArticle_slug_key" ON "KnowledgeBaseArticle"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeBaseArticle_category_isPublished_idx" ON "KnowledgeBaseArticle"("category", "isPublished");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeBaseArticle_audience_isPublished_idx" ON "KnowledgeBaseArticle"("audience", "isPublished");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FinancialLedgerEntry_idempotencyKey_key" ON "FinancialLedgerEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FinancialLedgerEntry_orderId_createdAt_idx" ON "FinancialLedgerEntry"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FinancialLedgerEntry_sellerId_createdAt_idx" ON "FinancialLedgerEntry"("sellerId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FinancialLedgerEntry_entryGroupId_idx" ON "FinancialLedgerEntry"("entryGroupId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FinancialLedgerEntry_entryType_createdAt_idx" ON "FinancialLedgerEntry"("entryType", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReconciliationRecord_status_createdAt_idx" ON "ReconciliationRecord"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReconciliationRecord_orderId_idx" ON "ReconciliationRecord"("orderId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReconciliationRecord_externalRef_idx" ON "ReconciliationRecord"("externalRef");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WebhookEventLog_idempotencyKey_key" ON "WebhookEventLog"("idempotencyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WebhookEventLog_provider_eventType_createdAt_idx" ON "WebhookEventLog"("provider", "eventType", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WebhookEventLog_status_createdAt_idx" ON "WebhookEventLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StockReservation_status_expiresAt_idx" ON "StockReservation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StockReservation_productId_status_idx" ON "StockReservation"("productId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StockReservation_userId_status_idx" ON "StockReservation"("userId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "StockReservation_orderId_idx" ON "StockReservation"("orderId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "InventoryDiscrepancy_sellerId_status_idx" ON "InventoryDiscrepancy"("sellerId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "InventoryDiscrepancy_productId_idx" ON "InventoryDiscrepancy"("productId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SellerTask_dedupKey_key" ON "SellerTask"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SellerTask_sellerId_status_priority_idx" ON "SellerTask"("sellerId", "status", "priority");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SellerTask_dueAt_idx" ON "SellerTask"("dueAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IntegrationHealthCheck_serviceKey_checkedAt_idx" ON "IntegrationHealthCheck"("serviceKey", "checkedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IntegrationHealthCheck_status_checkedAt_idx" ON "IntegrationHealthCheck"("status", "checkedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TelemetryMetricLog_metricType_createdAt_idx" ON "TelemetryMetricLog"("metricType", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TelemetryMetricLog_correlationId_idx" ON "TelemetryMetricLog"("correlationId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AlertRule_ruleKey_key" ON "AlertRule"("ruleKey");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "InternalEmployee_userId_key" ON "InternalEmployee"("userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "InternalEmployee_department_isActive_idx" ON "InternalEmployee"("department", "isActive");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ApprovalRequest_status_actionType_createdAt_idx" ON "ApprovalRequest"("status", "actionType", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ApprovalRequest_initiatorId_idx" ON "ApprovalRequest"("initiatorId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ApprovalRequest_entityType_entityId_idx" ON "ApprovalRequest"("entityType", "entityId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackupSnapshot_status_createdAt_idx" ON "BackupSnapshot"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BackupSnapshot_retentionUntil_idx" ON "BackupSnapshot"("retentionUntil");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DataExportJob_requestedById_createdAt_idx" ON "DataExportJob"("requestedById", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DataExportJob_status_createdAt_idx" ON "DataExportJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PlatformUsageLog_resourceType_createdAt_idx" ON "PlatformUsageLog"("resourceType", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "UsageQuotaConfig_resourceType_key" ON "UsageQuotaConfig"("resourceType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecurityEventLog_eventType_status_createdAt_idx" ON "SecurityEventLog"("eventType", "status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SecurityEventLog_userId_createdAt_idx" ON "SecurityEventLog"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "DataQualityIssue_dedupKey_key" ON "DataQualityIssue"("dedupKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DataQualityIssue_issueType_status_idx" ON "DataQualityIssue"("issueType", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DataQualityIssue_severity_status_idx" ON "DataQualityIssue"("severity", "status");

-- CreateIndex
-- CreateIndex
CREATE INDEX IF NOT EXISTS "SupportTicket_priority_status_idx" ON "SupportTicket"("priority", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SupportTicket_assignedToId_status_idx" ON "SupportTicket"("assignedToId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SupportTicket_slaDueAt_idx" ON "SupportTicket"("slaDueAt");

-- AddForeignKey
ALTER TABLE "OpsAlertActivity" ADD CONSTRAINT "OpsAlertActivity_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "OpsAlert"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowExecution" ADD CONSTRAINT "WorkflowExecution_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "WorkflowDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

