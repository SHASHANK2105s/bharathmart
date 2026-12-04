-- Adds per-seller bank/payout accounts (Amazon-style marketplace split
-- payments via Razorpay Route) and the split-payment bookkeeping columns
-- on Order. See paymentAdapter.ts, seller.routes.ts, admin.routes.ts,
-- order.routes.ts.

-- CreateEnum
CREATE TYPE "PayoutAccountStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- AlterTable: seller-specific commission override
ALTER TABLE "SellerProfile" ADD COLUMN "commissionPercent" DOUBLE PRECISION;

-- AlterTable: split-payment bookkeeping on Order
ALTER TABLE "Order" ADD COLUMN "sellerPayoutAmount" DOUBLE PRECISION;
ALTER TABLE "Order" ADD COLUMN "platformCommission" DOUBLE PRECISION;
ALTER TABLE "Order" ADD COLUMN "razorpayTransferId" TEXT;

-- CreateTable
CREATE TABLE "SellerPayoutAccount" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "accountHolderName" TEXT NOT NULL,
    "accountNumberEnc" TEXT NOT NULL,
    "accountNumberLast4" TEXT NOT NULL,
    "ifscCode" TEXT NOT NULL,
    "bankName" TEXT,
    "panNumberEnc" TEXT,
    "businessType" TEXT NOT NULL DEFAULT 'individual',
    "razorpayAccountId" TEXT,
    "status" "PayoutAccountStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SellerPayoutAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SellerPayoutAccount_sellerId_key" ON "SellerPayoutAccount"("sellerId");

-- CreateIndex
CREATE UNIQUE INDEX "SellerPayoutAccount_razorpayAccountId_key" ON "SellerPayoutAccount"("razorpayAccountId");

-- AddForeignKey
ALTER TABLE "SellerPayoutAccount" ADD CONSTRAINT "SellerPayoutAccount_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
