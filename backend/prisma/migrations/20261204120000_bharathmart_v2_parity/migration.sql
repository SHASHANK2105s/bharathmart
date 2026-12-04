-- BharathMart V2 Forward-Only Additive Migration (Strictly Non-Destructive)

-- 1. Role Enum extension
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';

-- 2. SellerProfile Brand Store & Trust Provenance
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "storeSlug" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "storeCollections" JSONB;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "featuredProductIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "returnPolicy" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "shippingPolicy" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "warrantyPolicy" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "seoTitle" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "seoDescription" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "gstVerificationSource" TEXT NOT NULL DEFAULT 'SELF_DECLARED';
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "addressVerifiedAt" TIMESTAMP(3);
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "bankVerifiedSource" TEXT;
ALTER TABLE "SellerProfile" ADD COLUMN IF NOT EXISTS "identityCheckStatus" TEXT NOT NULL DEFAULT 'PENDING';
CREATE UNIQUE INDEX IF NOT EXISTS "SellerProfile_storeSlug_key" ON "SellerProfile"("storeSlug");

-- 3. Product & ProductOffer Cost / Pricing Intelligence
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "purchaseCost" DOUBLE PRECISION;
ALTER TABLE "ProductOffer" ADD COLUMN IF NOT EXISTS "purchaseCost" DOUBLE PRECISION;

-- 4. CartItem Reservation
ALTER TABLE "CartItem" ADD COLUMN IF NOT EXISTS "reservedUntil" TIMESTAMP(3);

-- 5. Order & OrderItem Idempotency, Partial Fulfillment & RTO
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "rtoStatus" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "rtoReason" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "rtoCharges" DOUBLE PRECISION;
CREATE UNIQUE INDEX IF NOT EXISTS "Order_idempotencyKey_key" ON "Order"("idempotencyKey");

ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "fulfillmentStatus" TEXT NOT NULL DEFAULT 'PLACED';
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "trackingNumber" TEXT;

-- 6. Address Validation
ALTER TABLE "Address" ADD COLUMN IF NOT EXISTS "isValidated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Address" ADD COLUMN IF NOT EXISTS "validationSource" TEXT;

-- 7. BuyRequirement Structured B2B Fields
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "unitOfMeasurement" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "technicalSpecs" JSONB;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "qualityRequirements" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "targetPrice" DOUBLE PRECISION;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "deliveryCity" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "deliveryState" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "deliveryTimeline" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "isRecurring" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "endUseApplication" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "attachments" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "preferredSupplierLocation" TEXT;
ALTER TABLE "BuyRequirement" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

-- 8. Quotation Structured Terms, Revision & Sharing
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "taxRatePercent" DOUBLE PRECISION;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "shippingCost" DOUBLE PRECISION;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "discountAmount" DOUBLE PRECISION;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "warrantyMonths" INTEGER;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "paymentTerms" TEXT;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "deliveryTerms" TEXT;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "technicalSpecs" JSONB;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "revisionNumber" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Quotation" ADD COLUMN IF NOT EXISTS "shareToken" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Quotation_shareToken_key" ON "Quotation"("shareToken");

-- 9. SellerLeadStatus CRM Fields
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "stage" TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "priority" TEXT NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "nextActionDate" TIMESTAMP(3);
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "reminderAt" TIMESTAMP(3);
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "leadSource" TEXT;
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "assignedToName" TEXT;
ALTER TABLE "SellerLeadStatus" ADD COLUMN IF NOT EXISTS "assignedToEmail" TEXT;

-- 10. ChatMessage Receipts & Cards
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "deliveredAt" TIMESTAMP(3);
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "readAt" TIMESTAMP(3);
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "cardType" TEXT;
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "cardPayload" JSONB;

-- 11. New Tables
CREATE TABLE IF NOT EXISTS "SearchHistory" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "query" TEXT NOT NULL,
  "mode" TEXT,
  "resultsCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SearchHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SearchHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SearchHistory_userId_createdAt_idx" ON "SearchHistory"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "SearchHistory_query_idx" ON "SearchHistory"("query");
CREATE INDEX IF NOT EXISTS "SearchHistory_createdAt_idx" ON "SearchHistory"("createdAt");

