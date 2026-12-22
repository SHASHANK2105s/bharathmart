-- Additive panels from Amazon & IndiaMART ecosystem audit:
-- 1. Amazon Account Health Rating (AHR) & Policy Appeals
-- 2. IndiaMART TradeKhata Digital Party Ledger
-- 3. IndiaMART Telesales, Account Manager & NACH Mandate Desk
-- 4. Amazon SP-API Solution Provider / Developer Console

CREATE TABLE IF NOT EXISTS "SellerPolicyViolation" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "productId" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "pointsDeducted" INTEGER NOT NULL DEFAULT 40,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "evidenceUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "appealRootCause" TEXT,
    "appealCorrectiveActions" TEXT,
    "appealPreventiveSteps" TEXT,
    "appealEvidenceUrl" TEXT,
    "appealSubmittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerPolicyViolation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SellerPolicyViolation_sellerId_status_idx" ON "SellerPolicyViolation"("sellerId", "status");
CREATE INDEX IF NOT EXISTS "SellerPolicyViolation_status_createdAt_idx" ON "SellerPolicyViolation"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "TradeKhataEntry" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "partyName" TEXT NOT NULL,
    "partyPhone" TEXT,
    "partyGstin" TEXT,
    "entryType" TEXT NOT NULL,
    "amountInr" DOUBLE PRECISION NOT NULL,
    "invoiceNumber" TEXT,
    "dueDate" TIMESTAMP(3),
    "paymentMode" TEXT NOT NULL DEFAULT 'UPI',
    "notes" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TradeKhataEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TradeKhataEntry_sellerId_partyName_idx" ON "TradeKhataEntry"("sellerId", "partyName");
CREATE INDEX IF NOT EXISTS "TradeKhataEntry_sellerId_dueDate_idx" ON "TradeKhataEntry"("sellerId", "dueDate");

CREATE TABLE IF NOT EXISTS "SellerAccountAssignment" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "accountManagerId" TEXT,
    "accountManagerName" TEXT NOT NULL,
    "accountManagerPhone" TEXT,
    "accountManagerEmail" TEXT,
    "telesalesStage" TEXT NOT NULL DEFAULT 'ONBOARDED',
    "recommendedPlan" TEXT,
    "renewalDueDate" TIMESTAMP(3),
    "lastCallAt" TIMESTAMP(3),
    "nextFollowUpAt" TIMESTAMP(3),
    "lastCallNotes" TEXT,
    "nachMandateStatus" TEXT NOT NULL DEFAULT 'NOT_ENROLLED',
    "nachBankRef" TEXT,
    "nachMaxAmountInr" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerAccountAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SellerAccountAssignment_sellerId_key" ON "SellerAccountAssignment"("sellerId");
CREATE INDEX IF NOT EXISTS "SellerAccountAssignment_telesalesStage_nextFollowUpAt_idx" ON "SellerAccountAssignment"("telesalesStage", "nextFollowUpAt");
CREATE INDEX IF NOT EXISTS "SellerAccountAssignment_nachMandateStatus_idx" ON "SellerAccountAssignment"("nachMandateStatus");

CREATE TABLE IF NOT EXISTS "DeveloperApp" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "organizationName" TEXT NOT NULL,
    "appName" TEXT NOT NULL,
    "appType" TEXT NOT NULL DEFAULT 'PRIVATE_SELLER_ERP',
    "description" TEXT NOT NULL,
    "callbackUrl" TEXT NOT NULL,
    "webhookUrl" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "clientId" TEXT NOT NULL,
    "clientSecretHash" TEXT NOT NULL,
    "clientSecretPrefix" TEXT NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'SANDBOX',
    "reviewStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "sandboxCallsCount" INTEGER NOT NULL DEFAULT 0,
    "lastSandboxPingAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeveloperApp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeveloperApp_clientId_key" ON "DeveloperApp"("clientId");
CREATE INDEX IF NOT EXISTS "DeveloperApp_ownerUserId_idx" ON "DeveloperApp"("ownerUserId");
CREATE INDEX IF NOT EXISTS "DeveloperApp_reviewStatus_idx" ON "DeveloperApp"("reviewStatus");
