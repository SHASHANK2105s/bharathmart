-- CreateEnum
CREATE TYPE "OfferCondition" AS ENUM ('NEW', 'REFURBISHED', 'OPEN_BOX');

-- CreateTable
CREATE TABLE "ProductOffer" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "compareAtPrice" DOUBLE PRECISION,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "minOrderQty" INTEGER NOT NULL DEFAULT 1,
    "condition" "OfferCondition" NOT NULL DEFAULT 'NEW',
    "deliverySpeed" "DeliverySpeed" NOT NULL DEFAULT 'STANDARD',
    "shippingFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "warranty" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isBuyBoxWinner" BOOLEAN NOT NULL DEFAULT false,
    "buyBoxScore" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductOffer_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "CartItem" ADD COLUMN "offerId" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN "offerId" TEXT;

-- CreateIndex
CREATE INDEX "ProductOffer_productId_isActive_price_idx" ON "ProductOffer"("productId", "isActive", "price");

-- CreateIndex
CREATE INDEX "ProductOffer_sellerId_idx" ON "ProductOffer"("sellerId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductOffer_productId_sellerId_key" ON "ProductOffer"("productId", "sellerId");

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CartItem" ADD CONSTRAINT "CartItem_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "ProductOffer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "ProductOffer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

