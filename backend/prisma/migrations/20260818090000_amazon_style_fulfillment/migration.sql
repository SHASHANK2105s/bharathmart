-- Amazon-style order tracking/fulfillment round:
--   1. estimated delivery date
--   2. OUT_FOR_DELIVERY status
--   3. Cash on Delivery (COD) as a payment method
--   4. (guest tracking + email notifications need no schema change)
--   5. multi-seller cart splitting (checkoutGroupId, razorpayOrderId no
--      longer unique — see the long comment on Order.razorpayOrderId in
--      schema.prisma for why)

ALTER TYPE "OrderStatus" ADD VALUE 'OUT_FOR_DELIVERY';

CREATE TYPE "PaymentMethod" AS ENUM ('ONLINE', 'COD');

ALTER TABLE "Order" ADD COLUMN "outForDeliveryAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "estimatedDeliveryAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'ONLINE';
ALTER TABLE "Order" ADD COLUMN "codCollected" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "codCollectedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "checkoutGroupId" TEXT;

-- razorpayOrderId can no longer be unique: a multi-seller checkout shares
-- one combined Razorpay order across several per-seller Order rows.
DROP INDEX "Order_razorpayOrderId_key";
CREATE INDEX "Order_razorpayOrderId_idx" ON "Order"("razorpayOrderId");
CREATE INDEX "Order_checkoutGroupId_idx" ON "Order"("checkoutGroupId");

-- Backfill: every pre-existing order becomes its own single-member group,
-- so checkoutGroupId is never null going forward for code that groups by it.
UPDATE "Order" SET "checkoutGroupId" = "id" WHERE "checkoutGroupId" IS NULL;
