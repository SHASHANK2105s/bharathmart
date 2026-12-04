-- AlterTable: Category gains an optional tile image for "Explore by Industry" rows
ALTER TABLE "Category" ADD COLUMN "imageUrl" TEXT;

-- CreateTable: PromoBanner (admin-manageable homepage promo cards)
CREATE TABLE "PromoBanner" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "ctaText" TEXT,
    "ctaLink" TEXT,
    "imageUrl" TEXT,
    "badges" TEXT[] NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromoBanner_pkey" PRIMARY KEY ("id")
);
