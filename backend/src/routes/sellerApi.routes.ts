import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireApiKey, ApiKeyRequest } from "../middleware/apiKeyAuth";
import { productSchema, shapeForAccountType, syncVariants } from "./product.routes";
import { checkBackInStock, checkLowStock, clearLowStockFlagIfRestocked } from "../utils/stockAlerts";
import { mediaFiltration } from "../utils/mediaFiltration";
import { evaluatePriceRealism } from "../utils/priceRealismModel";

// Public, programmatic catalog/inventory sync API (Phase 8 — gap-analysis
// item #7). Authenticated by API key (see middleware/apiKeyAuth.ts), not
// the seller dashboard's JWT session — see docs/seller-api.md for the
// full reference a seller's own integration would read. Mounted at
// /api/v1/seller in index.ts (versioned, unlike the rest of this app's
// routes, since this specific surface is a public integration contract
// sellers' own systems depend on — breaking it silently would break
// someone else's warehouse software).
const router = Router();

router.use(requireApiKey);

async function loadOwnProduct(req: ApiKeyRequest, id: string) {
  const product = await prisma.product.findUnique({ where: { id }, include: { variants: true } });
  if (!product || product.sellerId !== req.sellerId) return null;
  return product;
}

const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

router.get("/products", async (req: ApiKeyRequest, res, next) => {
  try {
    const { page, pageSize } = paginationSchema.parse(req.query);
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where: { sellerId: req.sellerId },
        include: { variants: true },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.product.count({ where: { sellerId: req.sellerId } }),
    ]);
    res.json({ products, page, pageSize, total });
  } catch (err) {
    next(err);
  }
});

router.get("/products/:id", async (req: ApiKeyRequest, res, next) => {
  try {
    const product = await loadOwnProduct(req, req.params.id);
    if (!product) return res.status(404).json({ error: "Product not found" });
    res.json(product);
  } catch (err) {
    next(err);
  }
});

