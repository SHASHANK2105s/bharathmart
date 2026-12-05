-- BharathMart V5 Commercial Marketplace Expansion Migration

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MARKETING_MANAGER';

ALTER TABLE "Coupon" ADD COLUMN     "campaignId" TEXT,
ADD COLUMN     "categorySlug" TEXT,
ADD COLUMN     "maxDiscountAmount" DOUBLE PRECISION,
ADD COLUMN     "productIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sellerId" TEXT,
ADD COLUMN     "stackable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "startsAt" TIMESTAMP(3),
ADD COLUMN     "targetUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "RefreshToken" ADD COLUMN     "deviceLabel" TEXT,
ADD COLUMN     "ipAddress" TEXT,
ADD COLUMN     "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "userAgent" TEXT;

ALTER TABLE "Review" ADD COLUMN     "abuseScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "abuseSignals" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "moderatedAt" TIMESTAMP(3),
ADD COLUMN     "moderatedById" TEXT,
ADD COLUMN     "moderationNote" TEXT,
ADD COLUMN     "moderationStatus" TEXT NOT NULL DEFAULT 'PUBLISHED';

ALTER TABLE "SellerProfile" ADD COLUMN     "serviceRegions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "storefrontModeratedAt" TIMESTAMP(3),
ADD COLUMN     "storefrontModeratedById" TEXT,
ADD COLUMN     "storefrontModerationNote" TEXT,
ADD COLUMN     "storefrontStatus" TEXT NOT NULL DEFAULT 'ACTIVE';

