import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth, requireRole } from "../middleware/auth";
import { aiSearch } from "../lib/aiSearchClient";
import { withGatedWhatsapp } from "../utils/sellerVisibility";
import { expandMultilingualQuery, findFuzzySuggestion, recordSearchHistory } from "../utils/searchHelpers";

const router = Router();

const searchSchema = z.object({
  q: z.string().trim().min(1).max(500),
  city: z.string().trim().max(100).optional(),
  mode: z.enum(["B2B", "B2C"]).optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  minMoq: z.coerce.number().int().positive().optional(),
  maxMoq: z.coerce.number().int().positive().optional(),
  inStock: z.coerce.boolean().optional(),
  serviceRegion: z.string().trim().max(80).optional(),
  specKey: z.string().trim().max(80).optional(),
  specVal: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

const eventSchema = z.object({
  type: z.enum(["SEARCH", "SEARCH_CLICK", "VIEW", "WISHLIST", "CART", "INQUIRY", "PURCHASE"]),
  query: z.string().max(500).optional(),
  productId: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
});

async function fallbackSearch(input: z.infer<typeof searchSchema>, queryOverride?: string) {
  const effectiveQ = queryOverride ?? input.q;
  const tokens = effectiveQ
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const where: any = {
    status: "ACTIVE",
    ...(input.mode ? { seller: { accountType: input.mode } } : {}),
    ...(input.city && input.city !== "All India" ? { seller: { city: { equals: input.city, mode: "insensitive" } } } : {}),
    ...(input.minRating !== undefined ? { seller: { rating: { gte: input.minRating } } } : {}),
    ...(input.minMoq !== undefined || input.maxMoq !== undefined
      ? { moq: { ...(input.minMoq !== undefined ? { gte: input.minMoq } : {}), ...(input.maxMoq !== undefined ? { lte: input.maxMoq } : {}) } }
      : {}),
    ...(input.inStock ? { OR: [{ stock: { gt: 0 } }, { variants: { some: { stock: { gt: 0 } } } }, { seller: { accountType: "B2B" } }] } : {}),
    ...(input.serviceRegion
      ? {
          seller: {
            OR: [
              { serviceRegions: { has: input.serviceRegion } },
              { state: { equals: input.serviceRegion, mode: "insensitive" } },
              { city: { equals: input.serviceRegion, mode: "insensitive" } },
            ],
          },
        }
      : {}),
    AND: [
      ...(input.minPrice !== undefined ? [{ OR: [{ priceMax: { gte: input.minPrice } }, { priceFixed: { gte: input.minPrice } }] }] : []),
      ...(input.maxPrice !== undefined ? [{ OR: [{ priceMin: { lte: input.maxPrice } }, { priceFixed: { lte: input.maxPrice } }] }] : []),
      {
        OR: [
          { name: { contains: effectiveQ, mode: "insensitive" } },
          { description: { contains: effectiveQ, mode: "insensitive" } },
          { brand: { contains: effectiveQ, mode: "insensitive" } },
          { category: { name: { contains: effectiveQ, mode: "insensitive" } } },
          ...tokens.slice(0, 4).flatMap((tok) => [
            { name: { contains: tok, mode: "insensitive" } },
            { category: { name: { contains: tok, mode: "insensitive" } } },
          ]),
        ],
      },
    ],
  };

  let results = await prisma.product.findMany({
    where,
    include: { category: true, seller: true, variants: true },
    orderBy: [{ views: "desc" }, { createdAt: "desc" }],
    take: input.limit,
  });

  if (input.specKey && input.specVal) {
    const kLower = input.specKey.toLowerCase();
    const vLower = input.specVal.toLowerCase();
    results = results.filter((p) => {
      if (!p.specs || typeof p.specs !== "object" || Array.isArray(p.specs)) return false;
      return Object.entries(p.specs as Record<string, unknown>).some(
        ([k, v]) => k.toLowerCase().includes(kLower) && String(v).toLowerCase().includes(vLower)
      );
    });
  }
  return results;
}

router.post("/search", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const input = searchSchema.parse(req.body);
    const userId = req.user?.id;
    const { normalized, translatedTerms } = expandMultilingualQuery(input.q);
    // DB SearchSynonym expansion alongside static glossary
    const dbSynonymRow = await prisma.searchSynonym.findFirst({
      where: {
        isActive: true,
        OR: [
          { term: { equals: normalized, mode: "insensitive" } },
          { synonyms: { has: normalized } },
        ],
      },
    });
    const synonymExpanded =
      dbSynonymRow && dbSynonymRow.synonyms.length > 0 && !normalized.includes(dbSynonymRow.synonyms[0].toLowerCase())
        ? `${normalized} ${dbSynonymRow.synonyms[0]}`
        : normalized;
    const effectiveInput = synonymExpanded !== input.q.toLowerCase() ? { ...input, q: synonymExpanded } : input;

    try {
      const result = await aiSearch<{ ids: string[]; scores: Record<string, number>; intent: any; explanation: string[] }>("/search", {
        ...effectiveInput,
        userId,
      });
      const products = result.ids.length
        ? await prisma.product.findMany({
            where: {
              id: { in: result.ids },
              status: "ACTIVE",
              ...(input.minMoq !== undefined || input.maxMoq !== undefined
                ? {
                    moq: {
                      ...(input.minMoq !== undefined ? { gte: input.minMoq } : {}),
                      ...(input.maxMoq !== undefined ? { lte: input.maxMoq } : {}),
                    },
                  }
                : {}),
              ...(input.inStock
                ? { OR: [{ stock: { gt: 0 } }, { variants: { some: { stock: { gt: 0 } } } }, { seller: { accountType: "B2B" } }] }
                : {}),
              ...(input.serviceRegion
                ? {
                    seller: {
                      OR: [
                        { serviceRegions: { has: input.serviceRegion } },
                        { state: { equals: input.serviceRegion, mode: "insensitive" } },
                        { city: { equals: input.serviceRegion, mode: "insensitive" } },
                      ],
                    },
                  }
                : {}),
            },
            include: { category: true, seller: true, variants: true },
          })
        : [];
      const byId = new Map(products.map((p) => [p.id, p]));
      let ordered = result.ids.flatMap((id) => {
        const p = byId.get(id);
        if (!p) return [];
        return [{ ...p, aiMatchScore: result.scores[id] ?? 0, seller: withGatedWhatsapp(p.seller) }];
      });
      if (input.specKey && input.specVal) {
        const kLower = input.specKey.toLowerCase();
        const vLower = input.specVal.toLowerCase();
        ordered = ordered.filter((p) => {
          if (!p.specs || typeof p.specs !== "object" || Array.isArray(p.specs)) return false;
          return Object.entries(p.specs as Record<string, unknown>).some(
            ([k, v]) => k.toLowerCase().includes(kLower) && String(v).toLowerCase().includes(vLower)
          );
        });
      }
      await recordSearchHistory({ userId, query: input.q, mode: input.mode, resultsCount: ordered.length });
      return res.json({
        products: ordered,
        intent: { ...(result.intent || {}), translatedTerms },
        explanation: result.explanation,
        ai: true,
      });
    } catch {
      let products = await fallbackSearch(effectiveInput);
      let suggestedQuery: string | null = null;
      const fuzzy = await findFuzzySuggestion(effectiveInput.q);
      if (products.length === 0 && fuzzy.suggestedQuery) {
        suggestedQuery = fuzzy.suggestedQuery;
        products = await fallbackSearch(effectiveInput, fuzzy.suggestedQuery);
      }
      await recordSearchHistory({ userId, query: input.q, mode: input.mode, resultsCount: products.length });
      return res.json({
        products: products.map((p) => ({ ...p, aiMatchScore: 0, seller: withGatedWhatsapp(p.seller) })),
        intent: {
          rawQuery: input.q,
          normalizedQuery: effectiveInput.q,
          translatedTerms,
          suggestedQuery,
          detectedCategory: fuzzy.detectedCategory,
        },
        explanation: [
          ...(translatedTerms.length > 0 ? [`Translated terms: ${translatedTerms.join(", ")}`] : []),
          ...(suggestedQuery ? [`Showing typo-corrected results for "${suggestedQuery}"`] : []),
          "Matched active catalog using keyword, category & specification ranking.",
        ],
        ai: false,
      });
    }
  } catch (err) {
    next(err);
  }
});

