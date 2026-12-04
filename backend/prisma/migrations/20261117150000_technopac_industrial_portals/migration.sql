-- Technopac Industrial Enterprise Portals & High Efficiency Telemetry Tables

-- AlterEnum Role (add industrial roles)
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'CLIENT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ENGINEER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'SUPPLIER';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'DISTRIBUTOR';

-- CreateTable CommissionedMachine
CREATE TABLE IF NOT EXISTS "CommissionedMachine" (
    "id" TEXT NOT NULL,
    "serialNumber" TEXT NOT NULL,
    "modelNumber" TEXT NOT NULL,
    "machineName" TEXT NOT NULL,
    "categorySlug" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientCompany" TEXT NOT NULL,
    "plantLocation" TEXT NOT NULL,
    "commissionDate" TIMESTAMP(3) NOT NULL,
    "warrantyExpiry" TIMESTAMP(3) NOT NULL,
    "amcStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
    "operatingStatus" TEXT NOT NULL DEFAULT 'RUNNING',
    "currentOee" DOUBLE PRECISION NOT NULL DEFAULT 88.4,
    "currentAvailability" DOUBLE PRECISION NOT NULL DEFAULT 94.2,
    "currentPerformance" DOUBLE PRECISION NOT NULL DEFAULT 96.1,
    "currentQuality" DOUBLE PRECISION NOT NULL DEFAULT 97.8,
    "lineSpeed" DOUBLE PRECISION NOT NULL DEFAULT 120.0,
    "motorTempC" DOUBLE PRECISION NOT NULL DEFAULT 52.4,
    "vibrationRms" DOUBLE PRECISION NOT NULL DEFAULT 1.8,
    "pneumaticPressureBar" DOUBLE PRECISION NOT NULL DEFAULT 6.2,
    "totalCycles" BIGINT NOT NULL DEFAULT 4829100,
    "lastServiceDate" TIMESTAMP(3),
    "nextServiceDue" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionedMachine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CommissionedMachine_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CommissionedMachine_serialNumber_key" ON "CommissionedMachine"("serialNumber");
CREATE INDEX IF NOT EXISTS "CommissionedMachine_clientId_operatingStatus_idx" ON "CommissionedMachine"("clientId", "operatingStatus");
CREATE INDEX IF NOT EXISTS "CommissionedMachine_serialNumber_idx" ON "CommissionedMachine"("serialNumber");
CREATE INDEX IF NOT EXISTS "CommissionedMachine_operatingStatus_idx" ON "CommissionedMachine"("operatingStatus");
CREATE INDEX IF NOT EXISTS "CommissionedMachine_categorySlug_idx" ON "CommissionedMachine"("categorySlug");

-- CreateTable MachineTelemetryLog
CREATE TABLE IF NOT EXISTS "MachineTelemetryLog" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "oee" DOUBLE PRECISION NOT NULL,
    "availability" DOUBLE PRECISION NOT NULL,
    "performance" DOUBLE PRECISION NOT NULL,
    "quality" DOUBLE PRECISION NOT NULL,
    "speedBpm" DOUBLE PRECISION NOT NULL,
    "motorTempC" DOUBLE PRECISION NOT NULL,
    "vibrationRms" DOUBLE PRECISION NOT NULL,
    "pneumaticPressureBar" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL,
    "cyclesDelta" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MachineTelemetryLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MachineTelemetryLog_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "CommissionedMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "MachineTelemetryLog_machineId_timestamp_idx" ON "MachineTelemetryLog"("machineId", "timestamp" DESC);

-- CreateTable EngineeringDocument
CREATE TABLE IF NOT EXISTS "EngineeringDocument" (
    "id" TEXT NOT NULL,
    "machineId" TEXT,
    "productModel" TEXT,
    "docType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "version" TEXT NOT NULL DEFAULT 'v1.0',
    "classification" TEXT NOT NULL DEFAULT 'CONFIDENTIAL',
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EngineeringDocument_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EngineeringDocument_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "CommissionedMachine"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "EngineeringDocument_machineId_docType_idx" ON "EngineeringDocument"("machineId", "docType");
CREATE INDEX IF NOT EXISTS "EngineeringDocument_docType_idx" ON "EngineeringDocument"("docType");

-- CreateTable ServiceTicket
CREATE TABLE IF NOT EXISTS "ServiceTicket" (
    "id" TEXT NOT NULL,
    "ticketNumber" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "machineId" TEXT,
    "ticketType" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'LOGGED',
    "title" TEXT NOT NULL,
    "issueDescription" TEXT NOT NULL,
    "plantLocation" TEXT NOT NULL,
    "contactPerson" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "assignedEngineer" TEXT,
    "assignedEngineerPhone" TEXT,
    "rootCause" TEXT,
    "actionTaken" TEXT,
    "sparesReplacedJson" JSONB,
    "loggedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "downtimeMinutes" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceTicket_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ServiceTicket_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ServiceTicket_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "CommissionedMachine"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ServiceTicket_ticketNumber_key" ON "ServiceTicket"("ticketNumber");
CREATE INDEX IF NOT EXISTS "ServiceTicket_clientId_status_idx" ON "ServiceTicket"("clientId", "status");
CREATE INDEX IF NOT EXISTS "ServiceTicket_status_priority_idx" ON "ServiceTicket"("status", "priority");
CREATE INDEX IF NOT EXISTS "ServiceTicket_ticketNumber_idx" ON "ServiceTicket"("ticketNumber");

-- CreateTable PreventiveMaintenanceSchedule
CREATE TABLE IF NOT EXISTS "PreventiveMaintenanceSchedule" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "taskTitle" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "lastCompleted" TIMESTAMP(3),
    "nextDueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "checklistJson" JSONB,
    "assignedTechnician" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreventiveMaintenanceSchedule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PreventiveMaintenanceSchedule_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "CommissionedMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PreventiveMaintenanceSchedule_machineId_status_idx" ON "PreventiveMaintenanceSchedule"("machineId", "status");
CREATE INDEX IF NOT EXISTS "PreventiveMaintenanceSchedule_nextDueDate_idx" ON "PreventiveMaintenanceSchedule"("nextDueDate");

-- CreateTable SupplierTender
CREATE TABLE IF NOT EXISTS "SupplierTender" (
    "id" TEXT NOT NULL,
    "tenderNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "specifications" TEXT NOT NULL,
    "quantityRequired" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "targetPrice" DOUBLE PRECISION,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "deliveryLocation" TEXT NOT NULL DEFAULT 'Technopac Works, Coimbatore',
    "deadline" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "mtcRequired" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierTender_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierTender_tenderNumber_key" ON "SupplierTender"("tenderNumber");
CREATE INDEX IF NOT EXISTS "SupplierTender_status_category_idx" ON "SupplierTender"("status", "category");
CREATE INDEX IF NOT EXISTS "SupplierTender_tenderNumber_idx" ON "SupplierTender"("tenderNumber");

-- CreateTable SupplierBid
CREATE TABLE IF NOT EXISTS "SupplierBid" (
    "id" TEXT NOT NULL,
    "tenderId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "bidPricePerUnit" DOUBLE PRECISION NOT NULL,
    "totalBidAmount" DOUBLE PRECISION NOT NULL,
    "leadTimeDays" INTEGER NOT NULL,
    "mtcSampleUrl" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "SupplierBid_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierBid_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "SupplierTender"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SupplierBid_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SupplierBid_tenderId_status_idx" ON "SupplierBid"("tenderId", "status");
CREATE INDEX IF NOT EXISTS "SupplierBid_supplierId_idx" ON "SupplierBid"("supplierId");

-- CreateTable SupplierPurchaseOrder
CREATE TABLE IF NOT EXISTS "SupplierPurchaseOrder" (
    "id" TEXT NOT NULL,
    "poNumber" TEXT NOT NULL,
    "tenderId" TEXT,
    "supplierId" TEXT NOT NULL,
    "itemDescription" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "taxableAmount" DOUBLE PRECISION NOT NULL,
    "gstAmount" DOUBLE PRECISION NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "paymentTerms" TEXT NOT NULL DEFAULT 'MSME_45_DAYS',
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "dispatchDate" TIMESTAMP(3),
    "deliveryDate" TIMESTAMP(3),
    "mtcDocumentUrl" TEXT,
    "mtcVerified" BOOLEAN NOT NULL DEFAULT false,
    "msmeSettlementDueDate" TIMESTAMP(3) NOT NULL,
    "paymentStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPurchaseOrder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SupplierPurchaseOrder_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "SupplierTender"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SupplierPurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SupplierPurchaseOrder_poNumber_key" ON "SupplierPurchaseOrder"("poNumber");
CREATE INDEX IF NOT EXISTS "SupplierPurchaseOrder_supplierId_status_idx" ON "SupplierPurchaseOrder"("supplierId", "status");
CREATE INDEX IF NOT EXISTS "SupplierPurchaseOrder_poNumber_idx" ON "SupplierPurchaseOrder"("poNumber");
CREATE INDEX IF NOT EXISTS "SupplierPurchaseOrder_msmeSettlementDueDate_paymentStatus_idx" ON "SupplierPurchaseOrder"("msmeSettlementDueDate", "paymentStatus");

-- CreateTable FatSession
CREATE TABLE IF NOT EXISTS "FatSession" (
    "id" TEXT NOT NULL,
    "sessionNumber" TEXT NOT NULL,
    "machineId" TEXT,
    "machineModel" TEXT NOT NULL,
    "machineSerial" TEXT NOT NULL,
    "clientCompany" TEXT NOT NULL,
    "clientRepName" TEXT NOT NULL,
    "clientRepEmail" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "bayNumber" TEXT NOT NULL,
    "leadInspector" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "trialSpeedAchieved" DOUBLE PRECISION,
    "rejectRatePercent" DOUBLE PRECISION,
    "continuousRunHours" DOUBLE PRECISION,
    "videoStreamUrl" TEXT,
    "certificateUrl" TEXT,
    "signedOffBy" TEXT,
    "signedOffAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FatSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FatSession_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "CommissionedMachine"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "FatSession_sessionNumber_key" ON "FatSession"("sessionNumber");
CREATE INDEX IF NOT EXISTS "FatSession_status_scheduledDate_idx" ON "FatSession"("status", "scheduledDate");
CREATE INDEX IF NOT EXISTS "FatSession_sessionNumber_idx" ON "FatSession"("sessionNumber");

-- CreateTable FatChecklistItem
CREATE TABLE IF NOT EXISTS "FatChecklistItem" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "checkTitle" TEXT NOT NULL,
    "specification" TEXT NOT NULL,
    "actualValue" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "FatChecklistItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FatChecklistItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "FatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "FatChecklistItem_sessionId_category_idx" ON "FatChecklistItem"("sessionId", "category");

-- CreateTable ExportConsignment
CREATE TABLE IF NOT EXISTS "ExportConsignment" (
    "id" TEXT NOT NULL,
    "consignmentNumber" TEXT NOT NULL,
    "distributorId" TEXT NOT NULL,
    "destinationCountry" TEXT NOT NULL,
    "destinationPort" TEXT NOT NULL,
    "portOfLoading" TEXT NOT NULL DEFAULT 'Tuticorin (V.O. Chidambaranar)',
    "machinesSummary" TEXT NOT NULL,
    "totalValueUsd" DOUBLE PRECISION NOT NULL,
    "containerType" TEXT NOT NULL,
    "containerNumber" TEXT,
    "iecCode" TEXT NOT NULL DEFAULT '3208004512',
    "lcNumber" TEXT,
    "blNumber" TEXT,
    "customsClearanceDate" TIMESTAMP(3),
    "vesselName" TEXT,
    "etd" TIMESTAMP(3),
    "eta" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'MANUFACTURING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportConsignment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExportConsignment_distributorId_fkey" FOREIGN KEY ("distributorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ExportConsignment_consignmentNumber_key" ON "ExportConsignment"("consignmentNumber");
CREATE INDEX IF NOT EXISTS "ExportConsignment_distributorId_status_idx" ON "ExportConsignment"("distributorId", "status");
CREATE INDEX IF NOT EXISTS "ExportConsignment_destinationCountry_status_idx" ON "ExportConsignment"("destinationCountry", "status");
CREATE INDEX IF NOT EXISTS "ExportConsignment_consignmentNumber_idx" ON "ExportConsignment"("consignmentNumber");

-- Performance Composite Indexes on Product
CREATE INDEX IF NOT EXISTS "Product_categoryId_status_idx" ON "Product"("categoryId", "status");
CREATE INDEX IF NOT EXISTS "Product_sellerId_status_idx" ON "Product"("sellerId", "status");
CREATE INDEX IF NOT EXISTS "Product_status_createdAt_idx" ON "Product"("status", "createdAt");
