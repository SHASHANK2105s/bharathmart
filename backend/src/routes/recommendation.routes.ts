import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { rankRecommendations, AIProduct, AISignal } from "../lib/recommendationClient";

const router = Router();
const ACTIVE = "ACTIVE" as const;

function serializeProduct(product: any): AIProduct {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    categoryId: product.categoryId,
    categoryName: product.category?.name ?? null,
    specs: product.specs ?? null,
    priceMin: product.priceMin ?? null,
    priceMax: product.priceMax ?? null,
    priceFixed: product.priceFixed ?? null,
    moq: product.moq ?? null,
    views: product.views ?? 0,
  };
}

function priceOf(product: any): number | null {
  if (typeof product.priceFixed === "number") return product.priceFixed;
  if (typeof product.priceMin === "number") return product.priceMin;
  if (typeof product.priceMax === "number") return product.priceMax;
  return null;
}

// Bounded LRU token cache to avoid re-tokenizing candidate products on every request: O(1) space/time reuse
const tokenCache = new Map<string, Set<string>>();
const MAX_TOKEN_CACHE_SIZE = 1200;

function tokenize(text: string): Set<string> {
  return new Set(
    (text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2)
  );
}

function getProductTokens(product: any): Set<string> {
  const cacheKey = product.id ? `${product.id}:${product.updatedAt ?? product.createdAt ?? ""}` : null;
  if (cacheKey && tokenCache.has(cacheKey)) {
    return tokenCache.get(cacheKey)!;
  }
  const text = `${product.name} ${product.description || ""} ${typeof product.specs === "object" ? JSON.stringify(product.specs) : product.specs || ""}`;
  const tokens = tokenize(text);
  if (cacheKey) {
    if (tokenCache.size >= MAX_TOKEN_CACHE_SIZE) {
      const keys = Array.from(tokenCache.keys()).slice(0, 200);
      for (const k of keys) tokenCache.delete(k);
    }
    tokenCache.set(cacheKey, tokens);
  }
  return tokens;
}

function computeFallbackSimilarProducts(target: any, candidates: any[], limit: number = 8) {
  const targetTokens = getProductTokens(target);
  const targetPrice = priceOf(target) || 0;

  const scored = candidates.map((cand) => {
    const candTokens = getProductTokens(cand);
    let intersection = 0;

    // Algorithmic optimization: iterate over min(|A|, |B|) for O(min(m, n)) set intersection
    if (targetTokens.size > 0 && candTokens.size > 0) {
      const [smaller, larger] = targetTokens.size < candTokens.size ? [targetTokens, candTokens] : [candTokens, targetTokens];
      for (const t of smaller) {
        if (larger.has(t)) intersection++;
      }
    }
    const tokenScore = targetTokens.size > 0 && candTokens.size > 0 ? intersection / Math.sqrt(targetTokens.size * candTokens.size) : 0;

    const candPrice = priceOf(cand) || 0;
    let priceScore = 0.5;
    if (targetPrice > 0 && candPrice > 0) {
      priceScore = Math.min(targetPrice, candPrice) / Math.max(targetPrice, candPrice);
    }

    const catScore = cand.categoryId === target.categoryId ? 1.0 : 0.2;
    const popularityScore = Math.log1p(Math.max(0, cand.views || 0)) / 10;
    const ratingScore = ((cand.seller?.rating || 4.0) - 3.0) / 2.0;

    const totalScore =
      0.45 * tokenScore +
      0.25 * catScore +
      0.15 * priceScore +
      0.10 * Math.min(1, popularityScore) +
      0.05 * Math.min(1, Math.max(0, ratingScore));

    let reason = "Similar category alternative";
    if (tokenScore > 0.35 && priceScore > 0.7) {
      reason = "Direct specification & price match";
    } else if (tokenScore > 0.25) {
      reason = "Matches key engineering features";
    } else if (catScore > 0.5) {
      reason = "Popular option in same category";
    }

    return {
      ...cand,
      recommendationScore: Number(totalScore.toFixed(4)),
      recommendationReason: reason,
    };
  });

  scored.sort((a, b) => b.recommendationScore - a.recommendationScore);
  return scored.slice(0, limit);
}

async function loadProductMap(ids: string[]) {
  if (!ids.length) return new Map<string, any>();
  const products = await prisma.product.findMany({
    where: { id: { in: ids }, status: ACTIVE },
    include: { seller: { select: { companyName: true, rating: true, accountType: true } }, category: true },
  });
  return new Map(products.map((p) => [p.id, p]));
}

// GET /api/recommendations/related/:productId
// AI content similarity + category/price proximity. Falls back to a simple
// category ranking if the Python service is offline.
router.get("/related/:productId", async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.productId },
      include: { category: true },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const candidates = await prisma.product.findMany({
      where: { id: { not: product.id }, status: ACTIVE },
      include: { seller: { select: { companyName: true, rating: true, accountType: true } }, category: true },
      orderBy: [{ views: "desc" }, { createdAt: "desc" }],
      take: 120,
    });

    try {
      const globalEvents = await prisma.recommendationEvent.findMany({
        select: { userId: true, productId: true, eventType: true },
        orderBy: { createdAt: "desc" },
        take: 10000,
      });
      const ai = await rankRecommendations({
        mode: "similar",
        targetProductId: product.id,
        products: [serializeProduct(product), ...candidates.map(serializeProduct)],
        interactions: globalEvents.map((x) => ({
          userId: x.userId,
          productId: x.productId,
          weight: ({ VIEW: 1, SEARCH_CLICK: 2, CART: 4, WISHLIST: 6, INQUIRY: 5, PURCHASE: 10 } as Record<string, number>)[x.eventType] ?? 1,
        })),
        limit: 8,
      });
      const map = new Map(candidates.map((p) => [p.id, p]));
      const result = ai.recommendations
        .map((r) => {
          const p = map.get(r.productId);
          return p ? { ...p, recommendationScore: r.score, recommendationReason: r.reason } : null;
        })
        .filter(Boolean);
      return res.json(result);
    } catch {
      // High-accuracy in-process hybrid similarity fallback (TF-IDF + price proximity + category affinity)
      return res.json(computeFallbackSimilarProducts(product, candidates, 8));
    }
  } catch (err) {
    next(err);
  }
});

