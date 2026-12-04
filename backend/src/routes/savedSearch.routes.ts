import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// All saved-search routes are buyer-only — this is a buyer-side "alert me"
// feature (see Trade Alerts / tradeAlerts.ts, run when a product is
// approved).
router.use(requireAuth, requireRole("BUYER"));

router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const searches = await prisma.savedSearch.findMany({
      where: { buyerId: req.user!.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(searches);
  } catch (err) {
    next(err);
  }
});

// Body mirrors the same filter query params GET /products already accepts
// (see buildProductWhere in product.routes.ts) — SearchResults.tsx sends
// exactly the filters currently applied on screen, plus a `label` to show
// this saved search under later.
const createSchema = z.object({
  label: z.string().min(1).max(120),
  q: z.string().optional(),
  category: z.string().optional(),
  brand: z.string().optional(),
  minPrice: z.number().optional(),
  maxPrice: z.number().optional(),
  mode: z.enum(["B2B", "B2C"]).optional(),
  city: z.string().optional(),
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const search = await prisma.savedSearch.create({
      data: { ...data, buyerId: req.user!.id },
    });
    res.status(201).json(search);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const search = await prisma.savedSearch.findUnique({ where: { id: req.params.id } });
    if (!search || search.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Saved search not found" });
    }
    await prisma.savedSearch.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
