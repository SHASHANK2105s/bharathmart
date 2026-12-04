-- Persist the buyer's selected storefront city on their profile (see
-- LocationSelector.tsx / GET+PATCH /api/auth/me) instead of only in
-- localStorage, so it follows them across devices once logged in.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "preferredCity" TEXT;
