-- Adds Razorpay order/payment reference columns to Order, replacing the
-- mock payment gateway (see order.routes.ts). Both nullable: existing
-- mock-gateway orders never had these, and razorpayPaymentId specifically
-- stays null until payment is actually verified (webhook or client verify
-- call, whichever lands first).

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "razorpayOrderId" TEXT;
ALTER TABLE "Order" ADD COLUMN "razorpayPaymentId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_razorpayOrderId_key" ON "Order"("razorpayOrderId");
