-- Forward-only migration: enterprise security, indexes, BuyRequirement quotes, B2B checkout/installation/escrow durability

-- 1. User / Profile / Category / Discovery indexes
CREATE INDEX IF NOT EXISTS "User_role_isBanned_idx" ON "User"("role", "isBanned");
CREATE INDEX IF NOT EXISTS "User_deletedAt_idx" ON "User"("deletedAt");

CREATE INDEX IF NOT EXISTS "SellerProfile_status_idx" ON "SellerProfile"("status");
CREATE INDEX IF NOT EXISTS "SellerProfile_city_idx" ON "SellerProfile"("city");
CREATE INDEX IF NOT EXISTS "SellerProfile_verificationStatus_idx" ON "SellerProfile"("verificationStatus");
CREATE INDEX IF NOT EXISTS "SellerProfile_accountType_idx" ON "SellerProfile"("accountType");

CREATE INDEX IF NOT EXISTS "AgentProfile_status_idx" ON "AgentProfile"("status");
CREATE INDEX IF NOT EXISTS "Category_parentId_idx" ON "Category"("parentId");

CREATE INDEX IF NOT EXISTS "Inquiry_buyerId_idx" ON "Inquiry"("buyerId");
CREATE INDEX IF NOT EXISTS "Inquiry_sellerId_idx" ON "Inquiry"("sellerId");
CREATE INDEX IF NOT EXISTS "Inquiry_productId_idx" ON "Inquiry"("productId");

CREATE INDEX IF NOT EXISTS "BuyRequirement_buyerId_idx" ON "BuyRequirement"("buyerId");
CREATE INDEX IF NOT EXISTS "BuyRequirement_categoryId_status_idx" ON "BuyRequirement"("categoryId", "status");

CREATE INDEX IF NOT EXISTS "Review_sellerId_idx" ON "Review"("sellerId");
CREATE INDEX IF NOT EXISTS "Review_buyerId_idx" ON "Review"("buyerId");

CREATE INDEX IF NOT EXISTS "Address_userId_idx" ON "Address"("userId");

CREATE INDEX IF NOT EXISTS "Order_sellerId_idx" ON "Order"("sellerId");
CREATE INDEX IF NOT EXISTS "Order_status_idx" ON "Order"("status");
CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt");
CREATE INDEX IF NOT EXISTS "Order_razorpayPaymentId_idx" ON "Order"("razorpayPaymentId");
CREATE INDEX IF NOT EXISTS "Order_trackingNumber_idx" ON "Order"("trackingNumber");

CREATE INDEX IF NOT EXISTS "OrderItem_orderId_idx" ON "OrderItem"("orderId");

CREATE INDEX IF NOT EXISTS "Conversation_sellerId_idx" ON "Conversation"("sellerId");
CREATE INDEX IF NOT EXISTS "ConversationParticipant_userId_idx" ON "ConversationParticipant"("userId");
CREATE INDEX IF NOT EXISTS "Report_status_createdAt_idx" ON "Report"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "PromoBanner_isActive_sortOrder_idx" ON "PromoBanner"("isActive", "sortOrder");

-- 2. CartItem multi-seller Buy Box uniqueness upgrade
DROP INDEX IF EXISTS "CartItem_cartId_productId_variantId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "CartItem_cartId_productId_variantId_offerId_key"
  ON "CartItem"("cartId", "productId", "variantId", "offerId");
CREATE UNIQUE INDEX IF NOT EXISTS "CartItem_coalesce_unique_idx"
  ON "CartItem"("cartId", "productId", COALESCE("variantId", ''), COALESCE("offerId", ''));

-- 3. Quotation flexible linkage to BuyRequirement or Inquiry
ALTER TABLE "Quotation" ALTER COLUMN "inquiryId" DROP NOT NULL;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "buyRequirementId" TEXT;
CREATE INDEX IF NOT EXISTS "Quotation_buyRequirementId_idx" ON "Quotation"("buyRequirementId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Quotation_buyRequirementId_fkey') THEN
    ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_buyRequirementId_fkey"
      FOREIGN KEY ("buyRequirementId") REFERENCES "BuyRequirement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Order installation preferences & quotation reference
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "requestInstallation" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "installationDate" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "quotationId" TEXT;
CREATE INDEX IF NOT EXISTS "Order_quotationId_idx" ON "Order"("quotationId");

-- 5. Durable Escrow Transaction & Milestone tables
CREATE TABLE IF NOT EXISTS "EscrowTransaction" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "totalLockedAmount" DOUBLE PRECISION NOT NULL,
  "platformCommission" DOUBLE PRECISION NOT NULL,
  "netSellerAmount" DOUBLE PRECISION NOT NULL,
  "escrowStatus" TEXT NOT NULL DEFAULT 'FUNDS_LOCKED',
  "releasedAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EscrowTransaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EscrowTransaction_orderId_key" UNIQUE ("orderId"),
  CONSTRAINT "EscrowTransaction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EscrowTransaction_buyerId_idx" ON "EscrowTransaction"("buyerId");
CREATE INDEX IF NOT EXISTS "EscrowTransaction_sellerId_idx" ON "EscrowTransaction"("sellerId");
CREATE INDEX IF NOT EXISTS "EscrowTransaction_escrowStatus_idx" ON "EscrowTransaction"("escrowStatus");

CREATE TABLE IF NOT EXISTS "EscrowMilestone" (
  "id" TEXT NOT NULL,
  "escrowId" TEXT NOT NULL,
  "milestoneCode" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "percentage" INTEGER NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'LOCKED',
  "unlockedAt" TIMESTAMP(3),
  "releasedAt" TIMESTAMP(3),
  "razorpayTransferId" TEXT,
  "proofNote" TEXT,
  "proofUrl" TEXT,
  CONSTRAINT "EscrowMilestone_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EscrowMilestone_escrowId_milestoneCode_key" UNIQUE ("escrowId", "milestoneCode"),
  CONSTRAINT "EscrowMilestone_escrowId_fkey" FOREIGN KEY ("escrowId") REFERENCES "EscrowTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EscrowMilestone_status_idx" ON "EscrowMilestone"("status");

-- 6. Durable Admin AI Auto-Pilot state & audit log
CREATE TABLE IF NOT EXISTS "AutoPilotSetting" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "autoPilotActive" BOOLEAN NOT NULL DEFAULT true,
  "sellersAutoApproved" INTEGER NOT NULL DEFAULT 0,
  "sellersFlagged" INTEGER NOT NULL DEFAULT 0,
  "agentsAutoApproved" INTEGER NOT NULL DEFAULT 0,
  "productsAutoApproved" INTEGER NOT NULL DEFAULT 0,
  "productsRejected" INTEGER NOT NULL DEFAULT 0,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AutoPilotSetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AutoPilotLog" (
  "id" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "entityName" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0.9,
  "actorId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AutoPilotLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AutoPilotLog_entityType_createdAt_idx" ON "AutoPilotLog"("entityType", "createdAt");
CREATE INDEX IF NOT EXISTS "AutoPilotLog_createdAt_idx" ON "AutoPilotLog"("createdAt");
