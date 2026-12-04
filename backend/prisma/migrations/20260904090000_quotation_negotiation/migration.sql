-- Phase 2 (quotation negotiation gap-analysis item): threads a Quotation
-- into an optional back-and-forth chain of counter-offers instead of a
-- single seller-only accept/reject. See the schema comments on
-- Quotation.parentId/threadRootId/proposedBy for the shape.

-- New enum value first, in its own statement/no later statement in this
-- migration reads it back (Postgres doesn't allow ALTER TYPE ... ADD VALUE
-- to be used in the same transaction it was added in — see the same note
-- in 20260903090000_push_notifications).
ALTER TYPE "QuotationStatus" ADD VALUE 'COUNTERED';

CREATE TYPE "QuotationParty" AS ENUM ('BUYER', 'SELLER');

ALTER TABLE "Quotation" ADD COLUMN "parentId" TEXT;
ALTER TABLE "Quotation" ADD COLUMN "threadRootId" TEXT;
ALTER TABLE "Quotation" ADD COLUMN "proposedBy" "QuotationParty";
ALTER TABLE "Quotation" ADD COLUMN "proposedByUserId" TEXT;

-- Backward-compatible backfill: every Quotation row that could exist before
-- this migration was created through the seller-only POST
-- /inquiries/:id/quotations route (see inquiry.routes.ts) — there was no
-- other way to create one — so every existing row is safely known to have
-- been proposed by that seller.
UPDATE "Quotation" q
SET "proposedBy" = 'SELLER',
    "proposedByUserId" = sp."userId"
FROM "SellerProfile" sp
WHERE sp.id = q."sellerId";

ALTER TABLE "Quotation" ALTER COLUMN "proposedBy" SET NOT NULL;
ALTER TABLE "Quotation" ALTER COLUMN "proposedByUserId" SET NOT NULL;

CREATE UNIQUE INDEX "Quotation_parentId_key" ON "Quotation"("parentId");
CREATE INDEX "Quotation_threadRootId_idx" ON "Quotation"("threadRootId");

ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Quotation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
