-- CreateTable: OndcTransactionLog
CREATE TABLE IF NOT EXISTS "OndcTransactionLog" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "domain" TEXT NOT NULL DEFAULT 'ONDC:RET1A',
    "bapId" TEXT NOT NULL DEFAULT 'ondc-buyer-app.example.in',
    "bppId" TEXT NOT NULL DEFAULT 'bharathmart.in',
    "requestPayload" JSONB NOT NULL,
    "ackStatus" TEXT NOT NULL DEFAULT 'ACK',
    "linkedOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OndcTransactionLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "OndcTransactionLog_transactionId_action_idx" ON "OndcTransactionLog"("transactionId", "action");
CREATE INDEX IF NOT EXISTS "OndcTransactionLog_createdAt_idx" ON "OndcTransactionLog"("createdAt");

-- CreateTable: GroupBuyPool
CREATE TABLE IF NOT EXISTS "GroupBuyPool" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "productId" TEXT,
    "sellerId" TEXT,
    "creatorUserId" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'Units',
    "standardPriceInr" DOUBLE PRECISION NOT NULL,
    "pooledTierPriceInr" DOUBLE PRECISION NOT NULL,
    "targetQuantity" INTEGER NOT NULL,
    "committedQuantity" INTEGER NOT NULL DEFAULT 0,
    "minJoinQuantity" INTEGER NOT NULL DEFAULT 1,
    "deliveryCity" TEXT,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GroupBuyPool_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "GroupBuyPool_status_endsAt_idx" ON "GroupBuyPool"("status", "endsAt");
CREATE INDEX IF NOT EXISTS "GroupBuyPool_productId_idx" ON "GroupBuyPool"("productId");

-- CreateTable: GroupBuyCommitment
CREATE TABLE IF NOT EXISTS "GroupBuyCommitment" (
    "id" TEXT NOT NULL,
    "poolId" TEXT NOT NULL,
    "buyerUserId" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "totalCommittedInr" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GroupBuyCommitment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GroupBuyCommitment_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "GroupBuyPool"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "GroupBuyCommitment_poolId_idx" ON "GroupBuyCommitment"("poolId");
CREATE INDEX IF NOT EXISTS "GroupBuyCommitment_buyerUserId_idx" ON "GroupBuyCommitment"("buyerUserId");

-- CreateTable: SupplierEsgProfile
CREATE TABLE IF NOT EXISTS "SupplierEsgProfile" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "iso14001Certified" BOOLEAN NOT NULL DEFAULT false,
    "zldWaterCompliant" BOOLEAN NOT NULL DEFAULT false,
    "cbamExportReady" BOOLEAN NOT NULL DEFAULT false,
    "renewableEnergyPct" INTEGER NOT NULL DEFAULT 0,
    "recycledPackagingPct" INTEGER NOT NULL DEFAULT 0,
    "greenMsmeTier" TEXT NOT NULL DEFAULT 'BRONZE',
    "esgScore" INTEGER NOT NULL DEFAULT 55,
    "certificateDocUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupplierEsgProfile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SupplierEsgProfile_sellerId_key" ON "SupplierEsgProfile"("sellerId");
CREATE INDEX IF NOT EXISTS "SupplierEsgProfile_greenMsmeTier_esgScore_idx" ON "SupplierEsgProfile"("greenMsmeTier", "esgScore");

-- CreateTable: AssetPassport
CREATE TABLE IF NOT EXISTS "AssetPassport" (
    "id" TEXT NOT NULL,
    "passportCode" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "serialNumber" TEXT,
    "orderId" TEXT,
    "buyerUserId" TEXT,
    "sellerId" TEXT,
    "sellerName" TEXT,
    "manualUrl" TEXT,
    "compatibleSpareIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "warrantyExpiresAt" TIMESTAMP(3),
    "lastServicedAt" TIMESTAMP(3),
    "esgCarbonSavedKg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "specsSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssetPassport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AssetPassport_passportCode_key" ON "AssetPassport"("passportCode");
CREATE INDEX IF NOT EXISTS "AssetPassport_productId_idx" ON "AssetPassport"("productId");
CREATE INDEX IF NOT EXISTS "AssetPassport_orderId_idx" ON "AssetPassport"("orderId");
