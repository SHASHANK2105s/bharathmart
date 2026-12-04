-- Trade Alerts — buyer-saved catalog searches (SavedSearch), plus two new
-- NotificationType values fired when a newly-approved product matches a
-- SavedSearch or an open BuyRequirement (see utils/tradeAlerts.ts).

ALTER TYPE "NotificationType" ADD VALUE 'SAVED_SEARCH_MATCH';
ALTER TYPE "NotificationType" ADD VALUE 'BUY_REQUIREMENT_MATCH';

CREATE TABLE "SavedSearch" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "q" TEXT,
    "category" TEXT,
    "brand" TEXT,
    "minPrice" DOUBLE PRECISION,
    "maxPrice" DOUBLE PRECISION,
    "mode" TEXT,
    "city" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedSearch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SavedSearch_buyerId_idx" ON "SavedSearch"("buyerId");

ALTER TABLE "SavedSearch" ADD CONSTRAINT "SavedSearch_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
