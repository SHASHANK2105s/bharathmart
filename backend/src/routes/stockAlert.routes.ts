import { z } from "zod";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

// "Notify me when back in stock" and Price-Drop Alert opt-in/opt-out (Phase 6+).
const router = Router();

router.use(requireAuth, requireRole("BUYER"));

router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const alerts = await prisma.stockAlert.findMany({
      where: { userId: req.user!.id },
      include: { product: { select: { id: true, name: true, images: true, stock: true, priceFixed: true, priceMin: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(alerts);
  } catch (err) {
    next(err);
  }
});

// Price-drop target opt-in (must sit before /:productId catch-all routes)
router.post("/price-drop/:productId", async (req: AuthedRequest, res, next) => {
  try {
    const body = z.object({ targetPrice: z.coerce.number().positive().optional() }).parse(req.body || {});
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const currentPrice = product.priceFixed ?? product.priceMin ?? 0;
    const effectiveTarget = body.targetPrice ?? (currentPrice > 0 ? Math.round(currentPrice * 0.9 * 100) / 100 : 1);

    const alert = await prisma.stockAlert.upsert({
      where: { userId_productId: { userId: req.user!.id, productId: req.params.productId } },
      update: { priceDropTarget: effectiveTarget, priceDropNotifiedAt: null },
      create: {
        userId: req.user!.id,
        productId: req.params.productId,
        priceDropTarget: effectiveTarget,
      },
    });
    res.status(201).json(alert);
  } catch (err) {
    next(err);
  }
});

router.delete("/price-drop/:productId", async (req: AuthedRequest, res, next) => {
  try {
    await prisma.stockAlert.updateMany({
      where: { userId: req.user!.id, productId: req.params.productId },
      data: { priceDropTarget: null, priceDropNotifiedAt: null },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Upserts rather than erroring on a duplicate — opting in again after
// already being notified once (notifiedAt set) is exactly "please tell me
// again next time", so this also clears notifiedAt back to null.
router.post("/:productId", async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const alert = await prisma.stockAlert.upsert({
      where: { userId_productId: { userId: req.user!.id, productId: req.params.productId } },
      update: { notifiedAt: null },
      create: { userId: req.user!.id, productId: req.params.productId },
    });
    res.status(201).json(alert);
  } catch (err) {
    next(err);
  }
});

router.delete("/:productId", async (req: AuthedRequest, res, next) => {
  try {
    await prisma.stockAlert.deleteMany({ where: { userId: req.user!.id, productId: req.params.productId } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;

