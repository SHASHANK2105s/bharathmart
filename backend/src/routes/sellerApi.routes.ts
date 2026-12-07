import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireApiKey, requireApiScope, ApiKeyRequest } from "../middleware/apiKeyAuth";
import { productSchema, productUpdateSchema, shapeForAccountType, syncVariants } from "./product.routes";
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

// Public machine-readable OpenAPI 3.0 & Error Code Catalogue (no auth required)
router.get("/openapi.json", (_req, res) => {
  res.json({
    openapi: "3.0.3",
    info: {
      title: "BharathMart Partner & Seller API",
      version: "1.1.0",
      description: "Scoped, rate-limited Partner API for catalog, stock sync, order fulfillment, returns, and signed webhooks.",
    },
    servers: [{ url: "/api/v1/seller", description: "Seller Partner API v1" }],
    paths: {
      "/products": { get: { summary: "List seller catalog (scope: products:read)" }, post: { summary: "Create product (scope: products:write)" } },
      "/products/{id}": { get: { summary: "Get product details" }, put: { summary: "Update product without wiping omitted images" }, delete: { summary: "Delete product" } },
      "/products/{id}/stock": { patch: { summary: "Fast stock sync (scope: products:write)" } },
      "/orders": { get: { summary: "List seller orders (scope: orders:read)" } },
      "/orders/{id}/ship": { patch: { summary: "Submit carrier & tracking AWB (scope: orders:ship)" } },
      "/returns": { get: { summary: "List seller RMA return requests (scope: returns:read)" } },
    },
    errorCodes: [
      "API_KEY_EXPIRED",
      "API_KEY_RATE_LIMIT_EXCEEDED",
      "API_KEY_DAILY_QUOTA_EXCEEDED",
      "INSUFFICIENT_API_SCOPE",
      "IP_NOT_ALLOWLISTED",
      "SELLER_NOT_VERIFIED",
      "UNREALISTIC_PRICE_REJECTED",
      "DUPLICATE_MEDIA_COPY_BLOCKED",
    ],
  });
});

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

router.get("/products", requireApiScope("products:read"), async (req: ApiKeyRequest, res, next) => {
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

router.get("/products/:id", requireApiScope("products:read"), async (req: ApiKeyRequest, res, next) => {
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
router.post("/products", requireApiScope("products:write"), async (req: ApiKeyRequest, res, next) => {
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

router.put("/products/:id", requireApiScope("products:write"), async (req: ApiKeyRequest, res, next) => {
  try {
    const data = productUpdateSchema.parse(req.body);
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

router.delete("/products/:id", requireApiScope("products:write"), async (req: ApiKeyRequest, res, next) => {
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

router.patch("/products/:id/stock", requireApiScope("products:write"), async (req: ApiKeyRequest, res, next) => {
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

router.get("/orders", requireApiScope("orders:read"), async (req: ApiKeyRequest, res, next) => {
  try {
    const { page, pageSize } = paginationSchema.parse(req.query);
    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where: { sellerId: req.sellerId },
        select: {
          id: true,
          status: true,
          paymentMethod: true,
          paymentStatus: true,
          totalAmount: true,
          trackingNumber: true,
          carrier: true,
          createdAt: true,
          items: { select: { id: true, productId: true, variantId: true, quantity: true, price: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.order.count({ where: { sellerId: req.sellerId } }),
    ]);
    res.json({ orders, page, pageSize, total });
  } catch (err) {
    next(err);
  }
});

router.patch("/orders/:id/ship", requireApiScope("orders:ship"), async (req: ApiKeyRequest, res, next) => {
  try {
    const body = z
      .object({
        carrier: z.string().trim().min(2).max(100),
        trackingNumber: z.string().trim().min(3).max(120),
      })
      .parse(req.body);

    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order || order.sellerId !== req.sellerId) return res.status(404).json({ error: "Order not found" });
    if (order.status === "CANCELLED" || order.status === "REFUNDED") {
      return res.status(400).json({ error: `Cannot ship order in ${order.status} status` });
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        status: "SHIPPED",
        carrier: body.carrier,
        trackingNumber: body.trackingNumber,
        shippedAt: new Date(),
      },
      select: { id: true, status: true, carrier: true, trackingNumber: true, shippedAt: true },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/returns", requireApiScope("returns:read"), async (req: ApiKeyRequest, res, next) => {
  try {
    const { page, pageSize } = paginationSchema.parse(req.query);
    const returns = await prisma.returnRequest.findMany({
      where: { order: { sellerId: req.sellerId } },
      select: {
        id: true,
        rmaNumber: true,
        orderId: true,
        orderItemId: true,
        quantity: true,
        claimType: true,
        resolutionType: true,
        status: true,
        inspectionStatus: true,
        refundAmount: true,
        requestedAt: true,
      },
      orderBy: { requestedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    res.json({ returns, page, pageSize });
  } catch (err) {
    next(err);
  }
});

export default router;

