import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

const reviewSchema = z.object({
  sellerId: z.string(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().min(3).max(1000).optional(),
});

// Buyer leaves a review for a seller. Recomputes the seller's aggregate rating.
router.post("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = reviewSchema.parse(req.body);

    const review = await prisma.review.create({
      data: { ...data, buyerId: req.user!.id },
    });

    const agg = await prisma.review.aggregate({
      where: { sellerId: data.sellerId },
      _avg: { rating: true },
    });
    await prisma.sellerProfile.update({
      where: { id: data.sellerId },
      data: { rating: Math.round((agg._avg.rating ?? 0) * 10) / 10 },
    });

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
    res.json(reviews);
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
