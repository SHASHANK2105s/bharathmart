-- Phase 6 (stock alerts & Subscribe & Save gap-analysis items #8/#9):
-- StockAlert ("notify me when back in stock"), Product low-stock
-- threshold/notified-at tracking, and SubscribeAndSave (recurring
-- reorders). Purely additive.

-- New NotificationType values first, each its own statement/transaction
-- (see the same Postgres note in 20260903090000_push_notifications) —
-- nothing later in this migration reads any of them back.
ALTER TYPE "NotificationType" ADD VALUE 'BACK_IN_STOCK';
ALTER TYPE "NotificationType" ADD VALUE 'LOW_STOCK';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIBE_AND_SAVE_ORDER';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIBE_AND_SAVE_FAILED';

CREATE TABLE "StockAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "StockAlert_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StockAlert_userId_productId_key" ON "StockAlert"("userId", "productId");
CREATE INDEX "StockAlert_productId_idx" ON "StockAlert"("productId");

ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Product" ADD COLUMN "lowStockThreshold" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "Product" ADD COLUMN "lowStockNotifiedAt" TIMESTAMP(3);

CREATE TYPE "SubscribeFrequency" AS ENUM ('WEEKLY', 'MONTHLY');
CREATE TYPE "SubscribeAndSaveStatus" AS ENUM ('ACTIVE', 'PAUSED', 'CANCELLED');

CREATE TABLE "SubscribeAndSave" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "frequency" "SubscribeFrequency" NOT NULL,
    "addressId" TEXT NOT NULL,
    "savedPaymentMethodId" TEXT NOT NULL,
    "status" "SubscribeAndSaveStatus" NOT NULL DEFAULT 'ACTIVE',
    "nextOrderAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOrderId" TEXT,
    "lastAttemptFailedAt" TIMESTAMP(3),
    "lastAttemptError" TEXT,

    CONSTRAINT "SubscribeAndSave_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SubscribeAndSave_buyerId_idx" ON "SubscribeAndSave"("buyerId");
CREATE INDEX "SubscribeAndSave_status_nextOrderAt_idx" ON "SubscribeAndSave"("status", "nextOrderAt");

ALTER TABLE "SubscribeAndSave" ADD CONSTRAINT "SubscribeAndSave_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscribeAndSave" ADD CONSTRAINT "SubscribeAndSave_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscribeAndSave" ADD CONSTRAINT "SubscribeAndSave_addressId_fkey" FOREIGN KEY ("addressId") REFERENCES "Address"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscribeAndSave" ADD CONSTRAINT "SubscribeAndSave_savedPaymentMethodId_fkey" FOREIGN KEY ("savedPaymentMethodId") REFERENCES "SavedPaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
