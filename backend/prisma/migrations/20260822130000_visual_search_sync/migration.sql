-- Visual search ("Lens") history + saved products, moved off localStorage
-- (see utils/visualSearch.ts / visualSearch.routes.ts) so they sync across
-- a buyer's devices once logged in. Guests keep the localStorage fallback.

CREATE TABLE IF NOT EXISTS "VisualSearchHistoryEntry" (
  "id"        TEXT PRIMARY KEY,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "filename"  TEXT NOT NULL,
  "keywords"  TEXT[] NOT NULL DEFAULT '{}',
  "thumbnail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "VisualSearchHistoryEntry_userId_createdAt_idx"
  ON "VisualSearchHistoryEntry" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "SavedVisualProduct" (
  "id"        TEXT PRIMARY KEY,
  "userId"    TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "SavedVisualProduct_userId_productId_key"
  ON "SavedVisualProduct" ("userId", "productId");
