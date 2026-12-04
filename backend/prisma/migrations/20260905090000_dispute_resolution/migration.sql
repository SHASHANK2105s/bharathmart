-- Phase 3 (dispute resolution / buyer protection gap-analysis item):
-- DisputeCase + DisputeEvidence. Purely additive — no existing table is
-- altered except adding the back-relation implied by DisputeCase.order/
-- .buyer/.seller (handled via the new table's own FKs below, nothing on
-- Order/User/SellerProfile themselves needs a column).

CREATE TYPE "DisputeParty" AS ENUM ('BUYER', 'SELLER');
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'EVIDENCE_SUBMITTED', 'UNDER_REVIEW', 'RESOLVED');
CREATE TYPE "DisputeResolution" AS ENUM ('REFUND_BUYER', 'REPLACEMENT', 'NO_ACTION');

CREATE TABLE "DisputeCase" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "openedBy" "DisputeParty" NOT NULL,
    "openedByUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" "DisputeResolution",
    "resolutionNote" TEXT,
    "refundAmount" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "slaDueAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisputeCase_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DisputeCase_orderId_idx" ON "DisputeCase"("orderId");
CREATE INDEX "DisputeCase_buyerId_idx" ON "DisputeCase"("buyerId");
CREATE INDEX "DisputeCase_sellerId_idx" ON "DisputeCase"("sellerId");
CREATE INDEX "DisputeCase_status_idx" ON "DisputeCase"("status");

ALTER TABLE "DisputeCase" ADD CONSTRAINT "DisputeCase_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DisputeCase" ADD CONSTRAINT "DisputeCase_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DisputeCase" ADD CONSTRAINT "DisputeCase_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DisputeEvidence" (
    "id" TEXT NOT NULL,
    "disputeId" TEXT NOT NULL,
    "uploadedByUserId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisputeEvidence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DisputeEvidence_disputeId_idx" ON "DisputeEvidence"("disputeId");

ALTER TABLE "DisputeEvidence" ADD CONSTRAINT "DisputeEvidence_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "DisputeCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
