-- B2B vs B2C marketplace segmentation.
-- Sellers pick one store-wide at signup: B2B stores sell with MOQ + price
-- slabs through an RFQ flow, B2C stores sell at a single fixed price with
-- a cart/instant checkout. Buyers pick one too, purely to personalize their
-- own dashboard — it doesn't gate what they can browse or buy.

CREATE TYPE "AccountType" AS ENUM ('B2B', 'B2C');

ALTER TABLE "User" ADD COLUMN "accountType" "AccountType" DEFAULT 'B2C';

ALTER TABLE "SellerProfile" ADD COLUMN "accountType" "AccountType" NOT NULL DEFAULT 'B2C';

-- Backfill: any existing seller who already has wholesale-shaped listings
-- (an MOQ or a price range set on at least one product) is treated as B2B
-- so their storefront keeps its current RFQ-driven pricing display instead
-- of silently flipping to fixed-price/cart on this migration.
UPDATE "SellerProfile" sp
SET "accountType" = 'B2B'
WHERE EXISTS (
  SELECT 1 FROM "Product" p
  WHERE p."sellerId" = sp."id" AND (p."moq" IS NOT NULL OR p."priceMax" IS NOT NULL)
);

-- Product pricing fields for both segments.
ALTER TABLE "Product" ADD COLUMN "priceSlabs" JSONB;
ALTER TABLE "Product" ADD COLUMN "priceFixed" DOUBLE PRECISION;
ALTER TABLE "Product" ADD COLUMN "stock" INTEGER;

-- Backfill: for products that already had a single price point (priceMin
-- set, priceMax not), copy it into priceFixed so B2C-style listings keep
-- showing a price if their seller is later marked B2C.
UPDATE "Product" SET "priceFixed" = "priceMin" WHERE "priceMax" IS NULL AND "priceMin" IS NOT NULL;
