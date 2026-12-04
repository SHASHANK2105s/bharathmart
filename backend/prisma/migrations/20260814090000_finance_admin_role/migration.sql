-- Adds a restricted admin role for payout/finance staff — can verify
-- seller payout accounts and view read-only financial reconciliation data
-- (see finance.routes.ts), but not seller/product moderation, user
-- management, or anything else under the general Admin panel.
--
-- NOTE: ALTER TYPE ... ADD VALUE requires Postgres 12+. On 12+ it's safe
-- to run inside Prisma's per-migration transaction, but the new value
-- can't be referenced by any *other* statement in the same transaction —
-- this migration only adds the value and does nothing else, so that's
-- not a concern here.

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'FINANCE_ADMIN';
