-- BHARATHMART V7: LAUNCH ASSURANCE, SRE, PRIVACY, SCALE & BCDR (ADDITIVE ONLY)

ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'REPLACED';
ALTER TYPE "ReturnRequestStatus" ADD VALUE IF NOT EXISTS 'EXCHANGED';

-- Additive columns on ReturnRequest
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "rmaNumber" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "claimType" TEXT NOT NULL DEFAULT 'RETURN';
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "resolutionType" TEXT NOT NULL DEFAULT 'REFUND';
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "returnShippingPayer" TEXT NOT NULL DEFAULT 'SELLER';
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "returnShippingCostInr" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "pickupAwb" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "pickupCourier" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "pickupTrackingStatus" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "inspectionStatus" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "inspectionNote" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "evidenceUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "replacementOrderId" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "exchangeVariantId" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "creditNoteId" TEXT;
ALTER TABLE "ReturnRequest" ADD COLUMN IF NOT EXISTS "approvedById" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ReturnRequest_rmaNumber_key" ON "ReturnRequest"("rmaNumber");

-- Additive columns on SellerApiKey
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "scopes" TEXT[] NOT NULL DEFAULT ARRAY['products:read', 'products:write', 'orders:read']::TEXT[];
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "rateLimitPerMin" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "dailyQuota" INTEGER NOT NULL DEFAULT 10000;
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "ipAllowlist" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "webhookSecretEnc" TEXT;
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "approvalStatus" TEXT NOT NULL DEFAULT 'APPROVED';
ALTER TABLE "SellerApiKey" ADD COLUMN IF NOT EXISTS "environment" TEXT NOT NULL DEFAULT 'PRODUCTION';

-- Additive columns on BackupSnapshot
ALTER TABLE "BackupSnapshot" ADD COLUMN IF NOT EXISTS "encrypted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BackupSnapshot" ADD COLUMN IF NOT EXISTS "encryptionAlg" TEXT;
ALTER TABLE "BackupSnapshot" ADD COLUMN IF NOT EXISTS "offsiteTarget" TEXT;
ALTER TABLE "BackupSnapshot" ADD COLUMN IF NOT EXISTS "offsiteSyncedAt" TIMESTAMP(3);
ALTER TABLE "BackupSnapshot" ADD COLUMN IF NOT EXISTS "rowVerificationJson" JSONB;

-- Additive columns on DataRetentionRule & RecoveryRunbook
ALTER TABLE "DataRetentionRule" ADD COLUMN IF NOT EXISTS "legalHoldUntil" TIMESTAMP(3);
ALTER TABLE "RecoveryRunbook" ADD COLUMN IF NOT EXISTS "rtoMinutes" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "RecoveryRunbook" ADD COLUMN IF NOT EXISTS "rpoMinutes" INTEGER NOT NULL DEFAULT 15;

-- Performance Indexes (Module 6)
CREATE INDEX IF NOT EXISTS "RefreshToken_revokedAt_expiresAt_idx" ON "RefreshToken"("revokedAt", "expiresAt");
CREATE INDEX IF NOT EXISTS "SellerPayoutAccount_updatedAt_idx" ON "SellerPayoutAccount"("updatedAt");
CREATE INDEX IF NOT EXISTS "Product_views_idx" ON "Product"("views");
CREATE INDEX IF NOT EXISTS "Product_priceFixed_idx" ON "Product"("priceFixed");
CREATE INDEX IF NOT EXISTS "Product_priceMin_idx" ON "Product"("priceMin");
CREATE INDEX IF NOT EXISTS "CartItem_productId_idx" ON "CartItem"("productId");
CREATE INDEX IF NOT EXISTS "Order_paymentStatus_idx" ON "Order"("paymentStatus");
CREATE INDEX IF NOT EXISTS "Order_status_estimatedDeliveryAt_idx" ON "Order"("status", "estimatedDeliveryAt");
CREATE INDEX IF NOT EXISTS "BackgroundJob_createdAt_idx" ON "BackgroundJob"("createdAt");

