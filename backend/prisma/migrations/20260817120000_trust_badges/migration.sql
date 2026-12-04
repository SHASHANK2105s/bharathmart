-- Tiered trust badges (gap-analysis item — previously only a single
-- VERIFIED flag existed). Adds a paid trust-badge tier on SellerProfile
-- plus a request/review table admins act on the same way they already
-- review GST/KYC verification.

CREATE TYPE "TrustBadgeTier" AS ENUM ('NONE', 'TRUSTSEAL', 'VERIFIED_EXPORTER');
CREATE TYPE "TrustBadgeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TYPE "NotificationType" ADD VALUE 'TRUST_BADGE_STATUS';

ALTER TABLE "SellerProfile" ADD COLUMN "trustBadgeTier" "TrustBadgeTier" NOT NULL DEFAULT 'NONE';
ALTER TABLE "SellerProfile" ADD COLUMN "iecCode" TEXT;

CREATE TABLE "TrustBadgeRequest" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "tier" "TrustBadgeTier" NOT NULL,
    "docUrl" TEXT,
    "note" TEXT,
    "status" "TrustBadgeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "TrustBadgeRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TrustBadgeRequest_sellerId_createdAt_idx" ON "TrustBadgeRequest"("sellerId", "createdAt");
CREATE INDEX "TrustBadgeRequest_status_createdAt_idx" ON "TrustBadgeRequest"("status", "createdAt");

ALTER TABLE "TrustBadgeRequest" ADD CONSTRAINT "TrustBadgeRequest_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