CREATE TABLE "CompanyDepartment" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "perOrderLimitInr" DOUBLE PRECISION NOT NULL DEFAULT 250000,
    "monthlyBudgetInr" DOUBLE PRECISION NOT NULL DEFAULT 1000000,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyDepartment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CompanyMember" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "departmentId" TEXT,
    "procurementRole" TEXT NOT NULL DEFAULT 'REQUESTER',
    "approvalLimitInr" DOUBLE PRECISION,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "invitedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementList" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "listType" TEXT NOT NULL DEFAULT 'BOM',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcurementList_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementListItem" (
    "id" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "defaultQty" INTEGER NOT NULL DEFAULT 1,
    "targetPrice" DOUBLE PRECISION,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementListItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseRequisition" (
    "id" TEXT NOT NULL,
    "requisitionNumber" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "departmentId" TEXT,
    "requesterUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "shippingAddressId" TEXT,
    "deliveryAddressSnapshot" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "estimatedTotalInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "approvalStage" INTEGER NOT NULL DEFAULT 0,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseRequisition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseRequisitionItem" (
    "id" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "estimatedUnitPrice" DOUBLE PRECISION NOT NULL,
    "lineTotal" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,

    CONSTRAINT "PurchaseRequisitionItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BuyerPurchaseOrder" (
    "id" TEXT NOT NULL,
    "poNumber" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "departmentId" TEXT,
    "requisitionId" TEXT,
    "quotationId" TEXT,
    "sellerId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "shippingAddress" TEXT NOT NULL,
    "paymentTerms" TEXT NOT NULL DEFAULT '30 DAYS NET / ESCROW MILESTONES',
    "notes" TEXT,
    "subtotalInr" DOUBLE PRECISION NOT NULL,
    "gstAmountInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmountInr" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "orderId" TEXT,
    "issuedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "rejectedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuyerPurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BuyerPurchaseOrderItem" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "hsnCode" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPriceInr" DOUBLE PRECISION NOT NULL,
    "gstRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "lineTotalInr" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "BuyerPurchaseOrderItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementApprovalStep" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "requisitionId" TEXT,
    "purchaseOrderId" TEXT,
    "level" INTEGER NOT NULL DEFAULT 1,
    "requiredRole" TEXT NOT NULL DEFAULT 'APPROVER',
    "approverUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementApprovalStep_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecurringProcurementSchedule" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "departmentId" TEXT,
    "title" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "itemsJson" JSONB NOT NULL,
    "shippingAddress" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringProcurementSchedule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NegotiatedContractPrice" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "unitPriceInr" DOUBLE PRECISION NOT NULL,
    "minQty" INTEGER NOT NULL DEFAULT 1,
    "validUntil" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NegotiatedContractPrice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MarketingCampaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "campaignType" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "sellerId" TEXT,
    "budgetLimitInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "actualSpendInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "attributedOrders" INTEGER NOT NULL DEFAULT 0,
    "attributedGmvInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AbandonedCartReminderLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cartId" TEXT NOT NULL,
    "itemCount" INTEGER NOT NULL,
    "cartValueInr" DOUBLE PRECISION NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP_EMAIL',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recoveredOrderId" TEXT,
    "recoveredAt" TIMESTAMP(3),

    CONSTRAINT "AbandonedCartReminderLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WarehouseTransfer" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "fromWarehouseId" TEXT NOT NULL,
    "toWarehouseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "quantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "referenceCode" TEXT NOT NULL,
    "note" TEXT,
    "requestedById" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarehouseTransfer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StockAdjustmentRequest" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "deltaQty" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockAdjustmentRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InventoryBatch" (
    "id" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "batchNumber" TEXT NOT NULL,
    "lotNumber" TEXT,
    "serialNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "unitCostInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "qtyReceived" INTEGER NOT NULL,
    "qtyRemaining" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WarehouseSupplierPO" (
    "id" TEXT NOT NULL,
    "poNumber" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "supplierContact" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "totalCostInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "itemsJson" JSONB NOT NULL,
    "expectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WarehouseSupplierPO_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GoodsReceiptNote" (
    "id" TEXT NOT NULL,
    "grnNumber" TEXT NOT NULL,
    "supplierPoId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "receivedById" TEXT NOT NULL,
    "receivedItemsJson" JSONB NOT NULL,
    "totalReceivedQty" INTEGER NOT NULL,
    "notes" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoodsReceiptNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderShipment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "shipmentNumber" TEXT NOT NULL,
    "courierName" TEXT,
    "trackingNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PACKED',
    "itemsJson" JSONB NOT NULL,
    "dispatchedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderShipment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserMfaConfig" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "totpSecretEnc" TEXT NOT NULL,
    "recoveryCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verifiedAt" TIMESTAMP(3),
    "enforcedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserMfaConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoginHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deviceLabel" TEXT,
    "authMethod" TEXT NOT NULL DEFAULT 'PASSWORD',
    "success" BOOLEAN NOT NULL,
    "isSuspicious" BOOLEAN NOT NULL DEFAULT false,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DataRetentionRule" (
    "id" TEXT NOT NULL,
    "entityKey" TEXT NOT NULL,
    "retentionDays" INTEGER NOT NULL,
    "action" TEXT NOT NULL DEFAULT 'PURGE',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastRunAt" TIMESTAMP(3),
    "lastAffectedCount" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataRetentionRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReviewReport" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "details" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductAuthenticityDeclaration" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "declarationType" TEXT NOT NULL,
    "certificateNumber" TEXT,
    "issuingAuthority" TEXT,
    "documentUrl" TEXT NOT NULL,
    "validUntil" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductAuthenticityDeclaration_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SearchSynonym" (
    "id" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "synonyms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "categorySlug" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchSynonym_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CategoryCommissionRule" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "commissionPercent" DOUBLE PRECISION NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryCommissionRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CommercialPlanConfig" (
    "id" TEXT NOT NULL,
    "planCode" TEXT NOT NULL,
    "targetRole" TEXT NOT NULL DEFAULT 'SELLER',
    "displayName" TEXT NOT NULL,
    "priceInr" DOUBLE PRECISION NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "leadCreditsPerMonth" INTEGER NOT NULL DEFAULT 0,
    "featuresJson" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommercialPlanConfig_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CurrencyDisplayRate" (
    "id" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "rateFromInr" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL_DORMANT',
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CurrencyDisplayRate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CompanyDepartment_buyerProfileId_idx" ON "CompanyDepartment"("buyerProfileId");

CREATE UNIQUE INDEX "CompanyDepartment_buyerProfileId_code_key" ON "CompanyDepartment"("buyerProfileId", "code");

CREATE UNIQUE INDEX "CompanyMember_userId_key" ON "CompanyMember"("userId");

CREATE INDEX "CompanyMember_buyerProfileId_idx" ON "CompanyMember"("buyerProfileId");

CREATE INDEX "CompanyMember_departmentId_idx" ON "CompanyMember"("departmentId");

CREATE INDEX "ProcurementList_buyerProfileId_idx" ON "ProcurementList"("buyerProfileId");

CREATE UNIQUE INDEX "ProcurementListItem_listId_productId_key" ON "ProcurementListItem"("listId", "productId");

CREATE UNIQUE INDEX "PurchaseRequisition_requisitionNumber_key" ON "PurchaseRequisition"("requisitionNumber");

CREATE INDEX "PurchaseRequisition_buyerProfileId_status_idx" ON "PurchaseRequisition"("buyerProfileId", "status");

CREATE INDEX "PurchaseRequisition_requesterUserId_idx" ON "PurchaseRequisition"("requesterUserId");

CREATE INDEX "PurchaseRequisitionItem_requisitionId_idx" ON "PurchaseRequisitionItem"("requisitionId");

CREATE UNIQUE INDEX "BuyerPurchaseOrder_poNumber_key" ON "BuyerPurchaseOrder"("poNumber");

CREATE UNIQUE INDEX "BuyerPurchaseOrder_orderId_key" ON "BuyerPurchaseOrder"("orderId");

CREATE INDEX "BuyerPurchaseOrder_buyerProfileId_status_idx" ON "BuyerPurchaseOrder"("buyerProfileId", "status");

CREATE INDEX "BuyerPurchaseOrder_sellerId_status_idx" ON "BuyerPurchaseOrder"("sellerId", "status");

CREATE INDEX "BuyerPurchaseOrderItem_purchaseOrderId_idx" ON "BuyerPurchaseOrderItem"("purchaseOrderId");

CREATE INDEX "ProcurementApprovalStep_requisitionId_level_idx" ON "ProcurementApprovalStep"("requisitionId", "level");

CREATE INDEX "ProcurementApprovalStep_purchaseOrderId_level_idx" ON "ProcurementApprovalStep"("purchaseOrderId", "level");

CREATE INDEX "RecurringProcurementSchedule_buyerProfileId_status_idx" ON "RecurringProcurementSchedule"("buyerProfileId", "status");

CREATE INDEX "RecurringProcurementSchedule_status_nextRunAt_idx" ON "RecurringProcurementSchedule"("status", "nextRunAt");

CREATE INDEX "NegotiatedContractPrice_buyerProfileId_productId_idx" ON "NegotiatedContractPrice"("buyerProfileId", "productId");

CREATE UNIQUE INDEX "NegotiatedContractPrice_sellerId_buyerProfileId_productId_m_key" ON "NegotiatedContractPrice"("sellerId", "buyerProfileId", "productId", "minQty");

CREATE INDEX "MarketingCampaign_status_campaignType_idx" ON "MarketingCampaign"("status", "campaignType");

CREATE INDEX "MarketingCampaign_sellerId_idx" ON "MarketingCampaign"("sellerId");

CREATE INDEX "AbandonedCartReminderLog_userId_sentAt_idx" ON "AbandonedCartReminderLog"("userId", "sentAt");

CREATE INDEX "AbandonedCartReminderLog_cartId_idx" ON "AbandonedCartReminderLog"("cartId");

CREATE UNIQUE INDEX "WarehouseTransfer_referenceCode_key" ON "WarehouseTransfer"("referenceCode");

CREATE INDEX "WarehouseTransfer_sellerId_createdAt_idx" ON "WarehouseTransfer"("sellerId", "createdAt");

CREATE INDEX "StockAdjustmentRequest_sellerId_status_idx" ON "StockAdjustmentRequest"("sellerId", "status");

CREATE INDEX "StockAdjustmentRequest_status_createdAt_idx" ON "StockAdjustmentRequest"("status", "createdAt");

CREATE INDEX "InventoryBatch_sellerId_warehouseId_idx" ON "InventoryBatch"("sellerId", "warehouseId");

CREATE INDEX "InventoryBatch_productId_idx" ON "InventoryBatch"("productId");

CREATE INDEX "InventoryBatch_expiryDate_idx" ON "InventoryBatch"("expiryDate");

CREATE UNIQUE INDEX "WarehouseSupplierPO_poNumber_key" ON "WarehouseSupplierPO"("poNumber");

CREATE INDEX "WarehouseSupplierPO_sellerId_status_idx" ON "WarehouseSupplierPO"("sellerId", "status");

CREATE UNIQUE INDEX "GoodsReceiptNote_grnNumber_key" ON "GoodsReceiptNote"("grnNumber");

CREATE INDEX "GoodsReceiptNote_sellerId_receivedAt_idx" ON "GoodsReceiptNote"("sellerId", "receivedAt");

CREATE INDEX "GoodsReceiptNote_supplierPoId_idx" ON "GoodsReceiptNote"("supplierPoId");

CREATE INDEX "OrderShipment_orderId_idx" ON "OrderShipment"("orderId");

CREATE INDEX "OrderShipment_sellerId_idx" ON "OrderShipment"("sellerId");

CREATE UNIQUE INDEX "UserMfaConfig_userId_key" ON "UserMfaConfig"("userId");

CREATE INDEX "LoginHistory_userId_createdAt_idx" ON "LoginHistory"("userId", "createdAt");

CREATE INDEX "LoginHistory_email_createdAt_idx" ON "LoginHistory"("email", "createdAt");

CREATE UNIQUE INDEX "DataRetentionRule_entityKey_key" ON "DataRetentionRule"("entityKey");

CREATE INDEX "ReviewReport_status_createdAt_idx" ON "ReviewReport"("status", "createdAt");

CREATE UNIQUE INDEX "ReviewReport_reviewId_reporterUserId_key" ON "ReviewReport"("reviewId", "reporterUserId");

CREATE INDEX "ProductAuthenticityDeclaration_productId_status_idx" ON "ProductAuthenticityDeclaration"("productId", "status");

CREATE INDEX "ProductAuthenticityDeclaration_sellerId_status_idx" ON "ProductAuthenticityDeclaration"("sellerId", "status");

CREATE UNIQUE INDEX "SearchSynonym_term_key" ON "SearchSynonym"("term");

CREATE UNIQUE INDEX "CategoryCommissionRule_categoryId_key" ON "CategoryCommissionRule"("categoryId");

CREATE UNIQUE INDEX "CommercialPlanConfig_planCode_key" ON "CommercialPlanConfig"("planCode");

CREATE UNIQUE INDEX "CurrencyDisplayRate_currencyCode_key" ON "CurrencyDisplayRate"("currencyCode");

CREATE INDEX "Coupon_sellerId_idx" ON "Coupon"("sellerId");

CREATE INDEX "Coupon_campaignId_idx" ON "Coupon"("campaignId");

CREATE INDEX "Review_moderationStatus_idx" ON "Review"("moderationStatus");

ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MarketingCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CompanyDepartment" ADD CONSTRAINT "CompanyDepartment_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompanyMember" ADD CONSTRAINT "CompanyMember_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompanyMember" ADD CONSTRAINT "CompanyMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CompanyMember" ADD CONSTRAINT "CompanyMember_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "CompanyDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ProcurementList" ADD CONSTRAINT "ProcurementList_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProcurementListItem" ADD CONSTRAINT "ProcurementListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ProcurementList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProcurementListItem" ADD CONSTRAINT "ProcurementListItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PurchaseRequisition" ADD CONSTRAINT "PurchaseRequisition_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PurchaseRequisition" ADD CONSTRAINT "PurchaseRequisition_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "CompanyDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PurchaseRequisitionItem" ADD CONSTRAINT "PurchaseRequisitionItem_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "PurchaseRequisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PurchaseRequisitionItem" ADD CONSTRAINT "PurchaseRequisitionItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrder" ADD CONSTRAINT "BuyerPurchaseOrder_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrder" ADD CONSTRAINT "BuyerPurchaseOrder_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "CompanyDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrder" ADD CONSTRAINT "BuyerPurchaseOrder_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "PurchaseRequisition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrder" ADD CONSTRAINT "BuyerPurchaseOrder_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrder" ADD CONSTRAINT "BuyerPurchaseOrder_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrderItem" ADD CONSTRAINT "BuyerPurchaseOrderItem_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "BuyerPurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BuyerPurchaseOrderItem" ADD CONSTRAINT "BuyerPurchaseOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcurementApprovalStep" ADD CONSTRAINT "ProcurementApprovalStep_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "PurchaseRequisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProcurementApprovalStep" ADD CONSTRAINT "ProcurementApprovalStep_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "BuyerPurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RecurringProcurementSchedule" ADD CONSTRAINT "RecurringProcurementSchedule_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RecurringProcurementSchedule" ADD CONSTRAINT "RecurringProcurementSchedule_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "CompanyDepartment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "NegotiatedContractPrice" ADD CONSTRAINT "NegotiatedContractPrice_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NegotiatedContractPrice" ADD CONSTRAINT "NegotiatedContractPrice_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "NegotiatedContractPrice" ADD CONSTRAINT "NegotiatedContractPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WarehouseTransfer" ADD CONSTRAINT "WarehouseTransfer_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WarehouseTransfer" ADD CONSTRAINT "WarehouseTransfer_fromWarehouseId_fkey" FOREIGN KEY ("fromWarehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WarehouseTransfer" ADD CONSTRAINT "WarehouseTransfer_toWarehouseId_fkey" FOREIGN KEY ("toWarehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WarehouseTransfer" ADD CONSTRAINT "WarehouseTransfer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockAdjustmentRequest" ADD CONSTRAINT "StockAdjustmentRequest_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockAdjustmentRequest" ADD CONSTRAINT "StockAdjustmentRequest_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockAdjustmentRequest" ADD CONSTRAINT "StockAdjustmentRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InventoryBatch" ADD CONSTRAINT "InventoryBatch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WarehouseSupplierPO" ADD CONSTRAINT "WarehouseSupplierPO_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WarehouseSupplierPO" ADD CONSTRAINT "WarehouseSupplierPO_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GoodsReceiptNote" ADD CONSTRAINT "GoodsReceiptNote_supplierPoId_fkey" FOREIGN KEY ("supplierPoId") REFERENCES "WarehouseSupplierPO"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GoodsReceiptNote" ADD CONSTRAINT "GoodsReceiptNote_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "WarehouseLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GoodsReceiptNote" ADD CONSTRAINT "GoodsReceiptNote_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderShipment" ADD CONSTRAINT "OrderShipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderShipment" ADD CONSTRAINT "OrderShipment_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserMfaConfig" ADD CONSTRAINT "UserMfaConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LoginHistory" ADD CONSTRAINT "LoginHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReviewReport" ADD CONSTRAINT "ReviewReport_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReviewReport" ADD CONSTRAINT "ReviewReport_reporterUserId_fkey" FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProductAuthenticityDeclaration" ADD CONSTRAINT "ProductAuthenticityDeclaration_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProductAuthenticityDeclaration" ADD CONSTRAINT "ProductAuthenticityDeclaration_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CategoryCommissionRule" ADD CONSTRAINT "CategoryCommissionRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
