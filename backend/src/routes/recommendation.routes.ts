import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";

const router = Router();

// Cold-start strategy: same category, active listings, excluding itself.
// No external ML service needed to be useful at MVP scale. Swap-out point:
// once there's enough traffic, replace the body of this handler with a call
// to a real recsys without touching any other route.
router.get("/related/:productId", async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const related = await prisma.product.findMany({
      where: { id: { not: product.id }, categoryId: product.categoryId, status: "ACTIVE" },
      include: { seller: { select: { companyName: true, rating: true } } },
      orderBy: { createdAt: "desc" },
      take: 8,
    });
    res.json(related);
  } catch (err) {
    next(err);
  }
});

// Personalized for logged-in buyers: rank categories by the buyer's own
// wishlist + inquiry history, then surface active products in those
// categories. Falls back to newest listings if the buyer has no history yet.
router.get("/for-me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const [wishlist, inquiries] = await Promise.all([
      prisma.wishlistItem.findMany({ where: { buyerId: req.user!.id }, include: { product: true } }),
      prisma.inquiry.findMany({ where: { buyerId: req.user!.id }, include: { product: true } }),
    ]);

    const categoryCounts = new Map<string, number>();
    for (const item of wishlist) {
      if (item.product) categoryCounts.set(item.product.categoryId, (categoryCounts.get(item.product.categoryId) ?? 0) + 1);
    }
    for (const inquiry of inquiries) {
      if (inquiry.product) categoryCounts.set(inquiry.product.categoryId, (categoryCounts.get(inquiry.product.categoryId) ?? 0) + 1);
    }

    const topCategoryIds = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, 3);

    const products = await prisma.product.findMany({
      where: topCategoryIds.length
        ? { categoryId: { in: topCategoryIds }, status: "ACTIVE" }
        : { status: "ACTIVE" },
      include: { seller: { select: { companyName: true, rating: true } }, category: true },
      orderBy: { createdAt: "desc" },
      take: 12,
    });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

export default router;
