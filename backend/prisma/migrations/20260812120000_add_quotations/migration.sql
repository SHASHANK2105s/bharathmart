-- Structured "Quotation" feature on top of the existing Inquiry/RFQ flow
-- (IndiaMART-style Compare Quotes). Inquiry.status still tracks whether a
-- seller has engaged at all (NEW/RESPONDED/CLOSED); a Quotation is the
-- seller's actual priced offer, and a single inquiry can carry several
-- (re-quotes / negotiation), so buyers always compare the latest per seller.

ALTER TYPE "NotificationType" ADD VALUE 'QUOTATION_RECEIVED';
ALTER TYPE "NotificationType" ADD VALUE 'QUOTATION_ACCEPTED';
ALTER TYPE "NotificationType" ADD VALUE 'QUOTATION_REJECTED';

CREATE TYPE "QuotationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'EXPIRED');

CREATE TABLE "Quotation" (
    "id" TEXT NOT NULL,
    "inquiryId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "moq" INTEGER NOT NULL,
    "deliveryTimeDays" INTEGER NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "terms" TEXT,
    "status" "QuotationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quotation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Quotation_inquiryId_idx" ON "Quotation"("inquiryId");

CREATE INDEX "Quotation_sellerId_idx" ON "Quotation"("sellerId");

ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "Inquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