router.post("/parse-requirement", async (req, res, next) => {
  try {
    const q = z.object({ text: z.string().trim().min(3).max(2000) }).parse(req.body).text;
    try {
      const result = await aiSearch<any>("/parse-requirement", { text: q });
      return res.json(result);
    } catch {
      const qtyMatch = q.match(/(\d[\d,]*)\s*(pcs|units|kg|tons?|mt|sets?|nos?)/i);
      const budgetMatch = q.match(/(?:rs\.?|inr|₹)\s*([\d,]+)/i);
      const fuzzy = await findFuzzySuggestion(q);
      return res.json({
        fallback: true,
        parsed: {
          productQuery: q.slice(0, 120),
          quantity: qtyMatch ? qtyMatch[0] : null,
          budget: budgetMatch ? Number(budgetMatch[1].replace(/,/g, "")) : null,
          category: fuzzy.detectedCategory?.name ?? null,
        },
      });
    }
  } catch (err) {
    next(err);
  }
});

router.post("/match-suppliers", async (req, res, next) => {
  try {
    const payload = z.object({
      requirement: z.record(z.unknown()),
      city: z.string().optional(),
      limit: z.number().int().min(1).max(30).default(12),
    }).parse(req.body);
    try {
      const result = await aiSearch<any>("/match-suppliers", payload);
      const sellerIds = (result.sellers || []).map((x: any) => x.sellerId);
      const sellers = sellerIds.length
        ? await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds }, status: "APPROVED" } })
        : [];
      const byId = new Map(sellers.map((s) => [s.id, s]));
      return res.json({
        ...result,
        sellers: (result.sellers || []).flatMap((x: any) => {
          const seller = byId.get(x.sellerId);
          return seller ? [{ ...x, seller: withGatedWhatsapp(seller) }] : [];
        }),
      });
    } catch {
      const qText = String(payload.requirement.productQuery || payload.requirement.description || "");
      const matched = await prisma.sellerProfile.findMany({
        where: {
          status: "APPROVED",
          ...(payload.city ? { city: { equals: payload.city, mode: "insensitive" } } : {}),
          ...(qText
            ? {
                OR: [
                  { companyName: { contains: qText.slice(0, 40), mode: "insensitive" } },
                  { products: { some: { status: "ACTIVE", name: { contains: qText.split(" ")[0] || "", mode: "insensitive" } } } },
                ],
              }
            : {}),
        },
        orderBy: [{ verificationStatus: "desc" }, { rating: "desc" }],
        take: payload.limit,
      });
      return res.json({
        fallback: true,
        sellers: matched.map((s) => ({
          sellerId: s.id,
          score: s.verificationStatus === "VERIFIED" ? 0.85 : 0.65,
          reasons: [
            ...(s.verificationStatus === "VERIFIED" ? ["Verified Business Profile"] : []),
            ...(s.city ? [`Located in ${s.city}`] : []),
            `Rating ${s.rating.toFixed(1)}★`,
          ],
          seller: withGatedWhatsapp(s),
        })),
      });
    }
  } catch (err) {
    next(err);
  }
});

router.post("/events", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const event = eventSchema.parse(req.body);
    await prisma.aiInteractionEvent.create({
      data: {
        userId: req.user?.id ?? null,
        type: event.type,
        query: event.query,
        productId: event.productId,
        metadata: event.metadata as any,
      },
    });
    res.status(201).json({ ok: true, anonymous: !req.user });
  } catch (err) {
    next(err);
  }
});

router.post("/reindex", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    try {
      const result = await aiSearch<any>("/reindex", {});
      res.json(result);
    } catch (err: any) {
      res.status(503).json({
        ok: false,
        status: "ai_search_offline",
        error: "AI Search microservice is temporarily unavailable",
        ...(process.env.NODE_ENV !== "production" ? { details: err?.message } : {}),
      });
    }
  } catch (err) {
    next(err);
  }
});

export default router;
