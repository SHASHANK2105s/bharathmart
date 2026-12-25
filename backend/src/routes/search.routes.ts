import { Router } from "express";
import multer from "multer";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth } from "../middleware/auth";
import { scanUploads } from "../middleware/malwareScan";
import { InvalidFileTypeError, verifyUploadedFile } from "../utils/fileValidation";
import { hashDistance, hashImageBuffer, hashImageUrl, mapWithConcurrency } from "../utils/imageHash";
import { expandMultilingualQuery, findFuzzySuggestion } from "../utils/searchHelpers";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (_req, file, cb) => {
    const allowedImage = /^image\/(jpeg|png|webp|gif)$/;
    if (!allowedImage.test(file.mimetype)) return cb(new Error("Only JPEG/PNG/WEBP/GIF images are allowed"));
    cb(null, true);
  },
});

// Explicitly typed from the shape of the query below (rather than left
// for TS to infer from `let products;`), since every branch below
// (visual match, keyword match, empty, trending fallback) assigns into it.
type ProductWithRelations = Awaited<ReturnType<typeof prisma.product.findMany<{
  include: { category: true; seller: true };
}>>>;

// How many recently-active candidate products we're willing to hash and
// compare per request. Perceptual hashing itself is cheap, but this
// bounds the disk/network IO for fetching each candidate's image bytes so
// a single visual-search request can't turn into an unbounded full-catalog
// scan. 300 comfortably covers this project's demo catalog size.
//
// TODO(scale): for a catalog large enough that this cap starts excluding
// relevant products, the fix is to persist each product's pHash on the
// Product row (or a side table) computed once at upload/update time
// (see upload.routes.ts / product.routes.ts), so this endpoint only has
// to hash the *query* image and can do the comparison as a DB-side
// query instead of re-hashing every candidate on every search.
const MAX_VISUAL_CANDIDATES = 300;
// How many images per product we bother hashing — most products only
// have 1-3, so this rarely truncates anything, but caps worst case.
const MAX_IMAGES_PER_PRODUCT = 4;
// Normalized Hamming distance (0 = pixel-identical-ish, 1 = totally
// different) below which a product image counts as a visual match.
// Tunable via env for easier calibration without a code change.
const VISUAL_MATCH_MAX_DISTANCE = Number(process.env.VISUAL_SEARCH_MAX_DISTANCE || 0.3);
// How many hash comparisons run in parallel.
const VISUAL_HASH_CONCURRENCY = 8;

async function findVisualMatches(queryHash: string): Promise<ProductWithRelations> {
  const candidates = await prisma.product.findMany({
    where: { status: "ACTIVE", images: { isEmpty: false } },
    include: { category: true, seller: true },
    orderBy: [{ views: "desc" }, { updatedAt: "desc" }],
    take: MAX_VISUAL_CANDIDATES,
  });

  if (candidates.length === 0) return [];

  const scored = await mapWithConcurrency(candidates, VISUAL_HASH_CONCURRENCY, async (product) => {
    const imagesToCheck = product.images.slice(0, MAX_IMAGES_PER_PRODUCT);
    let bestDistance = Infinity;
    for (const imageRef of imagesToCheck) {
      const hash = await hashImageUrl(imageRef);
      if (!hash) continue;
      const distance = hashDistance(queryHash, hash);
      if (distance < bestDistance) bestDistance = distance;
    }
    return { product, bestDistance };
  });

  return scored
    .filter((entry) => entry.bestDistance <= VISUAL_MATCH_MAX_DISTANCE)
    .sort((a, b) => a.bestDistance - b.bestDistance)
    .slice(0, 30)
    .map((entry) => entry.product);
}

async function findKeywordMatches(keywords: string[]): Promise<ProductWithRelations> {
  if (keywords.length === 0) return [];
  return prisma.product.findMany({
    where: {
      status: "ACTIVE",
      OR: keywords.flatMap((kw) => [
        { name: { contains: kw, mode: "insensitive" as const } },
        { description: { contains: kw, mode: "insensitive" as const } },
        { category: { name: { contains: kw, mode: "insensitive" as const } } },
      ]),
    },
    include: { category: true, seller: true },
    take: 30,
  });
}

