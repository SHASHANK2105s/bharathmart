-- Pay-per-lead quota system: turns Plan.leadLimit (previously display-only
-- metadata in utils/plans.ts, never enforced) into an actual monthly cap on
-- how many leads a seller can engage with. See LeadCreditUsage in
-- schema.prisma and utils/leadCredits.ts for how usage/quota is computed.

CREATE TYPE "LeadCreditType" AS ENUM ('INQUIRY', 'BUY_REQUIREMENT');

CREATE TABLE "LeadCreditUsage" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "leadType" "LeadCreditType" NOT NULL,
    "leadId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadCreditUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LeadCreditUsage_sellerId_leadType_leadId_key" ON "LeadCreditUsage"("sellerId", "leadType", "leadId");

CREATE INDEX "LeadCreditUsage_sellerId_createdAt_idx" ON "LeadCreditUsage"("sellerId", "createdAt");

ALTER TABLE "LeadCreditUsage" ADD CONSTRAINT "LeadCreditUsage_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
