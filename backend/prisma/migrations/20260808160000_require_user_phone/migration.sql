-- Phone number login/verification is now mandatory for every account.
-- Backfill any pre-existing rows that were created before this was required
-- (each gets a unique placeholder so the NOT NULL + UNIQUE constraint can be
-- applied safely) — accounts on placeholder numbers should update their real
-- number from their profile settings.
UPDATE "User" SET "phone" = 'unset-' || "id" WHERE "phone" IS NULL;

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "phone" SET NOT NULL;
