import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { bumpCacheVersion } from "../lib/redis";

const router = Router();

const reviewSchema = z
  .object({
    sellerId: z.string(),
    productId: z.string().optional(),
    rating: z.number().int().min(1).max(5).optional(),
    criteriaRatings: z.record(z.string().min(1).max(60), z.number().int().min(1).max(5)).optional(),
    comment: z.string().min(3).max(1000).optional(),
    images: z.array(z.string()).default([]),
    // Phase 5: photo/video reviews — URLs come back from POST
    // /uploads/review-media, uploaded (and content-verified) beforehand.
    videos: z.array(z.string()).default([]),
  })
  .refine(
    (d) =>
      d.rating !== undefined ||
      (d.criteriaRatings !== undefined && Object.keys(d.criteriaRatings).length > 0),
    { message: "Please provide an overall rating or multi-criteria ratings." }
  );

function computeCriteriaAverages(
  reviews: Array<{ criteriaRatings?: unknown }>
): Record<string, { average: number; count: number }> {
  const sums = new Map<string, { total: number; count: number }>();
  for (const r of reviews) {
    if (!r.criteriaRatings || typeof r.criteriaRatings !== "object" || Array.isArray(r.criteriaRatings)) continue;
    for (const [key, rawVal] of Object.entries(r.criteriaRatings as Record<string, unknown>)) {
      const val = Number(rawVal);
      if (!Number.isFinite(val) || val < 1 || val > 5) continue;
      const cur = sums.get(key) || { total: 0, count: 0 };
      cur.total += val;
      cur.count += 1;
      sums.set(key, cur);
    }
  }
  const out: Record<string, { average: number; count: number }> = {};
  for (const [k, v] of sums.entries()) {
    out[k] = { average: Math.round((v.total / v.count) * 10) / 10, count: v.count };
  }
  return out;
}

// Orders that count as "this buyer actually bought this product" for the
// Verified Purchase badge — everything except a fully CANCELLED order.
// Deliberately inclusive of PLACED/CONFIRMED/SHIPPED (not just DELIVERED):
// Amazon itself marks a review "Verified Purchase" as soon as the order is
// confirmed, not just once it arrives, and a buyer reviewing mid-transit
// ("fast shipping, packaging was great") is a legitimate, common case.
// RETURNED/REFUNDED orders still count too — the purchase genuinely
// happened even if the buyer later sent it back.
const VERIFIED_PURCHASE_STATUSES = ["PLACED", "CONFIRMED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "RETURN_REQUESTED", "RETURNED", "REFUNDED"] as const;

// Computed on read (never stored) so it's always accurate against the
// buyer's current order history, and so a review written before this
// feature existed still gets the badge retroactively. Takes a batch of
// (buyerId, productId) pairs and returns the subset that has a qualifying
// order, so a review list only needs one extra query, not one per review.
async function verifiedPurchaseSet(pairs: { buyerId: string; productId: string }[]): Promise<Set<string>> {
  const productIds = Array.from(new Set(pairs.map((p) => p.productId)));
  const buyerIds = Array.from(new Set(pairs.map((p) => p.buyerId)));
  if (productIds.length === 0 || buyerIds.length === 0) return new Set();

  const items = await prisma.orderItem.findMany({
    where: {
      productId: { in: productIds },
      order: { buyerId: { in: buyerIds }, status: { in: [...VERIFIED_PURCHASE_STATUSES] } },
    },
    select: { productId: true, order: { select: { buyerId: true } } },
  });

  const purchased = new Set(items.map((i) => `${i.order.buyerId}:${i.productId}`));
  const result = new Set<string>();
  for (const p of pairs) {
    const key = `${p.buyerId}:${p.productId}`;
    if (purchased.has(key)) result.add(key);
  }
  return result;
}

// Buyer leaves a review for a seller. Recomputes the seller's aggregate rating.
router.post("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = reviewSchema.parse(req.body);
    const criteriaEntries = data.criteriaRatings ? Object.values(data.criteriaRatings) : [];
    const computedRating =
      data.rating ??
      Math.max(1, Math.min(5, Math.round(criteriaEntries.reduce((s, n) => s + n, 0) / Math.max(1, criteriaEntries.length))));

    const review = await prisma.review.create({
      data: {
        sellerId: data.sellerId,
        productId: data.productId,
        rating: computedRating,
        criteriaRatings: data.criteriaRatings ?? undefined,
        comment: data.comment,
        images: data.images,
        videos: data.videos,
        buyerId: req.user!.id,
      },
    });

    const agg = await prisma.review.aggregate({
      where: { sellerId: data.sellerId },
      _avg: { rating: true },
    });
    await prisma.sellerProfile.update({
      where: { id: data.sellerId },
      data: { rating: Math.round((agg._avg.rating ?? 0) * 10) / 10 },
    });
    await bumpCacheVersion("products:list");

    res.status(201).json(review);
  } catch (err) {
    next(err);
  }
});

