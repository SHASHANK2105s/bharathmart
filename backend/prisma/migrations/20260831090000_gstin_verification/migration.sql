-- GSTIN auto-verification for sellers — automated lookup (see
-- utils/gstinAdapter.ts, GSTIN_VERIFICATION_PROVIDER env flag) against
-- SellerProfile.gstNo, independent of the existing manual
-- verificationStatus/verificationDocUrl admin-review flow.

CREATE TYPE "GstinVerificationStatus" AS ENUM ('NOT_SUBMITTED', 'VERIFIED', 'INVALID');

ALTER TABLE "SellerProfile" ADD COLUMN "gstinStatus" "GstinVerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED';
ALTER TABLE "SellerProfile" ADD COLUMN "gstinLegalName" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "gstinTradeName" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "gstinRegisteredState" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN "gstinCheckedAt" TIMESTAMP(3);
