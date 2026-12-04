-- "Connect on WhatsApp" buyer-seller lead contact (IndiaMART-parity).
-- whatsappNumber is separate from User.phone since a seller may run
-- WhatsApp Business from a different number than their login phone.
-- It's only surfaced to buyers once verificationStatus is VERIFIED
-- (enforced in application code via withGatedWhatsapp(), not here).

-- AlterTable
ALTER TABLE "SellerProfile" ADD COLUMN "whatsappNumber" TEXT;

-- CreateTable
CREATE TABLE "WhatsappClick" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "productId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappClick_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsappClick_sellerId_createdAt_idx" ON "WhatsappClick"("sellerId", "createdAt");

-- AddForeignKey
ALTER TABLE "WhatsappClick" ADD CONSTRAINT "WhatsappClick_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsappClick" ADD CONSTRAINT "WhatsappClick_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