CREATE TABLE IF NOT EXISTS "ProductPriceHistory" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "price" DOUBLE PRECISION NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'LISTING_UPDATE',
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductPriceHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductPriceHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ProductPriceHistory_productId_recordedAt_idx" ON "ProductPriceHistory"("productId", "recordedAt");

CREATE TABLE IF NOT EXISTS "BuyerProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "businessName" TEXT NOT NULL,
  "businessType" TEXT NOT NULL DEFAULT 'PROPRIETORSHIP',
  "gstNo" TEXT,
  "gstVerificationStatus" "GstinVerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
  "gstVerificationSource" TEXT NOT NULL DEFAULT 'SELF_DECLARED',
  "gstLegalName" TEXT,
  "registeredAddress" TEXT,
  "city" TEXT,
  "state" TEXT,
  "pincode" TEXT,
  "procurementPreferences" JSONB,
  "deliveryLocations" JSONB,
  "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
  "verificationNote" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BuyerProfile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BuyerProfile_userId_key" UNIQUE ("userId"),
  CONSTRAINT "BuyerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BuyerProfile_verificationStatus_idx" ON "BuyerProfile"("verificationStatus");
CREATE INDEX IF NOT EXISTS "BuyerProfile_gstNo_idx" ON "BuyerProfile"("gstNo");