-- V7 Module 1: SRE / SLO / Synthetics / Capacity
CREATE TABLE IF NOT EXISTS "SloDefinition" (
    "id" TEXT NOT NULL,
    "sloKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serviceArea" TEXT NOT NULL,
    "sliType" TEXT NOT NULL,
    "targetPct" DOUBLE PRECISION NOT NULL DEFAULT 99.9,
    "targetMs" INTEGER,
    "windowDays" INTEGER NOT NULL DEFAULT 30,
    "errorBudgetMin" INTEGER NOT NULL DEFAULT 43,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SloDefinition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SloDefinition_sloKey_key" ON "SloDefinition"("sloKey");

CREATE TABLE IF NOT EXISTS "SloMeasurementSnapshot" (
    "id" TEXT NOT NULL,
    "sloId" TEXT NOT NULL,
    "sloKey" TEXT NOT NULL,
    "totalEvents" INTEGER NOT NULL DEFAULT 0,
    "goodEvents" INTEGER NOT NULL DEFAULT 0,
    "observedPct" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "p50LatencyMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "p95LatencyMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "p99LatencyMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "errorRatePct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "budgetRemainingPct" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "burnRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SloMeasurementSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SloMeasurementSnapshot_sloKey_createdAt_idx" ON "SloMeasurementSnapshot"("sloKey", "createdAt");

CREATE TABLE IF NOT EXISTS "SyntheticCheckRun" (
    "id" TEXT NOT NULL,
    "journeyKey" TEXT NOT NULL,
    "journeyName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "latencyMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stepsJson" JSONB NOT NULL,
    "errorMessage" TEXT,
    "isDryRun" BOOLEAN NOT NULL DEFAULT true,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyntheticCheckRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SyntheticCheckRun_journeyKey_checkedAt_idx" ON "SyntheticCheckRun"("journeyKey", "checkedAt");
CREATE INDEX IF NOT EXISTS "SyntheticCheckRun_status_checkedAt_idx" ON "SyntheticCheckRun"("status", "checkedAt");

CREATE TABLE IF NOT EXISTS "SreIncident" (
    "id" TEXT NOT NULL,
    "incidentNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'SEV2',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "sourceAlertKey" TEXT,
    "serviceArea" TEXT NOT NULL DEFAULT 'PLATFORM',
    "ownerId" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "mttaSeconds" INTEGER,
    "mttrSeconds" INTEGER,
    "rootCauseSummary" TEXT,
    "preventiveActionsJson" JSONB,
    "timelineJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SreIncident_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SreIncident_incidentNumber_key" ON "SreIncident"("incidentNumber");
CREATE INDEX IF NOT EXISTS "SreIncident_status_severity_createdAt_idx" ON "SreIncident"("status", "severity", "createdAt");

CREATE TABLE IF NOT EXISTS "CapacitySnapshot" (
    "id" TEXT NOT NULL,
    "cpuLoadPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "memoryUsedMb" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "memoryTotalMb" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "dbConnectionsActive" INTEGER NOT NULL DEFAULT 0,
    "dbConnectionsMax" INTEGER NOT NULL DEFAULT 20,
    "dbSizeMb" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "uploadsSizeMb" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "redisMemoryMb" DOUBLE PRECISION,
    "queueDepth" INTEGER NOT NULL DEFAULT 0,
    "requestsPerMin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "p95LatencyMs" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "recommendation" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CapacitySnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CapacitySnapshot_createdAt_idx" ON "CapacitySnapshot"("createdAt");

-- V7 Module 2: DPDP Privacy & Breach Governance
CREATE TABLE IF NOT EXISTS "DataInventoryAsset" (
    "id" TEXT NOT NULL,
    "assetKey" TEXT NOT NULL,
    "dataCategory" TEXT NOT NULL,
    "personalDataFields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "purpose" TEXT NOT NULL,
    "lawfulBasis" TEXT NOT NULL,
    "dataSource" TEXT NOT NULL,
    "storageLocation" TEXT NOT NULL,
    "processingService" TEXT NOT NULL,
    "thirdPartyProcessors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "retentionDays" INTEGER NOT NULL,
    "taxLegalHoldRequired" BOOLEAN NOT NULL DEFAULT false,
    "accessRoles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "deletionProcedure" TEXT NOT NULL,
    "lastReviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DataInventoryAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DataInventoryAsset_assetKey_key" ON "DataInventoryAsset"("assetKey");

CREATE TABLE IF NOT EXISTS "ConsentHistoryEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "policyVersionId" TEXT,
    "policyVersion" TEXT,
    "source" TEXT NOT NULL DEFAULT 'WEB',
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConsentHistoryEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ConsentHistoryEntry_userId_createdAt_idx" ON "ConsentHistoryEntry"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "DataHoldAndDeletionLog" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "ruleKey" TEXT,
    "action" TEXT NOT NULL,
    "recordsAffected" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "legalHoldActive" BOOLEAN NOT NULL DEFAULT false,
    "executedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DataHoldAndDeletionLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "DataHoldAndDeletionLog_action_createdAt_idx" ON "DataHoldAndDeletionLog"("action", "createdAt");

CREATE TABLE IF NOT EXISTS "DataBreachRecord" (
    "id" TEXT NOT NULL,
    "breachNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'HIGH',
    "status" TEXT NOT NULL DEFAULT 'DETECTED',
    "affectedDataTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "estimatedAffectedUsers" INTEGER NOT NULL DEFAULT 0,
    "affectedUserIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "containmentSummary" TEXT,
    "harmAssessment" TEXT,
    "certInDueAt" TIMESTAMP(3) NOT NULL,
    "dpbDueAt" TIMESTAMP(3) NOT NULL,
    "certInNotifiedAt" TIMESTAMP(3),
    "dpbNotifiedAt" TIMESTAMP(3),
    "usersNotifiedAt" TIMESTAMP(3),
    "correctiveActions" TEXT,
    "evidenceHash" TEXT,
    "ownerId" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DataBreachRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DataBreachRecord_breachNumber_key" ON "DataBreachRecord"("breachNumber");
CREATE INDEX IF NOT EXISTS "DataBreachRecord_status_severity_createdAt_idx" ON "DataBreachRecord"("status", "severity", "createdAt");

-- V7 Module 3: Warranty Registration & Claims
CREATE TABLE IF NOT EXISTS "WarrantyRegistration" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "serialNumber" TEXT,
    "warrantyMonths" INTEGER NOT NULL DEFAULT 12,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WarrantyRegistration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WarrantyRegistration_orderItemId_key" ON "WarrantyRegistration"("orderItemId");
CREATE INDEX IF NOT EXISTS "WarrantyRegistration_buyerId_expiresAt_idx" ON "WarrantyRegistration"("buyerId", "expiresAt");
CREATE INDEX IF NOT EXISTS "WarrantyRegistration_sellerId_idx" ON "WarrantyRegistration"("sellerId");

CREATE TABLE IF NOT EXISTS "WarrantyClaim" (
    "id" TEXT NOT NULL,
    "claimNumber" TEXT NOT NULL,
    "registrationId" TEXT,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "claimType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "issueDescription" TEXT NOT NULL,
    "evidenceUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "sellerNote" TEXT,
    "repairPartnerNote" TEXT,
    "replacementOrderId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WarrantyClaim_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WarrantyClaim_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "WarrantyRegistration"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "WarrantyClaim_claimNumber_key" ON "WarrantyClaim"("claimNumber");
CREATE INDEX IF NOT EXISTS "WarrantyClaim_buyerId_status_idx" ON "WarrantyClaim"("buyerId", "status");
CREATE INDEX IF NOT EXISTS "WarrantyClaim_sellerId_status_idx" ON "WarrantyClaim"("sellerId", "status");
CREATE INDEX IF NOT EXISTS "WarrantyClaim_orderId_idx" ON "WarrantyClaim"("orderId");

-- V7 Module 4: Developer Portal Webhooks & Usage Logs
CREATE TABLE IF NOT EXISTS "PartnerWebhookDelivery" (
    "id" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "targetUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER,
    "responseSnippet" TEXT,
    "errorMessage" TEXT,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerWebhookDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PartnerWebhookDelivery_eventId_key" ON "PartnerWebhookDelivery"("eventId");
CREATE INDEX IF NOT EXISTS "PartnerWebhookDelivery_apiKeyId_createdAt_idx" ON "PartnerWebhookDelivery"("apiKeyId", "createdAt");
CREATE INDEX IF NOT EXISTS "PartnerWebhookDelivery_sellerId_status_createdAt_idx" ON "PartnerWebhookDelivery"("sellerId", "status", "createdAt");

CREATE TABLE IF NOT EXISTS "ApiKeyUsageLog" (
    "id" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "latencyMs" INTEGER NOT NULL,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApiKeyUsageLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ApiKeyUsageLog_apiKeyId_createdAt_idx" ON "ApiKeyUsageLog"("apiKeyId", "createdAt");
CREATE INDEX IF NOT EXISTS "ApiKeyUsageLog_sellerId_createdAt_idx" ON "ApiKeyUsageLog"("sellerId", "createdAt");

-- V7 Module 5: Accounting Periods & GST Credit/Debit Notes
CREATE TABLE IF NOT EXISTS "AccountingPeriod" (
    "id" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "periodType" TEXT NOT NULL DEFAULT 'MONTHLY',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "closingSummaryJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AccountingPeriod_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AccountingPeriod_periodKey_key" ON "AccountingPeriod"("periodKey");
CREATE INDEX IF NOT EXISTS "AccountingPeriod_status_startsAt_idx" ON "AccountingPeriod"("status", "startsAt");

CREATE TABLE IF NOT EXISTS "GstCreditDebitNote" (
    "id" TEXT NOT NULL,
    "noteNumber" TEXT NOT NULL,
    "noteType" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "returnRequestId" TEXT,
    "sellerId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "taxableAmountPaise" INTEGER NOT NULL,
    "cgstPaise" INTEGER NOT NULL DEFAULT 0,
    "sgstPaise" INTEGER NOT NULL DEFAULT 0,
    "igstPaise" INTEGER NOT NULL DEFAULT 0,
    "tcsReversalPaise" INTEGER NOT NULL DEFAULT 0,
    "totalAmountPaise" INTEGER NOT NULL,
    "placeOfSupplyState" TEXT,
    "sellerGstin" TEXT,
    "buyerGstin" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "issuedById" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GstCreditDebitNote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "GstCreditDebitNote_noteNumber_key" ON "GstCreditDebitNote"("noteNumber");
CREATE INDEX IF NOT EXISTS "GstCreditDebitNote_orderId_idx" ON "GstCreditDebitNote"("orderId");
CREATE INDEX IF NOT EXISTS "GstCreditDebitNote_sellerId_issuedAt_idx" ON "GstCreditDebitNote"("sellerId", "issuedAt");
CREATE INDEX IF NOT EXISTS "GstCreditDebitNote_noteType_status_idx" ON "GstCreditDebitNote"("noteType", "status");

-- V7 Module 7: BCDR Recovery Drill Logs
CREATE TABLE IF NOT EXISTS "RecoveryDrillLog" (
    "id" TEXT NOT NULL,
    "runbookId" TEXT NOT NULL,
    "drillType" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'ISOLATED_LOCAL',
    "status" TEXT NOT NULL,
    "achievedRtoMin" INTEGER,
    "achievedRpoMin" INTEGER,
    "notes" TEXT NOT NULL,
    "approvedById" TEXT,
    "executedById" TEXT,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RecoveryDrillLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RecoveryDrillLog_runbookId_executedAt_idx" ON "RecoveryDrillLog"("runbookId", "executedAt");
