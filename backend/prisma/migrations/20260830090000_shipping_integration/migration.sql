-- Shipping/courier integration — Order.trackingNumber/carrier are now
-- populated automatically by utils/shippingAdapter.ts (SHIPPING_PROVIDER
-- env flag: mock | shiprocket) at order-confirmation time instead of
-- being typed in by hand at the Shipped step. Two new columns track which
-- adapter/provider handled it and when, so a later env change or a
-- provider outage doesn't retroactively confuse an already-created
-- shipment's tracking lookup.

ALTER TABLE "Order" ADD COLUMN "shippingProvider" TEXT;
ALTER TABLE "Order" ADD COLUMN "shipmentCreatedAt" TIMESTAMP(3);
