-- BharathMart V6 — Specialized Enterprise Panels, Governance & Production Operations (Safe Additive Migration)

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'DEVOPS_ENGINEER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SECURITY_OFFICER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'COMPLIANCE_OFFICER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'CATALOGUE_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'CUSTOMER_SUCCESS_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'LOGISTICS_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'WAREHOUSE_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'PROCUREMENT_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'INTEGRATION_MANAGER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'FINANCE_OFFICER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPPORT_AGENT';

ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "isRestricted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "restrictionNote" TEXT;

ALTER TABLE "ConsentRecord" ADD COLUMN IF NOT EXISTS "policyVersionId" TEXT,
ADD COLUMN IF NOT EXISTS "privacyVersion" TEXT,
ADD COLUMN IF NOT EXISTS "termsVersion" TEXT;

ALTER TABLE "InternalEmployee" ADD COLUMN IF NOT EXISTS "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "suspensionReason" TEXT,
ADD COLUMN IF NOT EXISTS "teamName" TEXT;

ALTER TABLE "OpsAlert" ADD COLUMN IF NOT EXISTS "recommendedAction" TEXT;

ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "isFeatured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "merchandisingBoost" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoleDefinition" (
    "id" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PermissionChangeLog" (
    "id" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT,
    "previousValue" JSONB,
    "newValue" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PermissionChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ReleaseRecord" (
    "id" TEXT NOT NULL,
    "versionTag" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'STAGING',
    "gitCommitSha" TEXT,
    "releaseNotes" TEXT NOT NULL,
    "buildVerified" BOOLEAN NOT NULL DEFAULT false,
    "testVerified" BOOLEAN NOT NULL DEFAULT false,
    "testSummary" TEXT,
    "migrationStatus" TEXT NOT NULL DEFAULT 'UP_TO_DATE',
    "rollbackReady" BOOLEAN NOT NULL DEFAULT false,
    "previousVersionTag" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "deployedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DeploymentEvent" (
    "id" TEXT NOT NULL,
    "releaseId" TEXT,
    "environment" TEXT NOT NULL DEFAULT 'STAGING',
    "versionTag" TEXT,
    "eventType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUCCESS',
    "actorId" TEXT,
    "actorEmail" TEXT,
    "summary" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeploymentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RecoveryRunbook" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'HIGH',
    "ownerRole" TEXT NOT NULL DEFAULT 'DEVOPS_ENGINEER',
    "stepsJson" JSONB NOT NULL,
    "lastTestedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecoveryRunbook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SecurityIncident" (
    "id" TEXT NOT NULL,
    "incidentNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedOfficerId" TEXT,
    "escalatedToId" TEXT,
    "evidenceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "resolutionSummary" TEXT,
    "postIncidentReport" TEXT,
    "reportedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecurityIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SecurityIncidentEvent" (
    "id" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityIncidentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FraudRiskCase" (
    "id" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "riskType" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "evidenceSummary" TEXT NOT NULL,
    "evidenceJson" JSONB,
    "assignedToId" TEXT,
    "decisionNote" TEXT,
    "autoSuspended" BOOLEAN NOT NULL DEFAULT false,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FraudRiskCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SecurityScanReport" (
    "id" TEXT NOT NULL,
    "scanType" TEXT NOT NULL,
    "scannerName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "findingsCount" INTEGER NOT NULL DEFAULT 0,
    "criticalCount" INTEGER NOT NULL DEFAULT 0,
    "highCount" INTEGER NOT NULL DEFAULT 0,
    "mediumCount" INTEGER NOT NULL DEFAULT 0,
    "lowCount" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT NOT NULL,
    "findingsJson" JSONB NOT NULL,
    "runById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityScanReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LegalPolicyVersion" (
    "id" TEXT NOT NULL,
    "policyType" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalPolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "GrievanceRecord" (
    "id" TEXT NOT NULL,
    "grievanceNumber" TEXT NOT NULL,
    "complainantUserId" TEXT,
    "complainantEmail" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "assignedOfficerId" TEXT,
    "slaDueAt" TIMESTAMP(3) NOT NULL,
    "resolutionNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GrievanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RegulatoryNotice" (
    "id" TEXT NOT NULL,
    "noticeNumber" TEXT NOT NULL,
    "authority" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedToId" TEXT,
    "documentUrl" TEXT,
    "responseSummary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatoryNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LegalDocument" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL DEFAULT 'INDIA',
    "version" TEXT NOT NULL DEFAULT '1.0',
    "fileUrl" TEXT,
    "ownerId" TEXT,
    "validUntil" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TaxComplianceTask" (
    "id" TEXT NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "filingType" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UPCOMING',
    "referenceNumber" TEXT,
    "ownerId" TEXT,
    "notes" TEXT,
    "filedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxComplianceTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DataSubjectRequest" (
    "id" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "slaDueAt" TIMESTAMP(3) NOT NULL,
    "assignedToId" TEXT,
    "notes" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataSubjectRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CategoryAttribute" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "dataType" TEXT NOT NULL DEFAULT 'TEXT',
    "unit" TEXT,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryAttribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProductVersionHistory" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "changeType" TEXT NOT NULL,
    "snapshotJson" JSONB NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductVersionHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MediaModerationItem" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "mediaUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "moderationNote" TEXT,
    "moderatedById" TEXT,
    "moderatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaModerationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MerchandisingRule" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ruleType" TEXT NOT NULL,
    "queryTerm" TEXT,
    "categoryId" TEXT,
    "productId" TEXT,
    "boostWeight" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MerchandisingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CrmInteractionLog" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "outcome" TEXT,
    "nextFollowUpAt" TIMESTAMP(3),
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrmInteractionLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CrmAccountState" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "lifecycleStage" TEXT NOT NULL DEFAULT 'ONBOARDING',
    "segmentTag" TEXT,
    "ownerId" TEXT,
    "healthNotes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmAccountState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WarehouseStaffAssignment" (
    "id" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "staffRole" TEXT NOT NULL,
    "shift" TEXT NOT NULL DEFAULT 'DAY',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarehouseStaffAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShipmentExceptionCase" (
    "id" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "shipmentId" TEXT,
    "exceptionType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "courierName" TEXT,
    "awbNumber" TEXT,
    "ownerId" TEXT,
    "evidenceUrl" TEXT,
    "claimAmountInr" DOUBLE PRECISION,
    "resolutionNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShipmentExceptionCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "IntegrationProviderConfig" (
    "id" TEXT NOT NULL,
    "serviceKey" TEXT NOT NULL,
    "providerName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'UNCONFIGURED',
    "slaTargetPct" DOUBLE PRECISION NOT NULL DEFAULT 99.9,
    "operationalOwner" TEXT,
    "recoveryInstructions" TEXT,
    "webhookStatus" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "lastErrorSummary" TEXT,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "lastSuccessAt" TIMESTAMP(3),
    "lastFailureAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "IntegrationIncident" (
    "id" TEXT NOT NULL,
    "serviceKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'HIGH',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "impactSummary" TEXT NOT NULL,
    "ownerId" TEXT,
    "resolutionNote" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationIncident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoleDefinition_roleKey_key" ON "RoleDefinition"("roleKey");
CREATE INDEX IF NOT EXISTS "PermissionChangeLog_targetType_targetId_createdAt_idx" ON "PermissionChangeLog"("targetType", "targetId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ReleaseRecord_versionTag_key" ON "ReleaseRecord"("versionTag");
CREATE INDEX IF NOT EXISTS "ReleaseRecord_environment_status_createdAt_idx" ON "ReleaseRecord"("environment", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "DeploymentEvent_environment_createdAt_idx" ON "DeploymentEvent"("environment", "createdAt");
CREATE INDEX IF NOT EXISTS "DeploymentEvent_eventType_createdAt_idx" ON "DeploymentEvent"("eventType", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "RecoveryRunbook_slug_key" ON "RecoveryRunbook"("slug");
CREATE UNIQUE INDEX IF NOT EXISTS "SecurityIncident_incidentNumber_key" ON "SecurityIncident"("incidentNumber");
CREATE INDEX IF NOT EXISTS "SecurityIncident_status_severity_createdAt_idx" ON "SecurityIncident"("status", "severity", "createdAt");
CREATE INDEX IF NOT EXISTS "SecurityIncident_assignedOfficerId_status_idx" ON "SecurityIncident"("assignedOfficerId", "status");
CREATE INDEX IF NOT EXISTS "SecurityIncidentEvent_incidentId_createdAt_idx" ON "SecurityIncidentEvent"("incidentId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "FraudRiskCase_caseNumber_key" ON "FraudRiskCase"("caseNumber");
CREATE INDEX IF NOT EXISTS "FraudRiskCase_status_severity_createdAt_idx" ON "FraudRiskCase"("status", "severity", "createdAt");
CREATE INDEX IF NOT EXISTS "FraudRiskCase_targetType_targetId_idx" ON "FraudRiskCase"("targetType", "targetId");
CREATE INDEX IF NOT EXISTS "SecurityScanReport_scanType_createdAt_idx" ON "SecurityScanReport"("scanType", "createdAt");
CREATE INDEX IF NOT EXISTS "LegalPolicyVersion_policyType_isActive_idx" ON "LegalPolicyVersion"("policyType", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "LegalPolicyVersion_policyType_version_key" ON "LegalPolicyVersion"("policyType", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "GrievanceRecord_grievanceNumber_key" ON "GrievanceRecord"("grievanceNumber");
CREATE INDEX IF NOT EXISTS "GrievanceRecord_status_slaDueAt_idx" ON "GrievanceRecord"("status", "slaDueAt");
CREATE INDEX IF NOT EXISTS "GrievanceRecord_assignedOfficerId_status_idx" ON "GrievanceRecord"("assignedOfficerId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "RegulatoryNotice_noticeNumber_key" ON "RegulatoryNotice"("noticeNumber");
CREATE INDEX IF NOT EXISTS "RegulatoryNotice_status_dueDate_idx" ON "RegulatoryNotice"("status", "dueDate");
CREATE INDEX IF NOT EXISTS "LegalDocument_docType_status_idx" ON "LegalDocument"("docType", "status");
CREATE INDEX IF NOT EXISTS "TaxComplianceTask_status_dueDate_idx" ON "TaxComplianceTask"("status", "dueDate");
CREATE UNIQUE INDEX IF NOT EXISTS "DataSubjectRequest_requestNumber_key" ON "DataSubjectRequest"("requestNumber");
CREATE INDEX IF NOT EXISTS "DataSubjectRequest_userId_status_idx" ON "DataSubjectRequest"("userId", "status");
CREATE INDEX IF NOT EXISTS "DataSubjectRequest_status_slaDueAt_idx" ON "DataSubjectRequest"("status", "slaDueAt");
CREATE UNIQUE INDEX IF NOT EXISTS "CategoryAttribute_categoryId_key_key" ON "CategoryAttribute"("categoryId", "key");
CREATE INDEX IF NOT EXISTS "ProductVersionHistory_productId_createdAt_idx" ON "ProductVersionHistory"("productId", "createdAt");
CREATE INDEX IF NOT EXISTS "MediaModerationItem_status_mediaType_createdAt_idx" ON "MediaModerationItem"("status", "mediaType", "createdAt");
CREATE INDEX IF NOT EXISTS "MediaModerationItem_productId_idx" ON "MediaModerationItem"("productId");
CREATE INDEX IF NOT EXISTS "MerchandisingRule_isActive_ruleType_idx" ON "MerchandisingRule"("isActive", "ruleType");
CREATE INDEX IF NOT EXISTS "CrmInteractionLog_entityType_entityId_createdAt_idx" ON "CrmInteractionLog"("entityType", "entityId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "CrmAccountState_entityType_entityId_key" ON "CrmAccountState"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "WarehouseStaffAssignment_warehouseId_isActive_idx" ON "WarehouseStaffAssignment"("warehouseId", "isActive");
CREATE UNIQUE INDEX IF NOT EXISTS "WarehouseStaffAssignment_warehouseId_userId_key" ON "WarehouseStaffAssignment"("warehouseId", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "ShipmentExceptionCase_caseNumber_key" ON "ShipmentExceptionCase"("caseNumber");
CREATE INDEX IF NOT EXISTS "ShipmentExceptionCase_status_exceptionType_createdAt_idx" ON "ShipmentExceptionCase"("status", "exceptionType", "createdAt");
CREATE INDEX IF NOT EXISTS "ShipmentExceptionCase_orderId_idx" ON "ShipmentExceptionCase"("orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "IntegrationProviderConfig_serviceKey_key" ON "IntegrationProviderConfig"("serviceKey");
CREATE INDEX IF NOT EXISTS "IntegrationIncident_serviceKey_status_createdAt_idx" ON "IntegrationIncident"("serviceKey", "status", "createdAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "DeploymentEvent" ADD CONSTRAINT "DeploymentEvent_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "ReleaseRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "SecurityIncidentEvent" ADD CONSTRAINT "SecurityIncidentEvent_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "SecurityIncident"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "CategoryAttribute" ADD CONSTRAINT "CategoryAttribute_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ProductVersionHistory" ADD CONSTRAINT "ProductVersionHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MediaModerationItem" ADD CONSTRAINT "MediaModerationItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MerchandisingRule" ADD CONSTRAINT "MerchandisingRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MerchandisingRule" ADD CONSTRAINT "MerchandisingRule_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
