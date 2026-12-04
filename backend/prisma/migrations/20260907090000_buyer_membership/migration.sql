-- Phase 5 (buyer membership tier gap-analysis item): a Prime-style paid
-- buyer tier — its own model (see schema comment on BuyerMembership for
-- why not a reuse of the seller-only Subscription table), plus the two
-- columns that give it real teeth: Product.dealPublicAt (early access to
-- deals) and Order.shippingCharge (the shipping-fee waiver — see that
-- column's schema comment: this migration is also where a REAL shipping
-- charge is introduced at all, not just the membership discount on it;
-- there was no shipping cost charged anywhere before this).

CREATE TYPE "BuyerMembershipTier" AS ENUM ('FREE', 'PRIME');

CREATE TABLE "BuyerMembership" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "tier" "BuyerMembershipTier" NOT NULL DEFAULT 'FREE',
    "startDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endDate" TIMESTAMP(3),
    "paymentStatus" TEXT NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "BuyerMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BuyerMembership_buyerId_key" ON "BuyerMembership"("buyerId");

ALTER TABLE "BuyerMembership" ADD CONSTRAINT "BuyerMembership_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Product" ADD COLUMN "dealPublicAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "shippingCharge" DOUBLE PRECISION DEFAULT 0;
