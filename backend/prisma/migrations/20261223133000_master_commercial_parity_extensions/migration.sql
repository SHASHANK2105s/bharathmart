-- Additive commercial parity columns (barcode, per-item gift options, price-drop alerts, technician shift schedule)
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "barcode" TEXT;
CREATE INDEX IF NOT EXISTS "Product_barcode_idx" ON "Product"("barcode");

ALTER TABLE "ProductVariant" ADD COLUMN IF NOT EXISTS "barcode" TEXT;

ALTER TABLE "CartItem" ADD COLUMN IF NOT EXISTS "giftWrap" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CartItem" ADD COLUMN IF NOT EXISTS "giftMessage" TEXT;

ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "giftWrap" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "giftMessage" TEXT;

ALTER TABLE "StockAlert" ADD COLUMN IF NOT EXISTS "priceDropTarget" DOUBLE PRECISION;
ALTER TABLE "StockAlert" ADD COLUMN IF NOT EXISTS "priceDropNotifiedAt" TIMESTAMP(3);

ALTER TABLE "TechnicianProfile" ADD COLUMN IF NOT EXISTS "shiftScheduleJson" JSONB;
ALTER TABLE "TechnicianProfile" ADD COLUMN IF NOT EXISTS "maxDailyJobs" INTEGER NOT NULL DEFAULT 4;
