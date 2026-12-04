-- Click-to-call with number masking (gap-analysis item: only WhatsApp-click
-- analytics existed before; buyers had no way to call a seller without the
-- seller's real phone number being exposed client-side). See
-- utils/callMaskingAdapter.ts for how the masked number is produced.

CREATE TABLE "CallClick" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "productId" TEXT,
    "maskedNumber" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CallClick_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CallClick_sellerId_createdAt_idx" ON "CallClick"("sellerId", "createdAt");

ALTER TABLE "CallClick" ADD CONSTRAINT "CallClick_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CallClick" ADD CONSTRAINT "CallClick_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
