import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole } from "../middleware/auth";
import { cacheGet, cacheSet, cacheInvalidate } from "../lib/redis";

const router = Router();
const PROMO_BANNERS_CACHE_KEY = "promo:banners:active";

// Public: active banners in display order — used by PromoBanner slots on Home.tsx.
router.get("/", async (_req, res, next) => {
  try {
    const cached = await cacheGet<any[]>(PROMO_BANNERS_CACHE_KEY);
    if (cached) {
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      return res.json(cached);
    }
    const banners = await prisma.promoBanner.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
    });
    await cacheSet(PROMO_BANNERS_CACHE_KEY, banners, 120);
    res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.json(banners);
  } catch (err) {
    next(err);
  }
});

// Admin / Marketing Manager: full list including inactive ones, for the management tab.
router.get("/all", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (_req, res, next) => {
  try {
    const banners = await prisma.promoBanner.findMany({ orderBy: { sortOrder: "asc" } });
    res.json(banners);
  } catch (err) {
    next(err);
  }
});

const bannerSchema = z.object({
  title: z.string().min(2),
  subtitle: z.string().optional(),
  ctaText: z.string().optional(),
  ctaLink: z.string().optional(),
  imageUrl: z.string().optional(),
  badges: z.array(z.string()).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

router.post("/", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req, res, next) => {
  try {
    const data = bannerSchema.parse(req.body);
    const banner = await prisma.promoBanner.create({ data });
    res.status(201).json(banner);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req, res, next) => {
  try {
    const data = bannerSchema.partial().parse(req.body);
    const banner = await prisma.promoBanner.update({ where: { id: req.params.id }, data });
    res.json(banner);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req, res, next) => {
  try {
    await prisma.promoBanner.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
