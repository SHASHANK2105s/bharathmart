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
    if (cached) return res.json(cached);

    const categories = await prisma.category.findMany({
      where: { parentId: null },
      include: { children: true },
      orderBy: { name: "asc" },
    });
    await cacheSet(TREE_CACHE_KEY, categories, 300); // 5 min
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

router.get("/:slug", async (req, res, next) => {
  try {
    const category = await prisma.category.findUnique({
      where: { slug: req.params.slug },
      include: { children: true },
    });
    if (!category) return res.status(404).json({ error: "Category not found" });
    res.json(category);
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({
  name: z.string().min(2),
  slug: z.string().min(2),
  icon: z.string().optional(),
  parentId: z.string().optional(),
});

// Admin only: create category / subcategory
router.post("/", requireAuth, requireRole("ADMIN"), async (req, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const category = await prisma.category.create({ data });
    await cacheInvalidate(TREE_CACHE_KEY);
    res.status(201).json(category);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, requireRole("ADMIN"), async (req, res, next) => {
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
  parentId: z.string().nullable().optional(),
});

// Admin only: rename / re-slug / re-icon / re-parent a category
router.patch("/:id", requireAuth, requireRole("ADMIN"), async (req, res, next) => {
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
