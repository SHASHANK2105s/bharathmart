-- Amazon & IndiaMART Coupon Engine Expansion:
-- 1. Order.couponCodes array for multi-coupon stacking
-- 2. Coupon scope, per-user limits, clippable vouchers, target segments, Prime/first-order gating & bonus lead credits
-- 3. CouponRedemption & ClippedCoupon ledger tables

ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "couponCodes" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "applicableTo" TEXT NOT NULL DEFAULT 'ORDER';
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "perUserLimit" INTEGER DEFAULT 1;
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "firstOrderOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "primeOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "isClippable" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "badgeText" TEXT;
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "targetSegment" TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "bonusLeadCredits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Coupon" ADD COLUMN IF NOT EXISTS "affiliateCode" TEXT;

CREATE INDEX IF NOT EXISTS "Coupon_isClippable_active_idx" ON "Coupon"("isClippable", "active");

CREATE TABLE IF NOT EXISTS "CouponRedemption" (
    "id" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orderId" TEXT,
    "subscriptionId" TEXT,
    "discountInr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ClippedCoupon" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "clippedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemedAt" TIMESTAMP(3),
    CONSTRAINT "ClippedCoupon_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CouponRedemption_couponId_userId_idx" ON "CouponRedemption"("couponId", "userId");
CREATE INDEX IF NOT EXISTS "CouponRedemption_userId_createdAt_idx" ON "CouponRedemption"("userId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "ClippedCoupon_userId_couponId_key" ON "ClippedCoupon"("userId", "couponId");
CREATE INDEX IF NOT EXISTS "ClippedCoupon_userId_idx" ON "ClippedCoupon"("userId");

DO $$ BEGIN
  ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ClippedCoupon" ADD CONSTRAINT "ClippedCoupon_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ClippedCoupon" ADD CONSTRAINT "ClippedCoupon_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
