CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS "AiDecisionAudit" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "workflowId" TEXT,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "modelVersion" TEXT NOT NULL,
  "inputHash" TEXT,
  "score" DOUBLE PRECISION,
  "policyFlags" JSONB,
  "decision" JSONB,
  "approved" BOOLEAN NOT NULL DEFAULT FALSE,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "AiDecisionAudit_workflowId_idx"
  ON "AiDecisionAudit" ("workflowId");

CREATE INDEX IF NOT EXISTS "AiDecisionAudit_actorUserId_idx"
  ON "AiDecisionAudit" ("actorUserId");

CREATE TABLE IF NOT EXISTS "AiMarketplaceEvent" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" TEXT,
  "eventType" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "AiMarketplaceEvent_eventType_createdAt_idx"
  ON "AiMarketplaceEvent" ("eventType", "createdAt");

CREATE INDEX IF NOT EXISTS "AiMarketplaceEvent_userId_createdAt_idx"
  ON "AiMarketplaceEvent" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "AiTrustSnapshot" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "score" DOUBLE PRECISION NOT NULL,
  "band" TEXT NOT NULL,
  "reasons" JSONB,
  "flags" JSONB,
  "modelVersion" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "AiTrustSnapshot_entity_idx"
  ON "AiTrustSnapshot" ("entityType", "entityId", "createdAt");
