-- Adds a shipping-address reference to Order, pointing at the buyer's saved
-- Address book (see 20260808130000_add_addresses). Nullable at the DB level
-- so existing orders placed before this migration don't break — but
-- POST /orders/checkout requires it for every order created from here on
-- (enforced in application code, not the DB, same pattern as other
-- "required going forward" fields in this schema).

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "addressId" TEXT;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_addressId_fkey" FOREIGN KEY ("addressId") REFERENCES "Address"("id") ON DELETE SET NULL ON UPDATE CASCADE;
