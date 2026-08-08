import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

router.get("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const items = await prisma.wishlistItem.findMany({
      where: { buyerId: req.user!.id },
      include: { product: { include: { seller: true, category: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
});

router.post("/:productId", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const item = await prisma.wishlistItem.upsert({
      where: { buyerId_productId: { buyerId: req.user!.id, productId: req.params.productId } },
      create: { buyerId: req.user!.id, productId: req.params.productId },
      update: {},
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

router.delete("/:productId", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    await prisma.wishlistItem.deleteMany({
      where: { buyerId: req.user!.id, productId: req.params.productId },
    });
    res.json({ removed: true });
  } catch (err) {
    next(err);
  }
});

export default router;