// Visual search ("Lens"). Looks at actual pixel content: the uploaded
// image is reduced to a perceptual hash (pHash) and compared, via
// Hamming distance, against hashes computed from each candidate
// product's images — see utils/imageHash.ts. Falls back to the old
// filename/keyword matching (same approach GET /products uses) whenever
// the visual pipeline can't produce a usable result for this request:
// the uploaded file can't be decoded, or none of the candidate products'
// images could be fetched/hashed, or nothing landed within the
// similarity threshold. That keeps this endpoint from ever just
// 500-ing or going blank because of a decode hiccup or an unreachable
// image host — and keeps the request/response contract identical to
// before so the frontend (VisualSearchModal.tsx) needs no changes.
router.post("/visual", upload.single("image"), scanUploads, async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No image file provided (field name: image)" });
    await verifyUploadedFile(req.file.buffer, "image");

    const hint = typeof req.body?.hint === "string" ? req.body.hint : "";
    const rawKeywordSource = `${req.file.originalname} ${hint}`;
    const keywords = rawKeywordSource
      .replace(/\.[a-zA-Z0-9]+$/, "") // strip file extension
      .split(/[^a-zA-Z0-9]+/)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length > 2 && !["img", "image", "photo", "picture", "screenshot", "jpeg", "jpg", "png", "webp"].includes(w));

    let products: ProductWithRelations = [];
    let matchType: "visual-hash" | "keyword" | "trending-fallback" = "keyword";

    const queryHash = await hashImageBuffer(req.file.buffer);
    if (queryHash) {
      products = await findVisualMatches(queryHash);
      if (products.length > 0) matchType = "visual-hash";
    }

    // Fall back to keyword matching if the image couldn't be hashed at
    // all, or hashing worked but nothing cleared the similarity bar.
    if (products.length === 0) {
      products = await findKeywordMatches(keywords);
      matchType = "keyword";
    }

    // Final fallback so the modal never looks broken on a generic filename
    // with no visual or keyword matches — surface trending/recent products
    // instead of an empty state.
    if (products.length === 0) {
      products = await prisma.product.findMany({
        where: { status: "ACTIVE" },
        include: { category: true, seller: true },
        orderBy: { views: "desc" },
        take: 12,
      });
      matchType = "trending-fallback";
    }

    res.json({
      matchedKeywords: keywords,
      // Kept for response-shape/back-compat: true whenever we did NOT
      // use real pixel-based matching (i.e. keyword or trending
      // fallback), false when the results actually came from the
      // perceptual-hash image comparison.
      isStubbedMatch: matchType !== "visual-hash",
      // Additive field (frontend can ignore it); useful for debugging
      // and for the frontend to eventually show "matched by image" vs
      // "matched by keyword" without needing a contract change now.
      matchType,
      products,
    });
  } catch (err) {
    if (err instanceof InvalidFileTypeError) {
      return res.status(400).json({ error: err.message });
    }
    next(err);
  }
});

// Amazon-parity Phase 3: search-as-you-type autocomplete. Deliberately a
// separate, much cheaper endpoint from GET /api/products — this only
// selects the handful of fields the dropdown needs (not full seller/
// category/variant relations) and caps result count tightly, since it's
// meant to be called on every keystroke (debounced client-side in
// Header.tsx) rather than once per page load.
//
// Returns up to 3 buckets so the dropdown can group results the way
// Amazon's does: matching product names (with a representative thumbnail),
// matching brands, and matching categories — each capped independently so
// one bucket dominating (e.g. 50 products named "Red T-Shirt") can't crowd
// out brand/category suggestions.
const AUTOCOMPLETE_MIN_LENGTH = 2;
const AUTOCOMPLETE_PRODUCT_LIMIT = 6;
const AUTOCOMPLETE_BRAND_LIMIT = 4;
const AUTOCOMPLETE_CATEGORY_LIMIT = 4;