// Public: all reviews for a seller, most recent first (also embedded in GET /sellers/:id).
router.get("/seller/:sellerId", async (req, res, next) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { sellerId: req.params.sellerId },
      include: { buyer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });
    // Seller-level reviews aren't always tied to a specific product
    // (productId is nullable), so only the ones that are can carry a
    // Verified Purchase badge.
    const withProduct = reviews.filter((r): r is typeof r & { productId: string } => !!r.productId);
    const verified = await verifiedPurchaseSet(withProduct.map((r) => ({ buyerId: r.buyerId, productId: r.productId })));
    const withBadge = reviews.map((r) => ({
      ...r,
      verifiedPurchase: r.productId ? verified.has(`${r.buyerId}:${r.productId}`) : false,
    }));
    res.json(withBadge);
  } catch (err) {
    next(err);
  }
});

// Public: lightweight rating average + count for a batch of products in one
// call — powers the star-rating row on product cards in listing grids
// without firing one /reviews/product/:id request per card.
// GET /api/reviews/summary?productIds=a,b,c
router.get("/summary", async (req, res, next) => {
  try {
    const raw = (req.query.productIds as string | undefined) ?? "";
    const productIds = Array.from(new Set(raw.split(",").map((id) => id.trim()).filter(Boolean))).slice(0, 200);
    if (productIds.length === 0) return res.json({});

    const grouped = await prisma.review.groupBy({
      by: ["productId"],
      where: { productId: { in: productIds } },
      _avg: { rating: true },
      _count: { rating: true },
    });

    const summary: Record<string, { average: number; count: number }> = {};
    for (const id of productIds) summary[id] = { average: 0, count: 0 };
    for (const row of grouped) {
      if (!row.productId) continue;
      summary[row.productId] = {
        average: Math.round((row._avg.rating ?? 0) * 10) / 10,
        count: row._count.rating,
      };
    }
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

// Public: reviews for a single product, plus a rating breakdown histogram —
// powers the Amazon-style review section on the product detail page.
router.get("/product/:productId", async (req, res, next) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { productId: req.params.productId },
      include: { buyer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });
    const verified = await verifiedPurchaseSet(
      reviews.map((r) => ({ buyerId: r.buyerId, productId: req.params.productId }))
    );
    const reviewsWithBadge = reviews.map((r) => ({
      ...r,
      verifiedPurchase: verified.has(`${r.buyerId}:${req.params.productId}`),
    }));
    const breakdown = [1, 2, 3, 4, 5].map((star) => ({
      star,
      count: reviews.filter((r: { rating: number }) => r.rating === star).length,
    }));
    const average = reviews.length
      ? reviews.reduce((sum: number, r: { rating: number }) => sum + r.rating, 0) / reviews.length
      : 0;
    const criteriaAverages = computeCriteriaAverages(reviews);
    res.json({
      reviews: reviewsWithBadge,
      average: Math.round(average * 10) / 10,
      count: reviews.length,
      breakdown,
      criteriaAverages,
    });
  } catch (err) {
    next(err);
  }
});

const replySchema = z.object({ reply: z.string().min(1).max(1000) });

// Seller replies publicly to a review left on their storefront.
router.patch("/:id/reply", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { reply } = replySchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const review = await prisma.review.findUnique({ where: { id: req.params.id } });
    if (!review || review.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your review to reply to" });
    }
    const updated = await prisma.review.update({
      where: { id: req.params.id },
      data: { sellerReply: reply, repliedAt: new Date() },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