CREATE TABLE IF NOT EXISTS "QuotationItem" (
  "id" TEXT NOT NULL,
  "quotationId" TEXT NOT NULL,
  "productId" TEXT,
  "itemName" TEXT NOT NULL,
  "sku" TEXT,
  "quantity" INTEGER NOT NULL,
  "unitPrice" DOUBLE PRECISION NOT NULL,
  "taxRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 18,
  "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "lineTotal" DOUBLE PRECISION NOT NULL,
  CONSTRAINT "QuotationItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "QuotationItem_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "QuotationItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "QuotationItem_quotationId_idx" ON "QuotationItem"("quotationId");

CREATE TABLE IF NOT EXISTS "CallCallbackRequest" (
  "id" TEXT NOT NULL,
  "buyerId" TEXT,
  "sellerId" TEXT NOT NULL,
  "productId" TEXT,
  "buyerName" TEXT,
  "buyerPhone" TEXT NOT NULL,
  "preferredSlot" TEXT,
  "consentGiven" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallCallbackRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CallCallbackRequest_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CallCallbackRequest_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CallCallbackRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CallCallbackRequest_sellerId_status_idx" ON "CallCallbackRequest"("sellerId", "status");
CREATE INDEX IF NOT EXISTS "CallCallbackRequest_buyerId_idx" ON "CallCallbackRequest"("buyerId");

CREATE TABLE IF NOT EXISTS "SellerLeadActivity" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "leadType" "LeadCreditType" NOT NULL,
  "leadId" TEXT NOT NULL,
  "activityType" TEXT NOT NULL,
  "note" TEXT NOT NULL,
  "actorName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellerLeadActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SellerLeadActivity_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SellerLeadActivity_sellerId_leadType_leadId_idx" ON "SellerLeadActivity"("sellerId", "leadType", "leadId");
CREATE INDEX IF NOT EXISTS "SellerLeadActivity_createdAt_idx" ON "SellerLeadActivity"("createdAt");

CREATE TABLE IF NOT EXISTS "SellerQuickReplyTemplate" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "category" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SellerQuickReplyTemplate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SellerQuickReplyTemplate_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "SellerQuickReplyTemplate_sellerId_idx" ON "SellerQuickReplyTemplate"("sellerId");

CREATE TABLE IF NOT EXISTS "WarehouseLocation" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "pincode" TEXT NOT NULL,
  "address" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WarehouseLocation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WarehouseLocation_sellerId_code_key" UNIQUE ("sellerId", "code"),
  CONSTRAINT "WarehouseLocation_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "WarehouseLocation_sellerId_idx" ON "WarehouseLocation"("sellerId");

CREATE TABLE IF NOT EXISTS "InventoryBalance" (
  "id" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "availableQty" INTEGER NOT NULL DEFAULT 0,
  "reservedQty" INTEGER NOT NULL DEFAULT 0,
  "damagedQty" INTEGER NOT NULL DEFAULT 0,
  "reorderThreshold" INTEGER NOT NULL DEFAULT 5,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryBalance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InventoryBalance_warehouseId_productId_variantId_key" UNIQUE ("warehouseId", "productId", "variantId"),
  CONSTRAINT "InventoryBalance_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "InventoryBalance_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "InventoryBalance_productId_idx" ON "InventoryBalance"("productId");

CREATE TABLE IF NOT EXISTS "StockMovement" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "warehouseId" TEXT,
  "productId" TEXT NOT NULL,
  "variantId" TEXT,
  "changeQty" INTEGER NOT NULL,
  "movementType" TEXT NOT NULL,
  "referenceId" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockMovement_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "StockMovement_sellerId_createdAt_idx" ON "StockMovement"("sellerId", "createdAt");
CREATE INDEX IF NOT EXISTS "StockMovement_productId_createdAt_idx" ON "StockMovement"("productId", "createdAt");

CREATE TABLE IF NOT EXISTS "AdCampaign" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "placement" TEXT NOT NULL DEFAULT 'SPONSORED_PRODUCT',
  "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  "dailyBudget" DOUBLE PRECISION NOT NULL,
  "totalBudget" DOUBLE PRECISION NOT NULL,
  "spentToday" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "totalSpent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "cpcBid" DOUBLE PRECISION NOT NULL DEFAULT 5,
  "targetKeywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "targetCategoryId" TEXT,
  "productIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "startAt" TIMESTAMP(3) NOT NULL,
  "endAt" TIMESTAMP(3) NOT NULL,
  "rejectionReason" TEXT,
  "approvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdCampaign_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdCampaign_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AdCampaign_sellerId_status_idx" ON "AdCampaign"("sellerId", "status");
CREATE INDEX IF NOT EXISTS "AdCampaign_status_startAt_endAt_idx" ON "AdCampaign"("status", "startAt", "endAt");

CREATE TABLE IF NOT EXISTS "AdEvent" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "productId" TEXT,
  "eventType" TEXT NOT NULL,
  "viewerUserId" TEXT,
  "ipHash" TEXT,
  "revenueAmount" DOUBLE PRECISION,
  "isFraudBlocked" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdEvent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "AdCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AdEvent_viewerUserId_fkey" FOREIGN KEY ("viewerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AdEvent_campaignId_eventType_createdAt_idx" ON "AdEvent"("campaignId", "eventType", "createdAt");
CREATE INDEX IF NOT EXISTS "AdEvent_campaignId_ipHash_createdAt_idx" ON "AdEvent"("campaignId", "ipHash", "createdAt");

CREATE TABLE IF NOT EXISTS "PlatformConfig" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "defaultCommissionPercent" DOUBLE PRECISION NOT NULL DEFAULT 5,
  "adClickMinCooldownSec" INTEGER NOT NULL DEFAULT 30,
  "featureFlags" JSONB,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
  "id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'INFO',
  "actorId" TEXT,
  "actorEmail" TEXT,
  "actorRole" TEXT,
  "resource" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SUCCESS',
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AdminAuditLog_action_createdAt_idx" ON "AdminAuditLog"("action", "createdAt");
CREATE INDEX IF NOT EXISTS "AdminAuditLog_actorId_createdAt_idx" ON "AdminAuditLog"("actorId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

CREATE TABLE IF NOT EXISTS "FreightQuote" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "productId" TEXT,
  "originCity" TEXT NOT NULL,
  "originPincode" TEXT NOT NULL,
  "destinationCity" TEXT NOT NULL,
  "destinationPincode" TEXT NOT NULL,
  "weightKg" DOUBLE PRECISION NOT NULL,
  "lengthCm" DOUBLE PRECISION,
  "widthCm" DOUBLE PRECISION,
  "heightCm" DOUBLE PRECISION,
  "freightMode" TEXT NOT NULL DEFAULT 'LTL',
  "craneRequired" BOOLEAN NOT NULL DEFAULT false,
  "estimatedCost" DOUBLE PRECISION NOT NULL,
  "estimatedDays" INTEGER NOT NULL,
  "carrierName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUOTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FreightQuote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FreightQuote_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FreightQuote_userId_createdAt_idx" ON "FreightQuote"("userId", "createdAt");
