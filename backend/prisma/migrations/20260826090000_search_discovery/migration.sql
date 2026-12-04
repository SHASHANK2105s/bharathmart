-- Amazon-parity Phase 3: search & discovery. Adds a freeform brand label
-- (for facet filtering + autocomplete) and a deal flag/expiry (for the
-- /deals page + homepage section) to Product. Both are additive/nullable
-- (or default-false) so every existing row keeps working unchanged —
-- brand is simply absent, isDeal is false, dealExpiresAt is null.

-- AlterTable
ALTER TABLE "Product" ADD COLUMN "brand" TEXT;
ALTER TABLE "Product" ADD COLUMN "isDeal" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD COLUMN "dealExpiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Product_brand_idx" ON "Product"("brand");

-- CreateIndex
CREATE INDEX "Product_isDeal_dealExpiresAt_idx" ON "Product"("isDeal", "dealExpiresAt");
