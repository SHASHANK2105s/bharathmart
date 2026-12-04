// Backend-persisted visual search ("Lens") history + saved products —
// the logged-in half of utils/visualSearch.ts's guest/logged-in split.
// Guests never hit these routes at all (the frontend util stays on
// localStorage for them); this is purely for syncing a buyer's history
// and bookmarks across devices once they're signed in. Mirrors
// wishlist.routes.ts's shape/conventions (BUYER-only, same auth pattern).
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

const MAX_HISTORY = 20;

// --- Search history -------------------------------------------------

router.get("/history", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const entries = await prisma.visualSearchHistoryEntry.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: MAX_HISTORY,
    });
    res.json(
      entries.map((e) => ({
        id: e.id,
        timestamp: e.createdAt.toISOString(),
        filename: e.filename,
        keywords: e.keywords,
        thumbnail: e.thumbnail ?? undefined,
      }))
    );
  } catch (err) {
    next(err);
  }
});

const addHistorySchema = z.object({
  filename: z.string().trim().min(1).max(255),
  keywords: z.array(z.string()).max(50).default([]),
  // Small base64 data URL preview — capped well above what a reasonable
  // thumbnail needs, generously enough to not be a nuisance, while still
  // ruling out someone stuffing an entire full-res image in here (the
  // original upload itself is never persisted, only this preview).
  thumbnail: z.string().max(500_000).optional(),
});

router.post("/history", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = addHistorySchema.parse(req.body);
    const entry = await prisma.visualSearchHistoryEntry.create({
      data: { userId: req.user!.id, filename: data.filename, keywords: data.keywords, thumbnail: data.thumbnail },
    });

    // Keep only the most recent MAX_HISTORY rows per user — same cap the
    // old localStorage version enforced with .slice(0, MAX_HISTORY).
    const excess = await prisma.visualSearchHistoryEntry.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      skip: MAX_HISTORY,
      select: { id: true },
    });
    if (excess.length > 0) {
      await prisma.visualSearchHistoryEntry.deleteMany({ where: { id: { in: excess.map((e) => e.id) } } });
    }

    res.status(201).json({
      id: entry.id,
      timestamp: entry.createdAt.toISOString(),
      filename: entry.filename,
      keywords: entry.keywords,
      thumbnail: entry.thumbnail ?? undefined,
    });
  } catch (err) {
    next(err);
  }
});

router.delete("/history", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    await prisma.visualSearchHistoryEntry.deleteMany({ where: { userId: req.user!.id } });
    res.json({ cleared: true });
  } catch (err) {
    next(err);
  }
});

// --- Saved products ---------------------------------------------------
// Unlike the old localStorage shape (which snapshotted name/imageUrl at
// save time), this joins the live Product row — same convention as
// wishlist.routes.ts — so a bookmark always reflects the product's
// current name/photo rather than going stale.

router.get("/saved", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const saved = await prisma.savedVisualProduct.findMany({
      where: { userId: req.user!.id },
      include: { product: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(
      saved.map((s) => ({
        id: s.productId,
        name: s.product.name,
        imageUrl: s.product.images?.[0],
        savedAt: s.createdAt.toISOString(),
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.post("/saved/:productId", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const saved = await prisma.savedVisualProduct.upsert({
      where: { userId_productId: { userId: req.user!.id, productId: req.params.productId } },
      create: { userId: req.user!.id, productId: req.params.productId },
      update: {},
    });
    res.status(201).json({ id: product.id, name: product.name, imageUrl: product.images?.[0], savedAt: saved.createdAt.toISOString() });
  } catch (err) {
    next(err);
  }
});

router.delete("/saved/:productId", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    await prisma.savedVisualProduct.deleteMany({ where: { userId: req.user!.id, productId: req.params.productId } });
    res.json({ removed: true });
  } catch (err) {
    next(err);
  }
});

export default router;
