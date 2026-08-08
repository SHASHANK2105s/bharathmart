import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// Public search/listing with filters: keyword, category, price range, location.
// Only ACTIVE products are shown to buyers (moderation queue keeps others hidden).
router.get("/", async (req, res, next) => {
  try {
    const { q, category, minPrice, maxPrice, city, sellerId } = req.query as Record<string, string | undefined>;

    const products = await prisma.product.findMany({
      where: {
        status: sellerId ? undefined : "ACTIVE", // seller viewing own catalog can see all statuses via /mine
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }] } : {}),
        ...(category ? { category: { slug: category } } : {}),
        ...(minPrice ? { priceMax: { gte: Number(minPrice) } } : {}),
        ...(maxPrice ? { priceMin: { lte: Number(maxPrice) } } : {}),
        ...(city ? { seller: { city: { equals: city, mode: "insensitive" } } } : {}),
        ...(sellerId ? { sellerId } : {}),
      },
      include: { category: true, seller: true },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

// Seller: view own catalog including pending/draft/rejected
router.get("/mine", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const products = await prisma.product.findMany({
      where: { sellerId: sellerProfile.id },
      include: { category: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { category: true, seller: true },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    prisma.product.update({ where: { id: product.id }, data: { views: { increment: 1 } } }).catch(() => undefined);
    res.json(product);
  } catch (err) {
    next(err);
  }
});

const productSchema = z.object({
  name: z.string().min(3),
  description: z.string().min(10),
  categoryId: z.string(),
  priceMin: z.number().optional(),
  priceMax: z.number().optional(),
  moq: z.number().int().optional(),
  images: z.array(z.string()).default([]),
  specs: z.record(z.string()).optional(),
  catalogPdfUrl: z.string().optional(),
});

router.post("/", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = productSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    // New listings enter moderation queue (status PENDING) per admin approval flow.
    const product = await prisma.product.create({
      data: { ...data, sellerId: sellerProfile.id, status: "PENDING" },
    });
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.put("/:id", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = productSchema.partial().parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product || product.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your product" });
    }
    const updated = await prisma.product.update({
      where: { id: req.params.id },
      data: { ...data, status: "PENDING" }, // edits go back through moderation
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product || product.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your product" });
    }
    await prisma.product.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
