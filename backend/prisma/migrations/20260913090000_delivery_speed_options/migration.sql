-- Phase 7 (delivery options at checkout gap-analysis item): lets a buyer
-- pick Standard/Express/Same-day at checkout, snapshotted onto the Order
-- the same way giftWrap/shippingCharge already are (see schema comments
-- on Order.deliverySpeed / Order.deliverySpeedCharge). No new table —
-- unlike gift wrapping or shipping charge, which each got a real feature
-- flip the first time they were added, delivery speed is computed purely
-- from utils/delivery.ts (seller/buyer city+state), so this migration is
-- just the enum + two columns.

CREATE TYPE "DeliverySpeed" AS ENUM ('STANDARD', 'EXPRESS', 'SAME_DAY');

ALTER TABLE "Order" ADD COLUMN "deliverySpeed" "DeliverySpeed" NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "Order" ADD COLUMN "deliverySpeedCharge" DOUBLE PRECISION DEFAULT 0;
