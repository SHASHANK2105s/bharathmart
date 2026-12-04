-- Deployment-readiness pass (DPDP Act 2023 compliance): account
-- "deletion" is anonymization in place, not a hard DELETE — see the
-- schema comment on User.deletedAt for why a real delete isn't viable
-- once an account has any order/review/chat history. This migration
-- adds that marker column plus a per-user ConsentRecord for
-- cookie/analytics consent tracking, separate from the pre-existing
-- User.marketingOptIn signup checkbox.

ALTER TABLE "User" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "analyticsCookies" BOOLEAN NOT NULL DEFAULT false,
    "marketingCookies" BOOLEAN NOT NULL DEFAULT false,
    "policyVersion" TEXT NOT NULL DEFAULT '2026-09-v1',
    "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConsentRecord_userId_key" ON "ConsentRecord"("userId");

ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
