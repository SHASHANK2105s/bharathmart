-- Sponsored/promoted listings — sellers pay (via the existing
-- PAYMENT_PROVIDER mock/Razorpay flow) to boost a product's search
-- ranking for N days. See ProductBoost and utils/boostPricing.ts.

CREATE TYPE "BoostStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'CANCELLED');

CREATE TABLE "ProductBoost" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "amountInr" DOUBLE PRECISION NOT NULL,
    "status" "BoostStatus" NOT NULL DEFAULT 'PENDING',
    "startAt" TIMESTAMP(3),
    "endAt" TIMESTAMP(3),
    "paymentStatus" TEXT NOT NULL DEFAULT 'pending',
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductBoost_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductBoost_razorpayOrderId_key" ON "ProductBoost"("razorpayOrderId");
CREATE INDEX "ProductBoost_productId_idx" ON "ProductBoost"("productId");
CREATE INDEX "ProductBoost_sellerId_idx" ON "ProductBoost"("sellerId");
CREATE INDEX "ProductBoost_status_endAt_idx" ON "ProductBoost"("status", "endAt");

ALTER TABLE "ProductBoost" ADD CONSTRAINT "ProductBoost_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductBoost" ADD CONSTRAINT "ProductBoost_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
