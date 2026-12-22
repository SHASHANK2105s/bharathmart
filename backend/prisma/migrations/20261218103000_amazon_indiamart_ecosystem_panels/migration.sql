-- Amazon & IndiaMART Ecosystem Panels Integration:
-- 1. Roles: AFFILIATE (Amazon Associates / Influencers), DELIVERY_PARTNER (Amazon Flex / Relay Carrier)
-- 2. SellerProfile Verified Exporter fields (IndiaMART Verified Exporter)
-- 3. Order.affiliateCode attribution field
-- 4. Tables: SellerTeamMember, BrandRegistry, BrandInfringementClaim, AffiliateProfile,
--    AffiliateLink, AffiliateCommission, DeliveryPartnerProfile, DeliveryAssignment

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'AFFILIATE';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'DELIVERY_PARTNER';

ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "exportReady" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "exportCountries" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "acceptedIncoterms" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "exportCertifications" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "primaryExportPort" TEXT;

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "affiliateCode" TEXT;

CREATE TABLE IF NOT EXISTS "SellerTeamMember" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "userId" TEXT,
    "invitedEmail" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "staffRole" TEXT NOT NULL DEFAULT 'LEAD_MANAGER',
    "permissionsJson" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "invitedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SellerTeamMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BrandRegistry" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "brandName" TEXT NOT NULL,
    "trademarkNumber" TEXT NOT NULL,
    "trademarkClass" TEXT NOT NULL DEFAULT 'Class 7 (Machinery)',
    "jurisdiction" TEXT NOT NULL DEFAULT 'IN',
    "officialWebsite" TEXT,
    "certificateUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "adminNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BrandRegistry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BrandInfringementClaim" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "reportedBySellerId" TEXT NOT NULL,
    "targetProductId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidenceUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BrandInfringementClaim_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AffiliateProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "affiliateCode" TEXT NOT NULL,
    "channelName" TEXT NOT NULL,
    "platformType" TEXT NOT NULL DEFAULT 'CONTENT_CREATOR',
    "socialOrSiteUrl" TEXT,
    "payoutUpiOrBank" TEXT,
    "commissionRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 4,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "totalClicks" INTEGER NOT NULL DEFAULT 0,
    "totalOrders" INTEGER NOT NULL DEFAULT 0,
    "totalEarnedInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paidOutInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AffiliateProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AffiliateLink" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "productId" TEXT,
    "categorySlug" TEXT,
    "shortSlug" TEXT NOT NULL,
    "label" TEXT,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "conversions" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AffiliateLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AffiliateCommission" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderAmountInr" DOUBLE PRECISION NOT NULL,
    "commissionRatePercent" DOUBLE PRECISION NOT NULL,
    "commissionInr" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "payoutRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),
    CONSTRAINT "AffiliateCommission_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DeliveryPartnerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "vehicleType" TEXT NOT NULL DEFAULT 'CARGO_VAN',
    "vehicleRegNumber" TEXT NOT NULL,
    "licenseNumber" TEXT,
    "operatingCities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "operatingStates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "totalDeliveries" INTEGER NOT NULL DEFAULT 0,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 5.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryPartnerProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "DeliveryAssignment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "pickupCity" TEXT NOT NULL,
    "dropCity" TEXT NOT NULL,
    "payoutInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'CLAIMED',
    "podNote" TEXT,
    "podPhotoUrl" TEXT,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pickedUpAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SellerTeamMember_sellerId_invitedEmail_key" ON "SellerTeamMember"("sellerId", "invitedEmail");
CREATE INDEX IF NOT EXISTS "SellerTeamMember_userId_status_idx" ON "SellerTeamMember"("userId", "status");
CREATE INDEX IF NOT EXISTS "SellerTeamMember_sellerId_status_idx" ON "SellerTeamMember"("sellerId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "BrandRegistry_trademarkNumber_key" ON "BrandRegistry"("trademarkNumber");
CREATE INDEX IF NOT EXISTS "BrandRegistry_sellerId_status_idx" ON "BrandRegistry"("sellerId", "status");
CREATE INDEX IF NOT EXISTS "BrandRegistry_brandName_idx" ON "BrandRegistry"("brandName");

CREATE INDEX IF NOT EXISTS "BrandInfringementClaim_status_createdAt_idx" ON "BrandInfringementClaim"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "BrandInfringementClaim_targetProductId_idx" ON "BrandInfringementClaim"("targetProductId");

CREATE UNIQUE INDEX IF NOT EXISTS "AffiliateProfile_userId_key" ON "AffiliateProfile"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "AffiliateProfile_affiliateCode_key" ON "AffiliateProfile"("affiliateCode");
CREATE INDEX IF NOT EXISTS "AffiliateProfile_status_idx" ON "AffiliateProfile"("status");

CREATE UNIQUE INDEX IF NOT EXISTS "AffiliateLink_shortSlug_key" ON "AffiliateLink"("shortSlug");
CREATE INDEX IF NOT EXISTS "AffiliateLink_affiliateId_idx" ON "AffiliateLink"("affiliateId");

CREATE UNIQUE INDEX IF NOT EXISTS "AffiliateCommission_orderId_key" ON "AffiliateCommission"("orderId");
CREATE INDEX IF NOT EXISTS "AffiliateCommission_affiliateId_status_idx" ON "AffiliateCommission"("affiliateId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryPartnerProfile_userId_key" ON "DeliveryPartnerProfile"("userId");
CREATE INDEX IF NOT EXISTS "DeliveryPartnerProfile_verificationStatus_isAvailable_idx" ON "DeliveryPartnerProfile"("verificationStatus", "isAvailable");

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryAssignment_orderId_partnerId_key" ON "DeliveryAssignment"("orderId", "partnerId");
CREATE INDEX IF NOT EXISTS "DeliveryAssignment_partnerId_status_idx" ON "DeliveryAssignment"("partnerId", "status");

DO $$ BEGIN
  ALTER TABLE "SellerTeamMember" ADD CONSTRAINT "SellerTeamMember_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SellerTeamMember" ADD CONSTRAINT "SellerTeamMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BrandRegistry" ADD CONSTRAINT "BrandRegistry_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BrandInfringementClaim" ADD CONSTRAINT "BrandInfringementClaim_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "BrandRegistry"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BrandInfringementClaim" ADD CONSTRAINT "BrandInfringementClaim_reportedBySellerId_fkey" FOREIGN KEY ("reportedBySellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BrandInfringementClaim" ADD CONSTRAINT "BrandInfringementClaim_targetProductId_fkey" FOREIGN KEY ("targetProductId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "AffiliateProfile" ADD CONSTRAINT "AffiliateProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AffiliateLink" ADD CONSTRAINT "AffiliateLink_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "AffiliateProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AffiliateLink" ADD CONSTRAINT "AffiliateLink_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AffiliateCommission" ADD CONSTRAINT "AffiliateCommission_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "AffiliateProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AffiliateCommission" ADD CONSTRAINT "AffiliateCommission_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DeliveryPartnerProfile" ADD CONSTRAINT "DeliveryPartnerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "DeliveryAssignment" ADD CONSTRAINT "DeliveryAssignment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "DeliveryAssignment" ADD CONSTRAINT "DeliveryAssignment_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "DeliveryPartnerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
