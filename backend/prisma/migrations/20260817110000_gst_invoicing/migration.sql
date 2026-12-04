-- GST-compliant invoicing (gap-analysis item). Adds HSN/GST-rate fields to
-- Product (snapshotted onto OrderItem at checkout), a buyer GSTIN + a
-- stable sequential invoice number on Order, and a per-seller invoice
-- sequence counter. See utils/invoice.ts for how these come together into
-- an actual invoice PDF.

ALTER TABLE "Product" ADD COLUMN "hsnCode" TEXT;
ALTER TABLE "Product" ADD COLUMN "gstRatePercent" DOUBLE PRECISION NOT NULL DEFAULT 18;

ALTER TABLE "OrderItem" ADD COLUMN "hsnCode" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "gstRatePercent" DOUBLE PRECISION;

ALTER TABLE "Order" ADD COLUMN "buyerGstin" TEXT;
ALTER TABLE "Order" ADD COLUMN "invoiceNumber" TEXT;
ALTER TABLE "Order" ADD COLUMN "invoiceGeneratedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Order_invoiceNumber_key" ON "Order"("invoiceNumber");

ALTER TABLE "SellerProfile" ADD COLUMN "invoiceSequence" INTEGER NOT NULL DEFAULT 1;
