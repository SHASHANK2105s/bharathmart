-- Deployment-readiness pass (IndiaMART-parity): B2B sample-request flow.
-- A buyer can request a sample against an existing Inquiry before
-- committing to a full bulk RFQ; the seller approves/rejects and, once
-- approved, ships it and updates status through to delivery.

-- New NotificationType values for the sample-request flow's notify()
-- calls (see sample.routes.ts). Each ALTER TYPE ADD VALUE runs as its own
-- statement outside any surrounding transaction block requirement — safe
-- here since nothing in this same file's CREATE TABLE below references
-- NotificationType.
ALTER TYPE "NotificationType" ADD VALUE 'SAMPLE_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE 'SAMPLE_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE 'SAMPLE_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE 'SAMPLE_SHIPPED';

CREATE TYPE "SampleType" AS ENUM ('FREE', 'PAID');
CREATE TYPE "SampleRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'SHIPPED', 'DELIVERED');

CREATE TABLE "SampleRequest" (
    "id" TEXT NOT NULL,
    "inquiryId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "productId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "sampleType" "SampleType" NOT NULL,
    "price" DOUBLE PRECISION,
    "shippingAddressId" TEXT,
    "status" "SampleRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "sellerNote" TEXT,
    "trackingNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),

    CONSTRAINT "SampleRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SampleRequest_buyerId_idx" ON "SampleRequest"("buyerId");
CREATE INDEX "SampleRequest_sellerId_idx" ON "SampleRequest"("sellerId");
CREATE INDEX "SampleRequest_inquiryId_idx" ON "SampleRequest"("inquiryId");

ALTER TABLE "SampleRequest" ADD CONSTRAINT "SampleRequest_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "Inquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SampleRequest" ADD CONSTRAINT "SampleRequest_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SampleRequest" ADD CONSTRAINT "SampleRequest_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SampleRequest" ADD CONSTRAINT "SampleRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SampleRequest" ADD CONSTRAINT "SampleRequest_shippingAddressId_fkey" FOREIGN KEY ("shippingAddressId") REFERENCES "Address"("id") ON DELETE SET NULL ON UPDATE CASCADE;
