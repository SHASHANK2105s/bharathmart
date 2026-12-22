-- AlterTable
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "criteriaRatings" JSONB;
