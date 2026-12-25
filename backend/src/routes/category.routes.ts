import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole } from "../middleware/auth";
import { cacheGet, cacheSet, cacheInvalidate } from "../lib/redis";

const router = Router();
const TREE_CACHE_KEY = "categories:tree";

// Public: full category tree (top-level with nested children), used for mega-menu + homepage grid.
// Cached — this is read on nearly every page and changes rarely.
router.get("/", async (_req, res, next) => {
  try {
    const cached = await cacheGet(TREE_CACHE_KEY);
    if (cached) {
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
      return res.json(cached);
    }

    const categories = await prisma.category.findMany({
      where: { parentId: null },
      include: { children: true },
      orderBy: { name: "asc" },
    });
    await cacheSet(TREE_CACHE_KEY, categories, 300); // 5 min
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

router.get("/:slug", async (req, res, next) => {
  try {
    const category = await prisma.category.findUnique({
      where: { slug: req.params.slug },
      // `parent` included alongside `children` so CategoryListing's
      // breadcrumb can show Home > {top-level category} > {this category}
      // — matches the same include added to GET /products/:id in section 3.
      include: { children: true, parent: true },
    });
    if (!category) return res.status(404).json({ error: "Category not found" });
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
    res.json(category);
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2),
  icon: z.string().optional(),
  imageUrl: z.string().optional(),
  parentId: z.string().optional(),
});

// Catalogue Manager & Admin: create category / subcategory
router.post("/", requireAuth, requireRole("ADMIN", "CATALOGUE_MANAGER"), async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const category = await prisma.category.create({ data });
    await cacheInvalidate(TREE_CACHE_KEY);
    res.status(201).json(category);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, requireRole("ADMIN", "CATALOGUE_MANAGER"), async (req, res, next) => {
  try {
    await prisma.category.delete({ where: { id: req.params.id } });
    await cacheInvalidate(TREE_CACHE_KEY);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  slug: z.string().min(2).optional(),
  icon: z.string().optional(),
  imageUrl: z.string().optional(),
  parentId: z.string().nullable().optional(),
});

// Public: all top-level categories that have at least one subcategory, each with its
// children — used by the "Explore by Industry" rows on Home.tsx. Distinct from GET "/"
// (which is cached and used for the mega-menu/homepage grid) so that page can keep its
// own cache lifetime independent of this heavier, image-inclusive payload.
router.get("/industries/all", async (_req, res, next) => {
  try {
    const cached = await cacheGet<any[]>("categories:industries:all");
    if (cached) return res.json(cached);

    const industries = await prisma.category.findMany({
      where: { parentId: null, children: { some: {} } },
      include: { children: { orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    });
    await cacheSet("categories:industries:all", industries, 300); // 5 min cache
    res.json(industries);
  } catch (err) {
    next(err);
  }
});

// Catalogue Manager & Admin: rename / re-slug / re-icon / re-parent a category
router.patch("/:id", requireAuth, requireRole("ADMIN", "CATALOGUE_MANAGER"), async (req, res, next) => {
  try {
    const data = updateSchema.parse(req.body);
    const category = await prisma.category.update({ where: { id: req.params.id }, data });
    await cacheInvalidate(TREE_CACHE_KEY);
    res.json(category);
  } catch (err) {
    next(err);
  }
});

export default router;