router.get("/autocomplete", async (req, res, next) => {
  try {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (rawQ.length < AUTOCOMPLETE_MIN_LENGTH) {
      return res.json({ products: [], brands: [], categories: [], suggestedQuery: null, detectedCategory: null });
    }

    const { normalized } = expandMultilingualQuery(rawQ);
    const searchTerm = normalized || rawQ;

    let [products, brandRows, categories, services, suppliers] = await Promise.all([
      prisma.product.findMany({
        where: {
          status: "ACTIVE",
          OR: [
            { name: { contains: searchTerm, mode: "insensitive" } },
            { sku: { contains: searchTerm, mode: "insensitive" } },
            { barcode: { contains: searchTerm, mode: "insensitive" } },
            ...(searchTerm !== rawQ ? [{ name: { contains: rawQ, mode: "insensitive" as const } }] : []),
          ],
        },
        select: { id: true, name: true, images: true },
        orderBy: { views: "desc" },
        take: AUTOCOMPLETE_PRODUCT_LIMIT,
      }),
      prisma.product.groupBy({
        by: ["brand"],
        where: { status: "ACTIVE", brand: { contains: searchTerm, mode: "insensitive", not: null } },
        _count: { _all: true },
        orderBy: { _count: { brand: "desc" } },
        take: AUTOCOMPLETE_BRAND_LIMIT,
      }),
      prisma.category.findMany({
        where: { name: { contains: searchTerm, mode: "insensitive" } },
        select: { id: true, name: true, slug: true },
        take: AUTOCOMPLETE_CATEGORY_LIMIT,
      }),
      prisma.serviceListing.findMany({
        where: {
          status: "ACTIVE",
          OR: [
            { title: { contains: searchTerm, mode: "insensitive" } },
            { description: { contains: searchTerm, mode: "insensitive" } },
          ],
        },
        select: { id: true, title: true, slug: true, pricingModel: true },
        orderBy: { views: "desc" },
        take: 4,
      }),
      prisma.sellerProfile.findMany({
        where: {
          status: "APPROVED",
          OR: [
            { companyName: { contains: searchTerm, mode: "insensitive" } },
            { city: { contains: searchTerm, mode: "insensitive" } },
          ],
        },
        select: { id: true, companyName: true, city: true, verificationStatus: true },
        take: 4,
      }),
    ]);

    let suggestedQuery: string | null = searchTerm !== rawQ.toLowerCase() ? searchTerm : null;
    let detectedCategory = categories[0] ?? null;

    if (products.length === 0 && categories.length === 0) {
      const fuzzy = await findFuzzySuggestion(searchTerm);
      if (fuzzy.suggestedQuery) {
        suggestedQuery = fuzzy.suggestedQuery;
        products = await prisma.product.findMany({
          where: { status: "ACTIVE", name: { contains: fuzzy.suggestedQuery, mode: "insensitive" } },
          select: { id: true, name: true, images: true },
          orderBy: { views: "desc" },
          take: AUTOCOMPLETE_PRODUCT_LIMIT,
        });
      }
      if (!detectedCategory && fuzzy.detectedCategory) {
        detectedCategory = fuzzy.detectedCategory;
      }
    }

    res.json({
      products: products.map((p: (typeof products)[number]) => ({
        id: p.id,
        name: p.name,
        image: p.images?.[0] ?? null,
      })),
      brands: brandRows
        .filter((r: (typeof brandRows)[number]) => r.brand)
        .map((r: (typeof brandRows)[number]) => r.brand as string),
      categories,
      services,
      suppliers,
      suggestedQuery,
      detectedCategory,
    });
  } catch (err) {
    next(err);
  }
});

// Top trending search queries across the marketplace (last 30 days)
router.get("/trending", async (_req, res, next) => {
  try {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const grouped = await prisma.searchHistory.groupBy({
      by: ["query"],
      where: { createdAt: { gte: since } },
      _count: { query: true },
      orderBy: { _count: { query: "desc" } },
      take: 10,
    });

    if (grouped.length > 0) {
      return res.json({
        queries: grouped.map((g) => ({ query: g.query, count: g._count.query })),
      });
    }

    // Fallback when no searches logged yet: top active category/product names
    const topCats = await prisma.category.findMany({
      where: { parentId: null },
      select: { name: true },
      take: 8,
    });
    res.json({
      queries: topCats.map((c) => ({ query: c.name, count: 1 })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/history", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const rows = await prisma.searchHistory.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    // Deduplicate case-insensitively keeping most recent
    const seen = new Set<string>();
    const unique = [];
    for (const r of rows) {
      const k = r.query.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      unique.push(r);
      if (unique.length >= 10) break;
    }
    res.json(unique);
  } catch (err) {
    next(err);
  }
});

router.delete("/history/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await prisma.searchHistory.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

router.delete("/history", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await prisma.searchHistory.deleteMany({ where: { userId: req.user!.id } });
    res.json({ cleared: true });
  } catch (err) {
    next(err);
  }
});

// Keep optionalAuth imported for future personalized trending hooks
void optionalAuth;

export default router;