// Same validation/shaping/moderation behavior as POST /api/products (the
// dashboard UI's own route) — see product.routes.ts's exported
// productSchema/shapeForAccountType/syncVariants, reused verbatim rather
// than reimplemented, so a listing created via the API is indistinguishable
// from one created through the UI (including entering the same PENDING
// moderation queue — the API is not a moderation bypass).
router.post("/products", async (req: ApiKeyRequest, res, next) => {
  try {
    const data = productSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: req.sellerId } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    // Strict Anti-Scam: Unverified sellers cannot list products via API
    if (sellerProfile.verificationStatus !== "VERIFIED") {
      return res.status(403).json({
        error: "Seller verification required: Unverified businesses cannot publish products or sync catalog via API. Please complete AI document verification (GSTIN / PAN) in the seller dashboard.",
        code: "SELLER_NOT_VERIFIED",
        verificationStatus: sellerProfile.verificationStatus,
      });
    }

    // AI Media Filtration Check for API product creation
    const mediaUrls = [
      ...(data.images || []),
      ...(data.variants?.flatMap((v) => v.images || []) || []),
    ];
    if (mediaUrls.length > 0) {
      const filtration = await mediaFiltration.validateProductMediaList(mediaUrls, {
        userId: sellerProfile.userId,
        sellerId: sellerProfile.id,
      });
      if (!filtration.valid) {
        return res.status(409).json({
          error: filtration.violations[0].result.message || "Copied media detected in product images.",
          code: "DUPLICATE_MEDIA_COPY_BLOCKED",
          violations: filtration.violations,
        });
      }
    }

    const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
    if (!category) return res.status(400).json({ error: "That category doesn't exist." });

    // AI Price Realism Check for API products
    const realism = evaluatePriceRealism({
      name: data.name,
      description: data.description,
      categoryId: category.id,
      categorySlug: category.slug,
      priceFixed: data.priceFixed,
      compareAtPrice: data.compareAtPrice,
      priceMin: data.priceMin,
      priceMax: data.priceMax,
      moq: data.moq,
      priceSlabs: data.priceSlabs,
      variants: data.variants,
    });

    if (!realism.isRealistic) {
      return res.status(422).json({
        error: `Product approval request rejected: AI model detected unrealistic pricing (${realism.primaryViolation}). The unrealistic price has been deleted. Please submit valid pricing to request approval.`,
        code: "UNREALISTIC_PRICE_REJECTED",
        violations: realism.reasons,
        suggestedRange: realism.benchmarks,
      });
    }

    const { variants, ...rest } = shapeForAccountType(data, sellerProfile.accountType);
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: { ...rest, categoryId: category.id, sellerId: sellerProfile.id, status: "PENDING" },
      });
      await syncVariants(tx, created.id, variants);
      return tx.product.findUniqueOrThrow({ where: { id: created.id }, include: { variants: true } });
    });
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.put("/products/:id", async (req: ApiKeyRequest, res, next) => {
  try {
    const data = productSchema.partial().parse(req.body);
    const product = await loadOwnProduct(req, req.params.id);
    if (!product) return res.status(404).json({ error: "Product not found" });

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: req.sellerId } });
    if (!sellerProfile || sellerProfile.verificationStatus !== "VERIFIED") {
      return res.status(403).json({
        error: "Seller verification required: Unverified businesses cannot edit listings or inventory via API. Complete verification in your dashboard.",
        code: "SELLER_NOT_VERIFIED",
      });
    }

    if (data.categoryId) {
      const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
      if (!category) return res.status(400).json({ error: "That category doesn't exist." });
    }

    const categoryToEvaluate = data.categoryId
      ? await prisma.category.findUnique({ where: { id: data.categoryId } })
      : await prisma.category.findUnique({ where: { id: product.categoryId } });

    // AI Price Realism Check on API product edits
    const realism = evaluatePriceRealism({
      name: data.name ?? product.name,
      description: data.description ?? product.description,
      categoryId: categoryToEvaluate?.id ?? product.categoryId,
      categorySlug: categoryToEvaluate?.slug,
      priceFixed: data.priceFixed !== undefined ? data.priceFixed : product.priceFixed,
      compareAtPrice: data.compareAtPrice !== undefined ? data.compareAtPrice : product.compareAtPrice,
      priceMin: data.priceMin !== undefined ? data.priceMin : product.priceMin,
      priceMax: data.priceMax !== undefined ? data.priceMax : product.priceMax,
      moq: data.moq !== undefined ? data.moq : product.moq,
      priceSlabs: data.priceSlabs !== undefined ? data.priceSlabs : product.priceSlabs,
      variants: data.variants,
    });

    if (!realism.isRealistic) {
      return res.status(422).json({
        error: `Product update rejected: AI model detected unrealistic pricing (${realism.primaryViolation}). The unrealistic price has been deleted. Please submit valid pricing to request approval.`,
        code: "UNREALISTIC_PRICE_REJECTED",
        violations: realism.reasons,
        suggestedRange: realism.benchmarks,
      });
    }

    // AI Media Filtration Check for API product updates
    const mediaUrls = [
      ...(data.images || []),
      ...(data.variants?.flatMap((v) => v.images || []) || []),
    ];
    if (mediaUrls.length > 0) {
      const filtration = await mediaFiltration.validateProductMediaList(mediaUrls, {
        userId: sellerProfile.userId,
        sellerId: sellerProfile.id,
      });
      if (!filtration.valid) {
        return res.status(409).json({
          error: filtration.violations[0].result.message || "Copied media detected in product images.",
          code: "DUPLICATE_MEDIA_COPY_BLOCKED",
          violations: filtration.violations,
        });
      }
    }

    const { variants, ...rest } = shapeForAccountType(data as z.infer<typeof productSchema>, sellerProfile.accountType);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id: product.id }, data: { ...rest, status: "PENDING" } }); // edits go back through moderation, same as the UI
      await syncVariants(tx, product.id, variants);
      return tx.product.findUniqueOrThrow({ where: { id: product.id }, include: { variants: true } });
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/products/:id", async (req: ApiKeyRequest, res, next) => {
  try {
    const product = await loadOwnProduct(req, req.params.id);
    if (!product) return res.status(404).json({ error: "Product not found" });

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: req.sellerId } });
    if (!sellerProfile || sellerProfile.verificationStatus !== "VERIFIED") {
      return res.status(403).json({
        error: "Seller verification required: Unverified businesses cannot edit listings or inventory via API. Complete verification in your dashboard.",
        code: "SELLER_NOT_VERIFIED",
      });
    }
    await prisma.product.delete({ where: { id: product.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// Stock-only update — DELIBERATELY does NOT re-send the product through
// moderation (unlike the full PUT above / the UI's own PUT /:id). A
// warehouse system syncing quantities every few minutes can't wait on
// admin approval for every single stock tick; nothing about a bare
// quantity change needs a content review the way changing the title/
// description/images/category does. This also means a fast inventory
// sync gets Phase 6's back-in-stock/low-stock alerts firing promptly
// instead of only after the next full edit gets approved — see this
// phase's RELEASE-PREP-NOTES.md note on the adjacent UI-side gap this
// endpoint sidesteps for API users without fixing it for the dashboard.
const stockSchema = z.object({
  stock: z.number().int().min(0).optional(),
  variantId: z.string().optional(),
});

router.patch("/products/:id/stock", async (req: ApiKeyRequest, res, next) => {
  try {
    const { stock, variantId } = stockSchema.parse(req.body);
    if (stock === undefined) return res.status(400).json({ error: "'stock' is required" });
    const product = await loadOwnProduct(req, req.params.id);
    if (!product) return res.status(404).json({ error: "Product not found" });

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: req.sellerId } });
    if (!sellerProfile || sellerProfile.verificationStatus !== "VERIFIED") {
      return res.status(403).json({
        error: "Seller verification required: Unverified businesses cannot edit listings or inventory via API. Complete verification in your dashboard.",
        code: "SELLER_NOT_VERIFIED",
      });
    }

    if (variantId) {
      const variant = product.variants.find((v) => v.id === variantId);
      if (!variant) return res.status(404).json({ error: "Variant not found on this product" });
      await prisma.productVariant.update({ where: { id: variantId }, data: { stock } });
    } else {
      await prisma.product.update({ where: { id: product.id }, data: { stock } });
    }

    if (stock > 0) {
      checkBackInStock(product.id).catch(() => undefined);
      clearLowStockFlagIfRestocked(product.id).catch(() => undefined);
    } else {
      checkLowStock(product.id).catch(() => undefined);
    }

    res.json({ ok: true, productId: product.id, variantId: variantId ?? null, stock });
  } catch (err) {
    next(err);
  }
});

export default router;

