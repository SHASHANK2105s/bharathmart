const AI_URL = process.env.RECOMMENDATION_AI_URL || "http://127.0.0.1:8001";

// BUG FIX: this was hardcoded to 7000ms with no env override, the shortest
// and least configurable timeout of the four AI clients (aiSearchClient
// defaults to 8000ms but is configurable via AI_SEARCH_TIMEOUT_MS;
// aiProductionClient/aiCoreClient both use a flat 30000ms). Unlike the
// search service (which loads its embedding model eagerly at import time,
// before uvicorn ever binds the port), this recommendation service loads
// SentenceTransformer lazily on the *first real /recommend call* — so the
// very first personalized/similar-products request after the service
// starts pays the full model load cost inline, not just at boot. On a
// typical dev machine that first load (resolving+reading the model files,
// plus first-time PyTorch op compilation) can take well over 7s even when
// the model is already cached locally, which made that first request abort
// via AbortController and silently fall back to non-AI ordering — even
// though the AI service was healthy and would have answered fine given a
// few more seconds. Bumped the default and made it configurable so a slow
// first request doesn't look identical to the AI service actually being
// down.
const TIMEOUT_MS = Number(process.env.RECOMMENDATION_AI_TIMEOUT_MS || 20000);

export type AIProduct = {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  categoryName?: string | null;
  specs?: unknown;
  priceMin?: number | null;
  priceMax?: number | null;
  priceFixed?: number | null;
  moq?: number | null;
  views?: number;
};

export type AISignal = { productId: string; weight: number; type: string };
export type AIInteraction = { userId: string; productId: string; weight: number };

export async function rankRecommendations(input: {
  mode: "personalized" | "similar";
  targetProductId?: string;
  products: AIProduct[];
  signals?: AISignal[];
  interactions?: AIInteraction[];
  accountType?: "B2B" | "B2C" | null;
  limit?: number;
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${AI_URL}/recommend`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`AI service returned ${response.status}`);
    return (await response.json()) as {
      recommendations: Array<{ productId: string; score: number; reason: string }>;
      model: string;
      features?: string[];
    };
  } finally {
    clearTimeout(timer);
  }
}