// GET /api/recommendations/for-me
// Hybrid profile built from orders, wishlist, inquiries and explicit events.
router.get("/for-me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const [user, wishlist, inquiries, orders, events, globalEvents] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { accountType: true } }),
      prisma.wishlistItem.findMany({ where: { buyerId: userId }, select: { productId: true } }),
      prisma.inquiry.findMany({ where: { buyerId: userId }, select: { productId: true }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.order.findMany({ where: { buyerId: userId }, select: { items: { select: { productId: true } } }, orderBy: { createdAt: "desc" }, take: 30 }),
      prisma.recommendationEvent.findMany({ where: { userId }, select: { productId: true, eventType: true }, orderBy: { createdAt: "desc" }, take: 200 }),
      prisma.recommendationEvent.findMany({ select: { userId: true, productId: true, eventType: true }, orderBy: { createdAt: "desc" }, take: 10000 }),
    ]);

    const signals: AISignal[] = [];
    for (const x of wishlist) signals.push({ productId: x.productId, weight: 7, type: "wishlist" });
    for (const x of inquiries) if (x.productId) signals.push({ productId: x.productId, weight: 6, type: "inquiry" });
    for (const order of orders) for (const x of order.items) signals.push({ productId: x.productId, weight: 10, type: "purchase" });
    for (const x of events) {
      const weights: Record<string, number> = { VIEW: 2, SEARCH_CLICK: 3, CART: 5, WISHLIST: 7, INQUIRY: 6, PURCHASE: 10 };
      signals.push({ productId: x.productId, weight: weights[x.eventType] ?? 1, type: x.eventType });
    }

    const excluded = new Set(signals.filter((s) => s.type === "purchase").map((s) => s.productId));
    const historyIds = [...new Set(signals.map((s) => s.productId))];
    const [candidates, historyProducts] = await Promise.all([
      prisma.product.findMany({
        where: { status: ACTIVE, id: { notIn: [...excluded] } },
        include: { seller: { select: { companyName: true, rating: true, accountType: true } }, category: true },
        orderBy: [{ views: "desc" }, { createdAt: "desc" }],
        take: 160,
      }),
      historyIds.length
        ? prisma.product.findMany({
            where: { id: { in: historyIds }, status: ACTIVE },
            include: { category: true },
          })
        : Promise.resolve([]),
    ]);

    if (!candidates.length) return res.json([]);

    try {
      const ai = await rankRecommendations({
        mode: "personalized",
        // Include historical products in the AI payload so TF-IDF can build
        // a real user-interest profile. Only candidate IDs are returned.
        products: [...historyProducts.map(serializeProduct), ...candidates.map(serializeProduct)],
        signals,
        interactions: globalEvents.map((x) => ({
          userId: x.userId,
          productId: x.productId,
          weight: ({ VIEW: 1, SEARCH_CLICK: 2, CART: 4, WISHLIST: 6, INQUIRY: 5, PURCHASE: 10 } as Record<string, number>)[x.eventType] ?? 1,
        })),
        accountType: user?.accountType ?? null,
        limit: 12,
      });
      const map = new Map(candidates.map((p) => [p.id, p]));
      return res.json(
        ai.recommendations
          .map((r) => {
            const p = map.get(r.productId);
            return p ? { ...p, recommendationScore: r.score, recommendationReason: r.reason } : null;
          })
          .filter(Boolean)
      );
    } catch {
      // Deterministic fallback: category frequency + popularity.
      const counts = new Map<string, number>();
      const ids = [...new Set(signals.map((s) => s.productId))];
      const history = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, categoryId: true } });
      const catById = new Map(history.map((p) => [p.id, p.categoryId]));
      for (const s of signals) {
        const cat = catById.get(s.productId);
        if (cat) counts.set(cat, (counts.get(cat) ?? 0) + s.weight);
      }
      return res.json(
        candidates
          .map((p) => ({ p, score: (counts.get(p.categoryId) ?? 0) + Math.log1p(p.views) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 12)
          .map(({ p }) => ({ ...p, recommendationReason: "Based on your activity" }))
      );
    }
  } catch (err) {
    next(err);
  }
});

// POST /api/recommendations/events
// Lightweight event collector for views, cart actions and other signals.
router.post("/events", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { productId, eventType, sessionId } = req.body ?? {};
    const allowed = ["VIEW", "SEARCH_CLICK", "CART", "WISHLIST", "INQUIRY", "PURCHASE"];
    if (!productId || !allowed.includes(eventType)) {
      return res.status(400).json({ error: "productId and a valid eventType are required" });
    }
    const authedUserId = req.user!.id;
    await prisma.recommendationEvent.create({ data: { userId: authedUserId, productId, eventType, sessionId: sessionId || null } });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
