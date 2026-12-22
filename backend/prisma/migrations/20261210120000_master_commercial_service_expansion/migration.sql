-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('STANDARD', 'INDUSTRIAL', 'MACHINERY', 'SPARE_PART', 'ACCESSORY', 'CONFIGURABLE', 'BUNDLE', 'KIT', 'MADE_TO_ORDER', 'RENTAL_LEASE');

-- CreateEnum
CREATE TYPE "ProductRelationType" AS ENUM ('COMPATIBLE_SPARE', 'ACCESSORY', 'BUNDLE_COMPONENT', 'REPLACEMENT', 'PREREQUISITE', 'RECOMMENDED');

-- CreateEnum
CREATE TYPE "ServicePricingModel" AS ENUM ('FIXED', 'HOURLY', 'PER_VISIT', 'INSPECTION_FEE', 'MILESTONE', 'RECURRING', 'CUSTOM_QUOTE');

-- CreateEnum
CREATE TYPE "ServiceWorkOrderStatus" AS ENUM ('REQUESTED', 'QUOTED', 'ACCEPTED', 'SCHEDULED', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CUSTOMER_APPROVED', 'SETTLED', 'CANCELLED', 'DISPUTED');

-- AlterTable
ALTER TABLE "BuyerPurchaseOrder" ADD COLUMN     "invoiceReconciled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reconciledInvoiceNo" TEXT,
ADD COLUMN     "revisionNumber" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "supplierAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "supplierRejectionNote" TEXT,
ADD COLUMN     "supplierStatus" TEXT NOT NULL DEFAULT 'PENDING_SUPPLIER';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "transactionRefId" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "deliveryEstimateDays" INTEGER,
ADD COLUMN     "installationAvailable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isCustomizable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "modelNumber" TEXT,
ADD COLUMN     "productType" "ProductType" NOT NULL DEFAULT 'STANDARD';

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "versionNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "SellerProfile" ADD COLUMN     "isServiceProvider" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ProductRelation" (
    "id" TEXT NOT NULL,
    "sourceProductId" TEXT NOT NULL,
    "relatedProductId" TEXT NOT NULL,
    "relationType" "ProductRelationType" NOT NULL,
    "bundleQuantity" INTEGER NOT NULL DEFAULT 1,
    "bundleDiscountPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "compatibilityNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductRelation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedCart" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "itemsJson" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedCart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuotationRevision" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "moq" INTEGER NOT NULL,
    "deliveryDays" INTEGER NOT NULL,
    "taxRatePercent" DOUBLE PRECISION,
    "shippingCost" DOUBLE PRECISION,
    "warrantyMonths" INTEGER,
    "paymentTerms" TEXT,
    "note" TEXT,
    "lineItemsJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuotationRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderShipment" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "shipmentNumber" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "trackingNumber" TEXT NOT NULL,
    "shippedQty" INTEGER NOT NULL,
    "invoiceNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DISPATCHED',
    "shippedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "PurchaseOrderShipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessPaymentTermApproval" (
    "id" TEXT NOT NULL,
    "buyerProfileId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "approvedTerms" TEXT[] DEFAULT ARRAY['ADVANCE', 'FULL']::TEXT[],
    "creditLimitInr" DOUBLE PRECISION,
    "netDays" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessPaymentTermApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceTransaction" (
    "id" TEXT NOT NULL,
    "referenceCode" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "transactionKind" TEXT NOT NULL DEFAULT 'HYBRID_PRODUCT_SERVICE',
    "productTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "serviceTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grandTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'ONLINE',
    "paymentStatus" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceCategory" (
    "id" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "icon" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "defaultSlaResponseMins" INTEGER NOT NULL DEFAULT 120,
    "defaultSlaResolutionHrs" INTEGER NOT NULL DEFAULT 48,
    "commissionPercent" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceProviderProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sellerProfileId" TEXT,
    "businessName" TEXT NOT NULL,
    "bio" TEXT,
    "qualifications" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "experienceYears" INTEGER NOT NULL DEFAULT 0,
    "certifications" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "serviceAreas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "city" TEXT,
    "state" TEXT,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "verificationNote" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "avgRating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reviewCount" INTEGER NOT NULL DEFAULT 0,
    "slaComplianceRate" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceProviderProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceListing" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "description" TEXT NOT NULL,
    "scopeOfWork" TEXT NOT NULL,
    "inclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "exclusions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "customerRequirements" TEXT,
    "pricingModel" "ServicePricingModel" NOT NULL DEFAULT 'FIXED',
    "basePrice" DOUBLE PRECISION NOT NULL,
    "inspectionFee" DOUBLE PRECISION DEFAULT 0,
    "travelCharge" DOUBLE PRECISION DEFAULT 0,
    "materialChargeNote" TEXT,
    "estimatedDurationMins" INTEGER,
    "serviceAreas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "warrantyDays" INTEGER DEFAULT 30,
    "cancellationPolicy" TEXT,
    "availabilityJson" JSONB,
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "videoUrl" TEXT,
    "documentUrl" TEXT,
    "sacCode" TEXT DEFAULT '9987',
    "gstRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 18,
    "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "isSponsored" BOOLEAN NOT NULL DEFAULT false,
    "sponsoredUntil" TIMESTAMP(3),
    "views" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductServiceAddon" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "serviceListingId" TEXT NOT NULL,
    "addonType" TEXT NOT NULL DEFAULT 'INSTALLATION',
    "bundlePriceInr" DOUBLE PRECISION,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,
    "isDefaultChecked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductServiceAddon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TechnicianProfile" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "qualifications" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "serviceAreas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "availabilityNote" TEXT,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "activeJobsCount" INTEGER NOT NULL DEFAULT 0,
    "completedJobsCount" INTEGER NOT NULL DEFAULT 0,
    "avgRating" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TechnicianProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceBooking" (
    "id" TEXT NOT NULL,
    "bookingNumber" TEXT NOT NULL,
    "transactionRefId" TEXT,
    "linkedOrderId" TEXT,
    "buyerId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "serviceListingId" TEXT NOT NULL,
    "bookingType" TEXT NOT NULL DEFAULT 'DIRECT',
    "preferredDate" TIMESTAMP(3) NOT NULL,
    "timeSlot" TEXT,
    "serviceAddressJson" JSONB NOT NULL,
    "siteDetails" TEXT,
    "requiredEquipment" TEXT,
    "attachments" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pricingModel" "ServicePricingModel" NOT NULL DEFAULT 'FIXED',
    "quotedTotal" DOUBLE PRECISION,
    "bookingFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "advancePaid" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paymentMethod" "PaymentMethod",
    "paymentStatus" TEXT NOT NULL DEFAULT 'unpaid',
    "paymentRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "cancellationReason" TEXT,
    "cancellationFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceBooking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceQuotation" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL DEFAULT 1,
    "labourCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "materialCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "travelCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "inspectionCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "estimatedDurationMins" INTEGER,
    "deliverables" TEXT,
    "exclusions" TEXT,
    "warrantyDays" INTEGER DEFAULT 30,
    "milestonesJson" JSONB,
    "paymentTerms" TEXT NOT NULL DEFAULT 'ON_COMPLETION',
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "buyerNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceQuotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceQuotationRevision" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "labourCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "materialCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "travelCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "inspectionCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceQuotationRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceWorkOrder" (
    "id" TEXT NOT NULL,
    "workOrderNumber" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "technicianId" TEXT,
    "status" "ServiceWorkOrderStatus" NOT NULL DEFAULT 'REQUESTED',
    "scheduledAt" TIMESTAMP(3),
    "checkInAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "customerApprovedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "disputedAt" TIMESTAMP(3),
    "scopeOfWork" TEXT NOT NULL,
    "checklistJson" JSONB,
    "workNotes" TEXT,
    "materialsUsedJson" JSONB,
    "labourHours" DOUBLE PRECISION,
    "beforePhotos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "afterPhotos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "completionReport" TEXT,
    "customerSignoffName" TEXT,
    "customerSignatureNote" TEXT,
    "finalAmount" DOUBLE PRECISION,
    "commissionAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "providerPayoutAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paymentStatus" TEXT NOT NULL DEFAULT 'unpaid',
    "invoiceNumber" TEXT,
    "slaResponseDueAt" TIMESTAMP(3),
    "slaResolutionDueAt" TIMESTAMP(3),
    "slaBreached" BOOLEAN NOT NULL DEFAULT false,
    "disputeReason" TEXT,
    "disputeResolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceWorkOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceAmcContract" (
    "id" TEXT NOT NULL,
    "contractNumber" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "serviceListingId" TEXT,
    "linkedProductId" TEXT,
    "linkedOrderId" TEXT,
    "machineSerial" TEXT,
    "frequency" TEXT NOT NULL DEFAULT 'QUARTERLY',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "nextServiceDate" TIMESTAMP(3) NOT NULL,
    "contractValue" DOUBLE PRECISION NOT NULL,
    "warrantyCoverage" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "historyJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceAmcContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceReview" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "serviceListingId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "workQuality" INTEGER NOT NULL,
    "punctuality" INTEGER NOT NULL,
    "professionalism" INTEGER NOT NULL,
    "communication" INTEGER NOT NULL,
    "valueForMoney" INTEGER NOT NULL,
    "overallRating" DOUBLE PRECISION NOT NULL,
    "comment" TEXT,
    "isVerifiedBooking" BOOLEAN NOT NULL DEFAULT true,
    "isModerated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceSlaPolicy" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "firstResponseMins" INTEGER NOT NULL DEFAULT 120,
    "appointmentConfirmMins" INTEGER NOT NULL DEFAULT 240,
    "resolutionHours" INTEGER NOT NULL DEFAULT 48,
    "escalationEmail" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceSlaPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SponsoredServiceBoost" (
    "id" TEXT NOT NULL,
    "serviceListingId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "planType" TEXT NOT NULL DEFAULT 'SEARCH_TOP',
    "amountPaid" DOUBLE PRECISION NOT NULL,
    "disclosureLabel" TEXT NOT NULL DEFAULT 'Sponsored Service',
    "status" "BoostStatus" NOT NULL DEFAULT 'ACTIVE',
    "startAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endAt" TIMESTAMP(3) NOT NULL,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SponsoredServiceBoost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommercialEntitlementSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetRole" TEXT NOT NULL DEFAULT 'SERVICE_PROVIDER',
    "planCode" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "graceUntil" TIMESTAMP(3),
    "listingsUsed" INTEGER NOT NULL DEFAULT 0,
    "bookingsUsed" INTEGER NOT NULL DEFAULT 0,
    "leadCreditsUsed" INTEGER NOT NULL DEFAULT 0,
    "pricePaidInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "invoiceNumber" TEXT,
    "paymentRef" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommercialEntitlementSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceChecklistItem" (
    "id" TEXT NOT NULL,
    "regulationCode" TEXT NOT NULL DEFAULT 'CP_ECOMMERCE_2027',
    "ruleRef" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "systemControlStatus" TEXT NOT NULL DEFAULT 'IMPLEMENTED',
    "legalCounselStatus" TEXT NOT NULL DEFAULT 'PENDING_LEGAL_REVIEW',
    "reviewerNote" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductRelation_sourceProductId_relationType_idx" ON "ProductRelation"("sourceProductId", "relationType");

-- CreateIndex
CREATE INDEX "ProductRelation_relatedProductId_idx" ON "ProductRelation"("relatedProductId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductRelation_sourceProductId_relatedProductId_relationTy_key" ON "ProductRelation"("sourceProductId", "relatedProductId", "relationType");

-- CreateIndex
CREATE INDEX "SavedCart_userId_updatedAt_idx" ON "SavedCart"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "QuotationRevision_quotationId_versionNumber_idx" ON "QuotationRevision"("quotationId", "versionNumber");

-- CreateIndex
CREATE INDEX "PurchaseOrderShipment_purchaseOrderId_idx" ON "PurchaseOrderShipment"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "BusinessPaymentTermApproval_sellerId_status_idx" ON "BusinessPaymentTermApproval"("sellerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessPaymentTermApproval_buyerProfileId_sellerId_key" ON "BusinessPaymentTermApproval"("buyerProfileId", "sellerId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceTransaction_referenceCode_key" ON "MarketplaceTransaction"("referenceCode");

-- CreateIndex
CREATE INDEX "MarketplaceTransaction_buyerId_createdAt_idx" ON "MarketplaceTransaction"("buyerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCategory_slug_key" ON "ServiceCategory"("slug");

-- CreateIndex
CREATE INDEX "ServiceCategory_isActive_name_idx" ON "ServiceCategory"("isActive", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceProviderProfile_userId_key" ON "ServiceProviderProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceProviderProfile_sellerProfileId_key" ON "ServiceProviderProfile"("sellerProfileId");

-- CreateIndex
CREATE INDEX "ServiceProviderProfile_verificationStatus_isActive_idx" ON "ServiceProviderProfile"("verificationStatus", "isActive");

-- CreateIndex
CREATE INDEX "ServiceProviderProfile_city_state_idx" ON "ServiceProviderProfile"("city", "state");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceListing_slug_key" ON "ServiceListing"("slug");

-- CreateIndex
CREATE INDEX "ServiceListing_categoryId_status_idx" ON "ServiceListing"("categoryId", "status");

-- CreateIndex
CREATE INDEX "ServiceListing_providerId_status_idx" ON "ServiceListing"("providerId", "status");

-- CreateIndex
CREATE INDEX "ServiceListing_pricingModel_basePrice_idx" ON "ServiceListing"("pricingModel", "basePrice");

-- CreateIndex
CREATE UNIQUE INDEX "ProductServiceAddon_productId_serviceListingId_addonType_key" ON "ProductServiceAddon"("productId", "serviceListingId", "addonType");

-- CreateIndex
CREATE UNIQUE INDEX "TechnicianProfile_userId_key" ON "TechnicianProfile"("userId");

-- CreateIndex
CREATE INDEX "TechnicianProfile_providerId_isAvailable_idx" ON "TechnicianProfile"("providerId", "isAvailable");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceBooking_bookingNumber_key" ON "ServiceBooking"("bookingNumber");

-- CreateIndex
CREATE INDEX "ServiceBooking_buyerId_status_idx" ON "ServiceBooking"("buyerId", "status");

-- CreateIndex
CREATE INDEX "ServiceBooking_providerId_status_idx" ON "ServiceBooking"("providerId", "status");

-- CreateIndex
CREATE INDEX "ServiceBooking_linkedOrderId_idx" ON "ServiceBooking"("linkedOrderId");

-- CreateIndex
CREATE INDEX "ServiceBooking_transactionRefId_idx" ON "ServiceBooking"("transactionRefId");

-- CreateIndex
CREATE INDEX "ServiceQuotation_bookingId_versionNumber_idx" ON "ServiceQuotation"("bookingId", "versionNumber");

-- CreateIndex
CREATE INDEX "ServiceQuotationRevision_quotationId_versionNumber_idx" ON "ServiceQuotationRevision"("quotationId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceWorkOrder_workOrderNumber_key" ON "ServiceWorkOrder"("workOrderNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceWorkOrder_bookingId_key" ON "ServiceWorkOrder"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceWorkOrder_invoiceNumber_key" ON "ServiceWorkOrder"("invoiceNumber");

-- CreateIndex
CREATE INDEX "ServiceWorkOrder_providerId_status_idx" ON "ServiceWorkOrder"("providerId", "status");

-- CreateIndex
CREATE INDEX "ServiceWorkOrder_buyerId_status_idx" ON "ServiceWorkOrder"("buyerId", "status");

-- CreateIndex
CREATE INDEX "ServiceWorkOrder_technicianId_status_idx" ON "ServiceWorkOrder"("technicianId", "status");

-- CreateIndex
CREATE INDEX "ServiceWorkOrder_slaBreached_status_idx" ON "ServiceWorkOrder"("slaBreached", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceAmcContract_contractNumber_key" ON "ServiceAmcContract"("contractNumber");

-- CreateIndex
CREATE INDEX "ServiceAmcContract_buyerId_status_idx" ON "ServiceAmcContract"("buyerId", "status");

-- CreateIndex
CREATE INDEX "ServiceAmcContract_providerId_status_idx" ON "ServiceAmcContract"("providerId", "status");

-- CreateIndex
CREATE INDEX "ServiceAmcContract_nextServiceDate_idx" ON "ServiceAmcContract"("nextServiceDate");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceReview_workOrderId_key" ON "ServiceReview"("workOrderId");

-- CreateIndex
CREATE INDEX "ServiceReview_serviceListingId_createdAt_idx" ON "ServiceReview"("serviceListingId", "createdAt");

-- CreateIndex
CREATE INDEX "ServiceReview_providerId_createdAt_idx" ON "ServiceReview"("providerId", "createdAt");

-- CreateIndex
CREATE INDEX "ServiceSlaPolicy_categoryId_priority_idx" ON "ServiceSlaPolicy"("categoryId", "priority");

-- CreateIndex
CREATE INDEX "SponsoredServiceBoost_status_endAt_idx" ON "SponsoredServiceBoost"("status", "endAt");

-- CreateIndex
CREATE INDEX "SponsoredServiceBoost_serviceListingId_idx" ON "SponsoredServiceBoost"("serviceListingId");

-- CreateIndex
CREATE INDEX "CommercialEntitlementSubscription_targetRole_status_idx" ON "CommercialEntitlementSubscription"("targetRole", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CommercialEntitlementSubscription_userId_targetRole_key" ON "CommercialEntitlementSubscription"("userId", "targetRole");

-- CreateIndex
CREATE UNIQUE INDEX "ComplianceChecklistItem_ruleRef_key" ON "ComplianceChecklistItem"("ruleRef");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_transactionRefId_fkey" FOREIGN KEY ("transactionRefId") REFERENCES "MarketplaceTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductRelation" ADD CONSTRAINT "ProductRelation_sourceProductId_fkey" FOREIGN KEY ("sourceProductId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductRelation" ADD CONSTRAINT "ProductRelation_relatedProductId_fkey" FOREIGN KEY ("relatedProductId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedCart" ADD CONSTRAINT "SavedCart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuotationRevision" ADD CONSTRAINT "QuotationRevision_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderShipment" ADD CONSTRAINT "PurchaseOrderShipment_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "BuyerPurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessPaymentTermApproval" ADD CONSTRAINT "BusinessPaymentTermApproval_buyerProfileId_fkey" FOREIGN KEY ("buyerProfileId") REFERENCES "BuyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessPaymentTermApproval" ADD CONSTRAINT "BusinessPaymentTermApproval_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "SellerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceTransaction" ADD CONSTRAINT "MarketplaceTransaction_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceCategory" ADD CONSTRAINT "ServiceCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ServiceCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProviderProfile" ADD CONSTRAINT "ServiceProviderProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProviderProfile" ADD CONSTRAINT "ServiceProviderProfile_sellerProfileId_fkey" FOREIGN KEY ("sellerProfileId") REFERENCES "SellerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceListing" ADD CONSTRAINT "ServiceListing_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceListing" ADD CONSTRAINT "ServiceListing_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductServiceAddon" ADD CONSTRAINT "ProductServiceAddon_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductServiceAddon" ADD CONSTRAINT "ProductServiceAddon_serviceListingId_fkey" FOREIGN KEY ("serviceListingId") REFERENCES "ServiceListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicianProfile" ADD CONSTRAINT "TechnicianProfile_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TechnicianProfile" ADD CONSTRAINT "TechnicianProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceBooking" ADD CONSTRAINT "ServiceBooking_transactionRefId_fkey" FOREIGN KEY ("transactionRefId") REFERENCES "MarketplaceTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceBooking" ADD CONSTRAINT "ServiceBooking_linkedOrderId_fkey" FOREIGN KEY ("linkedOrderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceBooking" ADD CONSTRAINT "ServiceBooking_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceBooking" ADD CONSTRAINT "ServiceBooking_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceBooking" ADD CONSTRAINT "ServiceBooking_serviceListingId_fkey" FOREIGN KEY ("serviceListingId") REFERENCES "ServiceListing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceQuotation" ADD CONSTRAINT "ServiceQuotation_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ServiceBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceQuotation" ADD CONSTRAINT "ServiceQuotation_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceQuotationRevision" ADD CONSTRAINT "ServiceQuotationRevision_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "ServiceQuotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceWorkOrder" ADD CONSTRAINT "ServiceWorkOrder_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "ServiceBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceWorkOrder" ADD CONSTRAINT "ServiceWorkOrder_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceWorkOrder" ADD CONSTRAINT "ServiceWorkOrder_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceWorkOrder" ADD CONSTRAINT "ServiceWorkOrder_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "TechnicianProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceAmcContract" ADD CONSTRAINT "ServiceAmcContract_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceAmcContract" ADD CONSTRAINT "ServiceAmcContract_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceAmcContract" ADD CONSTRAINT "ServiceAmcContract_serviceListingId_fkey" FOREIGN KEY ("serviceListingId") REFERENCES "ServiceListing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceAmcContract" ADD CONSTRAINT "ServiceAmcContract_linkedProductId_fkey" FOREIGN KEY ("linkedProductId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceReview" ADD CONSTRAINT "ServiceReview_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "ServiceWorkOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceReview" ADD CONSTRAINT "ServiceReview_serviceListingId_fkey" FOREIGN KEY ("serviceListingId") REFERENCES "ServiceListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceReview" ADD CONSTRAINT "ServiceReview_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceReview" ADD CONSTRAINT "ServiceReview_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceSlaPolicy" ADD CONSTRAINT "ServiceSlaPolicy_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsoredServiceBoost" ADD CONSTRAINT "SponsoredServiceBoost_serviceListingId_fkey" FOREIGN KEY ("serviceListingId") REFERENCES "ServiceListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SponsoredServiceBoost" ADD CONSTRAINT "SponsoredServiceBoost_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "ServiceProviderProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialEntitlementSubscription" ADD CONSTRAINT "CommercialEntitlementSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

