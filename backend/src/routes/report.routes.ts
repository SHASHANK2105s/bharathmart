import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";

const router = Router();

const reportSchema = z.object({
  targetType: z.enum(["PRODUCT", "SELLER"]),
  targetId: z.string(),
  reason: z.string().min(5).max(1000),
});

// Any authenticated user (buyer or seller) can flag a listing or a storefront.
router.post("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { targetType, targetId, reason } = reportSchema.parse(req.body);

    if (targetType === "PRODUCT") {
      const product = await prisma.product.findUnique({ where: { id: targetId } });
      if (!product) return res.status(404).json({ error: "Product not found" });
    } else {
      const seller = await prisma.sellerProfile.findUnique({ where: { id: targetId } });
      if (!seller) return res.status(404).json({ error: "Seller not found" });
    }

    const report = await prisma.report.create({
      data: {
        reporterId: req.user!.id,
        targetType,
        reason,
        productId: targetType === "PRODUCT" ? targetId : undefined,
        sellerId: targetType === "SELLER" ? targetId : undefined,
      },
    });
    res.status(201).json(report);
  } catch (err) {
    next(err);
  }
});

export default router;
