-- Deployment-readiness pass (IndiaMART-parity): seller
-- certifications (admin-verified) and facility photo/video media,
-- shown on the storefront alongside the existing TrustSEAL/Verified
-- Exporter badges.

ALTER TYPE "NotificationType" ADD VALUE 'SELLER_CERTIFICATION_STATUS';

ALTER TABLE "SellerProfile" ADD COLUMN "facilityPhotos" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "SellerProfile" ADD COLUMN "facilityVideoUrl" TEXT;

CREATE TYPE "SellerCertificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

CREATE TABLE "SellerCertification" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "issuingBody" TEXT,
    "documentUrl" TEXT,
    "status" "SellerCertificationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SellerCertification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SellerCertification_sellerId_idx" ON "SellerCertification"("sellerId");
CREATE INDEX "SellerCertification_status_idx" ON "SellerCertification"("status");

ALTER TABLE "SellerCertification" ADD CONSTRAINT "SellerCertification_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
