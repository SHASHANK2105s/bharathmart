-- BharathMart Hybrid B2B + B2C Catalogue & Regional Pricing Extensions (additive, backward-compatible)
ALTER TABLE "Product"
  ADD COLUMN IF NOT EXISTS "sku" TEXT,
  ADD COLUMN IF NOT EXISTS "manufacturer" TEXT,
  ADD COLUMN IF NOT EXISTS "countryOfOrigin" TEXT,
  ADD COLUMN IF NOT EXISTS "unitOfMeasurement" TEXT DEFAULT 'pcs',
  ADD COLUMN IF NOT EXISTS "packagingDetails" TEXT,
  ADD COLUMN IF NOT EXISTS "warrantyMonths" INTEGER,
  ADD COLUMN IF NOT EXISTS "leadTimeDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "isReturnEligible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "locationPrices" JSONB;
