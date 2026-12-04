DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;

  CREATE TABLE IF NOT EXISTS "ProductEmbedding" (
    "productId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "embedding" vector(384) NOT NULL,
    CONSTRAINT "ProductEmbedding_pkey" PRIMARY KEY ("productId"),
    CONSTRAINT "ProductEmbedding_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
  );

  CREATE INDEX IF NOT EXISTS "ProductEmbedding_model_idx" ON "ProductEmbedding"("model");

  CREATE INDEX IF NOT EXISTS "ProductEmbedding_embedding_hnsw_idx"
  ON "ProductEmbedding" USING hnsw ("embedding" vector_cosine_ops);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'vector extension not available; skipping ProductEmbedding table: %', SQLERRM;
END $$;

CREATE TABLE IF NOT EXISTS "AiInteractionEvent" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "type" TEXT NOT NULL,
  "query" TEXT,
  "productId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiInteractionEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiInteractionEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AiInteractionEvent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AiInteractionEvent_userId_createdAt_idx" ON "AiInteractionEvent"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "AiInteractionEvent_type_createdAt_idx" ON "AiInteractionEvent"("type", "createdAt");
CREATE INDEX IF NOT EXISTS "AiInteractionEvent_productId_createdAt_idx" ON "AiInteractionEvent"("productId", "createdAt");
