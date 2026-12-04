import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { aiSearch } from "../lib/aiSearchClient";
import { withGatedWhatsapp } from "../utils/sellerVisibility";

const router = Router();

const searchSchema = z.object({
  q: z.string().trim().min(1).max(500),
  city: z.string().trim().max(100).optional(),
  mode: z.enum(["B2B", "B2C"]).optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

const eventSchema = z.object({
  type: z.enum(["SEARCH", "SEARCH_CLICK", "VIEW", "WISHLIST", "CART", "INQUIRY", "PURCHASE"]),
  query: z.string().max(500).optional(),
  productId: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
});

async function fallbackSearch(input: z.infer<typeof searchSchema>) {
  const where: any = {
    status: "ACTIVE",
    ...(input.mode ? { seller: { accountType: input.mode } } : {}),
    ...(input.city && input.city !== "All India" ? { seller: { city: { equals: input.city, mode: "insensitive" } } } : {}),
    ...(input.minRating !== undefined ? { seller: { rating: { gte: input.minRating } } } : {}),
    AND: [
      ...(input.minPrice !== undefined ? [{ OR: [{ priceMax: { gte: input.minPrice } }, { priceFixed: { gte: input.minPrice } }] }] : []),
      ...(input.maxPrice !== undefined ? [{ OR: [{ priceMin: { lte: input.maxPrice } }, { priceFixed: { lte: input.maxPrice } }] }] : []),
      { OR: [
        { name: { contains: input.q, mode: "insensitive" } },
        { description: { contains: input.q, mode: "insensitive" } },
        { category: { name: { contains: input.q, mode: "insensitive" } } },
      ] },
    ],
  };

  return prisma.product.findMany({
    where,
    include: { category: true, seller: true },
    orderBy: [{ views: "desc" }, { createdAt: "desc" }],
    take: input.limit,
  });
}

router.post("/search", async (req, res, next) => {
  try {
    const input = searchSchema.parse(req.body);
    const userId = (req as AuthedRequest).user?.id;

    try {
      const result = await aiSearch<{ ids: string[]; scores: Record<string, number>; intent: any; explanation: string[] }>("/search", {
        ...input,
        userId,
      });
      const products = result.ids.length
        ? await prisma.product.findMany({
            where: { id: { in: result.ids }, status: "ACTIVE" },
            include: { category: true, seller: true },
          })
        : [];
      const byId = new Map(products.map((p) => [p.id, p]));
      const ordered = result.ids.flatMap((id) => {
        const p = byId.get(id);
        if (!p) return [];
        return [{ ...p, aiMatchScore: result.scores[id] ?? 0, seller: withGatedWhatsapp(p.seller) }];
      });
      return res.json({ products: ordered, intent: result.intent, explanation: result.explanation, ai: true });
    } catch {
      const products = await fallbackSearch(input);
      return res.json({
        products: products.map((p) => ({ ...p, aiMatchScore: 0, seller: withGatedWhatsapp(p.seller) })),
        intent: { rawQuery: input.q },
        explanation: ["Showing marketplace results while AI search is unavailable."],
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
    const result = await aiSearch<any>("/parse-requirement", { text: q });
    res.json(result);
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
    const result = await aiSearch<any>("/match-suppliers", payload);
    const sellerIds = (result.sellers || []).map((x: any) => x.sellerId);
    const sellers = sellerIds.length
      ? await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds }, status: "APPROVED" } })
      : [];
    const byId = new Map(sellers.map((s) => [s.id, s]));
    res.json({
      ...result,
      sellers: (result.sellers || []).flatMap((x: any) => {
        const seller = byId.get(x.sellerId);
        return seller ? [{ ...x, seller: withGatedWhatsapp(seller) }] : [];
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/events", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const event = eventSchema.parse(req.body);
    await prisma.aiInteractionEvent.create({
      data: {
        userId: req.user!.id,
        type: event.type,
        query: event.query,
        productId: event.productId,
        metadata: event.metadata as any,
      },
    });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post("/reindex", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const result = await aiSearch<any>("/reindex", {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
