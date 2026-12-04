-- Amazon-parity Phase 4: checkout & payments.
-- 1) Saved payment methods (tokenized via Razorpay) — a local, display-only
--    mirror of a buyer's saved-card/UPI tokens on Razorpay's own Customer &
--    Tokens API, keyed off a new User.razorpayCustomerId. No raw card data
--    is ever stored here (see SavedPaymentMethod's comment in schema.prisma).
-- 2) Gift wrapping / gift message, snapshotted onto Order at checkout time.
-- Both additive/nullable-or-defaulted so every existing row keeps working
-- unchanged — razorpayCustomerId is simply absent, giftWrap is false.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "razorpayCustomerId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "giftWrap" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "giftMessage" TEXT;
ALTER TABLE "Order" ADD COLUMN "giftWrapCharge" DOUBLE PRECISION DEFAULT 0;

-- CreateTable
CREATE TABLE "SavedPaymentMethod" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "razorpayTokenId" TEXT NOT NULL,
    "methodType" TEXT NOT NULL,
    "cardLast4" TEXT,
    "cardNetwork" TEXT,
    "cardType" TEXT,
    "cardIssuer" TEXT,
    "upiVpa" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedPaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedPaymentMethod_userId_idx" ON "SavedPaymentMethod"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SavedPaymentMethod_userId_razorpayTokenId_key" ON "SavedPaymentMethod"("userId", "razorpayTokenId");

-- AddForeignKey
ALTER TABLE "SavedPaymentMethod" ADD CONSTRAINT "SavedPaymentMethod_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
