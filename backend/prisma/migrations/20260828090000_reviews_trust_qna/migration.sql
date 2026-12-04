-- Amazon-parity Phase 5: reviews & trust.
-- 1) Review.videos — photo/video review uploads (images already existed;
--    this adds the video counterpart, same String[] URL-list shape).
-- 2) ProductAnswer / ProductAnswerVote — multiple community/seller answers
--    per ProductQuestion, ranked by helpful-vote count. ProductQuestion's
--    legacy `answer`/`answeredById`/`answeredAt` columns are untouched and
--    keep being written to for backward compatibility (see schema.prisma
--    comment on ProductQuestion) — this migration only adds new tables and
--    one new column, nothing existing changes shape.
-- 3) Indexes on Order.buyerId and OrderItem.productId — support the
--    "Verified Purchase" lookup added in review.routes.ts (has this buyer
--    ever ordered this product?), computed live rather than stored so it's
--    always accurate against the buyer's order history.
-- All additive/backward compatible: every existing Review row gets
-- videos = '{}', every existing ProductQuestion keeps working with zero
-- rows in the new `answers` relation until someone answers again.

-- AlterTable
ALTER TABLE "Review" ADD COLUMN "videos" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ProductAnswer" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "answeredById" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "isSellerAnswer" BOOLEAN NOT NULL DEFAULT false,
    "helpfulCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAnswerVote" (
    "id" TEXT NOT NULL,
    "answerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductAnswerVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductAnswer_questionId_helpfulCount_idx" ON "ProductAnswer"("questionId", "helpfulCount");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAnswerVote_answerId_userId_key" ON "ProductAnswerVote"("answerId", "userId");

-- AddForeignKey
ALTER TABLE "ProductAnswer" ADD CONSTRAINT "ProductAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "ProductQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAnswer" ADD CONSTRAINT "ProductAnswer_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAnswerVote" ADD CONSTRAINT "ProductAnswerVote_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "ProductAnswer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAnswerVote" ADD CONSTRAINT "ProductAnswerVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Order_buyerId_idx" ON "Order"("buyerId");

-- CreateIndex
CREATE INDEX "OrderItem_productId_idx" ON "OrderItem"("productId");
