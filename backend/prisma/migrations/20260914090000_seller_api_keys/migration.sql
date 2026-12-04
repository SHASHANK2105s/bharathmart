-- Phase 8 (seller API for catalog/inventory sync gap-analysis item #7):
-- SellerApiKey — API-key auth scoped per seller, plus optional webhook
-- delivery config on the same key. Purely additive.

CREATE TABLE "SellerApiKey" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "webhookUrl" TEXT,
    "webhookSecret" TEXT,

    CONSTRAINT "SellerApiKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SellerApiKey_keyPrefix_key" ON "SellerApiKey"("keyPrefix");
CREATE UNIQUE INDEX "SellerApiKey_keyHash_key" ON "SellerApiKey"("keyHash");
CREATE INDEX "SellerApiKey_sellerId_idx" ON "SellerApiKey"("sellerId");

ALTER TABLE "SellerApiKey" ADD CONSTRAINT "SellerApiKey_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
