-- Adds an optional "MRP" / strikethrough compare-at price to Product, used
-- to render a discount badge on B2C product cards/detail pages.
ALTER TABLE "Product" ADD COLUMN "compareAtPrice" DOUBLE PRECISION;
