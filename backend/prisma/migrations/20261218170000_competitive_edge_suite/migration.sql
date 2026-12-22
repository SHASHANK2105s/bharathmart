-- CreateTable: ReverseAuction
CREATE TABLE IF NOT EXISTS "ReverseAuction" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "categorySlug" TEXT,
    "buyRequirementId" TEXT,
    "buyerId" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit" TEXT NOT NULL DEFAULT 'Units',
    "deliveryCity" TEXT,
    "startingCeilingPrice" DOUBLE PRECISION NOT NULL,
    "currentLowestPrice" DOUBLE PRECISION,
    "minDecrementInr" DOUBLE PRECISION NOT NULL DEFAULT 500,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "autoExtendSeconds" INTEGER NOT NULL DEFAULT 120,
    "extensionCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'LIVE',
    "awardedBidId" TEXT,
    "awardedSellerId" TEXT,
    "awardedOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReverseAuction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ReverseAuction_status_endsAt_idx" ON "ReverseAuction"("status", "endsAt");
CREATE INDEX IF NOT EXISTS "ReverseAuction_buyerId_idx" ON "ReverseAuction"("buyerId");

-- CreateTable: ReverseAuctionBid
CREATE TABLE IF NOT EXISTS "ReverseAuctionBid" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "sellerUserId" TEXT NOT NULL,
    "sellerName" TEXT NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "totalPrice" DOUBLE PRECISION NOT NULL,
    "gstRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "leadTimeDays" INTEGER NOT NULL DEFAULT 7,
    "warrantyMonths" INTEGER NOT NULL DEFAULT 12,
    "notes" TEXT,
    "isWinning" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReverseAuctionBid_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReverseAuctionBid_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "ReverseAuction"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ReverseAuctionBid_auctionId_totalPrice_idx" ON "ReverseAuctionBid"("auctionId", "totalPrice");
CREATE INDEX IF NOT EXISTS "ReverseAuctionBid_sellerId_idx" ON "ReverseAuctionBid"("sellerId");

-- CreateTable: BomImportSession
CREATE TABLE IF NOT EXISTS "BomImportSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sourceFormat" TEXT NOT NULL DEFAULT 'CSV',
    "rawLineCount" INTEGER NOT NULL DEFAULT 0,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "unmatchedCount" INTEGER NOT NULL DEFAULT 0,
    "estimatedTotalInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "estimatedItcInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PARSED',
    "generatedRfqIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BomImportSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "BomImportSession_userId_createdAt_idx" ON "BomImportSession"("userId", "createdAt");

-- CreateTable: BomImportLine
CREATE TABLE IF NOT EXISTS "BomImportLine" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "itemName" TEXT NOT NULL,
    "specText" TEXT,
    "hsnCode" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit" TEXT NOT NULL DEFAULT 'Units',
    "matchedProductId" TEXT,
    "matchedProductName" TEXT,
    "matchedSellerName" TEXT,
    "matchedOfferPrice" DOUBLE PRECISION,
    "gstRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "stockAvailable" INTEGER,
    "moq" INTEGER,
    "matchConfidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "matchStatus" TEXT NOT NULL DEFAULT 'UNMATCHED',
    "generatedRfqId" TEXT,
    CONSTRAINT "BomImportLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BomImportLine_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "BomImportSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BomImportLine_sessionId_lineNumber_idx" ON "BomImportLine"("sessionId", "lineNumber");

-- CreateTable: B2bCreditLine
CREATE TABLE IF NOT EXISTS "B2bCreditLine" (
    "id" TEXT NOT NULL,
    "buyerUserId" TEXT NOT NULL,
    "buyerCompany" TEXT NOT NULL,
    "sellerId" TEXT,
    "approvedLimitInr" DOUBLE PRECISION NOT NULL DEFAULT 250000,
    "utilizedInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "overdueInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "netDays" INTEGER NOT NULL DEFAULT 30,
    "riskTier" TEXT NOT NULL DEFAULT 'B',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "approvedById" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "B2bCreditLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "B2bCreditLine_buyerUserId_status_idx" ON "B2bCreditLine"("buyerUserId", "status");
CREATE INDEX IF NOT EXISTS "B2bCreditLine_sellerId_idx" ON "B2bCreditLine"("sellerId");

-- CreateTable: B2bCreditTransaction
CREATE TABLE IF NOT EXISTS "B2bCreditTransaction" (
    "id" TEXT NOT NULL,
    "creditLineId" TEXT NOT NULL,
    "txType" TEXT NOT NULL,
    "amountInr" DOUBLE PRECISION NOT NULL,
    "orderId" TEXT,
    "dueDate" TIMESTAMP(3),
    "referenceNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "B2bCreditTransaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "B2bCreditTransaction_creditLineId_fkey" FOREIGN KEY ("creditLineId") REFERENCES "B2bCreditLine"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "B2bCreditTransaction_creditLineId_createdAt_idx" ON "B2bCreditTransaction"("creditLineId", "createdAt");

-- CreateTable: InspectionEscrowLink
CREATE TABLE IF NOT EXISTS "InspectionEscrowLink" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "escrowId" TEXT,
    "fatSessionId" TEXT,
    "workOrderId" TEXT,
    "sellerId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "videoWalkthroughUrl" TEXT,
    "calibrationCertUrl" TEXT,
    "testParameters" JSONB,
    "buyerSignedOff" BOOLEAN NOT NULL DEFAULT false,
    "buyerSignedAt" TIMESTAMP(3),
    "escrowReleasedAt" TIMESTAMP(3),
    "commissioningAutoDispatched" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PROOF',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InspectionEscrowLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "InspectionEscrowLink_orderId_idx" ON "InspectionEscrowLink"("orderId");
CREATE INDEX IF NOT EXISTS "InspectionEscrowLink_buyerId_status_idx" ON "InspectionEscrowLink"("buyerId", "status");
CREATE INDEX IF NOT EXISTS "InspectionEscrowLink_sellerId_status_idx" ON "InspectionEscrowLink"("sellerId", "status");

-- CreateTable: WhatsappSession
CREATE TABLE IF NOT EXISTS "WhatsappSession" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "userId" TEXT,
    "roleContext" TEXT NOT NULL DEFAULT 'BUYER',
    "lastIntent" TEXT,
    "activeQuotationId" TEXT,
    "activeOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsappSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WhatsappSession_phone_key" ON "WhatsappSession"("phone");

-- CreateTable: WhatsappMessageLog
CREATE TABLE IF NOT EXISTS "WhatsappMessageLog" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "intent" TEXT,
    "providerMessageId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WhatsappMessageLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WhatsappMessageLog_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "WhatsappSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "WhatsappMessageLog_sessionId_createdAt_idx" ON "WhatsappMessageLog"("sessionId", "createdAt");

-- CreateTable: DispatchLiveLocation
CREATE TABLE IF NOT EXISTS "DispatchLiveLocation" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "trackingToken" TEXT NOT NULL,
    "courierOrTechName" TEXT NOT NULL,
    "courierPhone" TEXT,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "etaMinutes" INTEGER NOT NULL DEFAULT 30,
    "statusNote" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DispatchLiveLocation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DispatchLiveLocation_trackingToken_key" ON "DispatchLiveLocation"("trackingToken");
CREATE UNIQUE INDEX IF NOT EXISTS "DispatchLiveLocation_entityType_entityId_key" ON "DispatchLiveLocation"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "DispatchLiveLocation_trackingToken_idx" ON "DispatchLiveLocation"("trackingToken");
