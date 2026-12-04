import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { fromPaise, percentOfPaise, toPaise } from "../utils/money";
import { checkBackInStock, checkLowStock } from "../utils/stockAlerts";

const router = Router();
router.use(requireAuth, requireRole("SELLER"));

async function getSellerOr404(userId: string) {
  return prisma.sellerProfile.findUnique({ where: { userId } });
}

// ============================================================================
// 1. AI LISTING INTELLIGENCE (11-Dimension Listing IQ + Seller-Approved Draft)
// ============================================================================

function evaluateProductListingIq(p: any) {
  const title = (p.name || "").trim();
  const desc = (p.description || "").trim();
  const images = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
  const specsObj = p.specs && typeof p.specs === "object" ? p.specs : {};
  const specCount = Object.keys(specsObj).length;
  const isB2B = p.seller?.accountType === "B2B";

  const dimensions = [
    {
      key: "title_quality",
      label: "Title Quality",
      maxPoints: 12,
      score: title.length >= 25 && title.length <= 140 ? 12 : title.length >= 12 ? 7 : 2,
      passed: title.length >= 25,
      tip: title.length < 25 ? "Expand title (25–120 chars) with model, material, or capacity." : "Optimal descriptive length.",
    },
    {
      key: "image_count",
      label: "Number of Images",
      maxPoints: 10,
      score: images.length >= 4 ? 10 : images.length >= 2 ? 6 : images.length === 1 ? 3 : 0,
      passed: images.length >= 3,
      tip: images.length < 3 ? `Add ${Math.max(1, 3 - images.length)} more angle/detail photos.` : "Multi-angle gallery complete.",
    },
    {
      key: "image_quality",
      label: "Image Validity",
      maxPoints: 8,
      score: images.length > 0 && images.every((u: string) => u.startsWith("http") || u.startsWith("/uploads/")) ? 8 : 0,
      passed: images.length > 0,
      tip: images.length === 0 ? "Upload real product photographs (avoid blank listings)." : "Valid media assets present.",
    },
    {
      key: "description_completeness",
      label: "Description Completeness",
      maxPoints: 12,
      score: desc.length >= 150 ? 12 : desc.length >= 60 ? 7 : 2,
      passed: desc.length >= 120,
      tip: desc.length < 120 ? "Expand description with application, warranty, and usage details." : "Detailed description present.",
    },
    {
      key: "specification_completeness",
      label: "Specification Completeness",
      maxPoints: 12,
      score: specCount >= 4 ? 12 : specCount >= 2 ? 7 : specCount === 1 ? 3 : 0,
      passed: specCount >= 3,
      tip: specCount < 3 ? "Add at least 3 technical specification pairs (Material, Power/Size, Capacity)." : "Structured specifications complete.",
    },
    {
      key: "category_accuracy",
      label: "Category Accuracy",
      maxPoints: 8,
      score: p.categoryId ? 8 : 0,
      passed: Boolean(p.categoryId),
      tip: p.categoryId ? `Categorized under ${p.category?.name || "selected category"}.` : "Assign a category.",
    },
    {
      key: "search_keywords",
      label: "Search Keywords Richness",
      maxPoints: 8,
      score:
        new Set(`${title} ${desc} ${p.brand || ""}`.toLowerCase().match(/[a-z0-9]{3,}/g) || []).size >= 12
          ? 8
          : 4,
      passed: new Set(`${title} ${desc} ${p.brand || ""}`.toLowerCase().match(/[a-z0-9]{3,}/g) || []).size >= 12,
      tip: "Include industrial synonyms, material grades, and application keywords in title/description.",
    },
    {
      key: "pricing_completeness",
      label: "Pricing Completeness",
      maxPoints: 10,
      score: isB2B
        ? p.priceMin && p.moq
          ? 10
          : p.priceMin || p.priceFixed
          ? 6
          : 0
        : p.priceFixed
        ? 10
        : 0,
      passed: isB2B ? Boolean(p.priceMin && p.moq) : Boolean(p.priceFixed),
      tip: isB2B ? "Provide Price Min/Max, MOQ, and bulk quantity slabs." : "Provide fixed price and MRP comparison.",
    },
    {
      key: "stock_availability",
      label: "Stock Availability",
      maxPoints: 6,
      score: isB2B || (p.stock ?? 0) > 0 || (p.variants?.some((v: any) => v.stock > 0)) ? 6 : 1,
      passed: isB2B || (p.stock ?? 0) > 0 || Boolean(p.variants?.some((v: any) => v.stock > 0)),
      tip: isB2B ? "B2B quote-ready availability." : (p.stock ?? 0) > 0 ? "In stock and purchasable." : "Replenish stock count.",
    },
    {
      key: "technical_documents",
      label: "Technical Documents & Video",
      maxPoints: 7,
      score: p.catalogPdfUrl && p.videoUrl ? 7 : p.catalogPdfUrl || p.videoUrl ? 4 : 0,
      passed: Boolean(p.catalogPdfUrl || p.videoUrl),
      tip: !p.catalogPdfUrl ? "Attach technical brochure PDF or demo video to boost B2B conversion." : "Technical media linked.",
    },
    {
      key: "seo_quality",
      label: "SEO, Brand & GST Meta",
      maxPoints: 7,
      score: (p.brand ? 3 : 0) + (p.hsnCode ? 2 : 0) + (p.gstRatePercent != null ? 2 : 0),
      passed: Boolean(p.brand && p.hsnCode),
      tip: !p.brand || !p.hsnCode ? "Add Brand name and HSN code for tax & search ranking." : "SEO & GST metadata complete.",
    },
  ];

  const score = dimensions.reduce((sum, d) => sum + d.score, 0);
  const grade = score >= 85 ? "A+" : score >= 70 ? "A" : score >= 55 ? "B" : "Needs Work";

  // Safe improvement draft derived strictly from seller's existing fields (no fabricated facts)
  const suggestedTitle =
    title.length < 25 && p.brand && !title.toLowerCase().includes(p.brand.toLowerCase())
      ? `${p.brand} ${title}${p.category?.name ? ` - ${p.category.name}` : ""}`.slice(0, 120)
      : title.length < 25 && p.category?.name
      ? `${title} — ${p.category.name}`.slice(0, 120)
      : title;

  const extraDescParts: string[] = [];
  if (p.category?.name && !desc.toLowerCase().includes(p.category.name.toLowerCase())) {
    extraDescParts.push(`Category: ${p.category.name}.`);
  }
  if (p.hsnCode) extraDescParts.push(`HSN Code: ${p.hsnCode} (GST ${p.gstRatePercent ?? 18}%).`);
  if (p.moq) extraDescParts.push(`Minimum Order Quantity: ${p.moq} units.`);

  const suggestedDescription =
    desc.length < 120 && extraDescParts.length > 0
      ? `${desc}\n\nKey Details: ${extraDescParts.join(" ")}`
      : desc;

  return {
    productId: p.id,
    name: p.name,
    status: p.status,
    score,
    grade,
    dimensions,
    recommendations: dimensions.filter((d) => !d.passed).map((d) => `${d.label}: ${d.tip}`),
    draftSuggestion: {
      name: suggestedTitle,
      description: suggestedDescription,
      brand: p.brand || "",
      hsnCode: p.hsnCode || "",
      specs: specsObj,
      requiresSellerApproval: true,
    },
  };
}

router.get("/listing-iq", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const products = await prisma.product.findMany({
      where: { sellerId: seller.id },
      include: {
        category: { select: { id: true, name: true } },
        seller: { select: { accountType: true } },
        variants: { select: { id: true, stock: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    const evaluations = products.map(evaluateProductListingIq);
    const avgScore = evaluations.length
      ? Math.round(evaluations.reduce((s, e) => s + e.score, 0) / evaluations.length)
      : 0;

    res.json({ avgScore, totalProducts: evaluations.length, evaluations });
  } catch (err) {
    next(err);
  }
});

const applyListingIqSchema = z.object({
  name: z.string().trim().min(3).max(200),
  description: z.string().trim().min(10).max(5000),
  brand: z.string().trim().max(80).optional(),
  hsnCode: z.string().trim().max(10).optional(),
  specs: z.record(z.string()).optional(),
});

router.post("/listing-iq/:productId/apply", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product || product.sellerId !== seller.id) {
      return res.status(404).json({ error: "Product not found" });
    }

    const body = applyListingIqSchema.parse(req.body);
    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        name: body.name,
        description: body.description,
        ...(body.brand !== undefined ? { brand: body.brand || null } : {}),
        ...(body.hsnCode !== undefined ? { hsnCode: body.hsnCode || null } : {}),
        ...(body.specs !== undefined ? { specs: body.specs } : {}),
      },
    });

    await prisma.aiDecisionAudit
      .create({
        data: {
          actorUserId: req.user!.id,
          action: "LISTING_IQ_SELLER_APPROVED_APPLY",
          modelVersion: "listing-iq-v2",
          decision: { productId: product.id, updatedFields: Object.keys(body) },
          approved: true,
          approvedAt: new Date(),
        },
      })
      .catch(() => undefined);

    res.json({ ok: true, product: updated });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 2. SELLER PRICING INTELLIGENCE (Net Margin, Fees & Peer Market Range)
// ============================================================================

router.get("/pricing", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const [products, platformCfg] = await Promise.all([
      prisma.product.findMany({
        where: { sellerId: seller.id },
        include: { category: { select: { id: true, name: true } } },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.platformConfig.findUnique({ where: { id: "default" } }),
    ]);

    const commissionPct = seller.commissionPercent ?? platformCfg?.defaultCommissionPercent ?? Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);
    const paymentFeePct = 2.0;

    const categoryIds = Array.from(new Set(products.map((p) => p.categoryId)));
    const peerListings = categoryIds.length
      ? await prisma.product.findMany({
          where: {
            categoryId: { in: categoryIds },
            status: "ACTIVE",
            sellerId: { not: seller.id },
          },
          select: { categoryId: true, priceFixed: true, priceMin: true },
          take: 300,
        })
      : [];

    const peersByCat = new Map<string, number[]>();
    for (const peer of peerListings) {
      const pVal = peer.priceFixed ?? peer.priceMin;
      if (pVal != null && pVal > 0) {
        if (!peersByCat.has(peer.categoryId)) peersByCat.set(peer.categoryId, []);
        peersByCat.get(peer.categoryId)!.push(pVal);
      }
    }

    const analysis = products.map((p) => {
      const sellingPrice = p.priceFixed ?? p.priceMin ?? p.priceMax ?? 0;
      const sellingPaise = toPaise(sellingPrice);
      const commissionPaise = percentOfPaise(sellingPaise, commissionPct);
      const paymentFeePaise = percentOfPaise(sellingPaise, paymentFeePct);
      const estShipping = p.weightKg ? Math.max(45, Math.round(p.weightKg * 18)) : 65;
      const gstRate = p.gstRatePercent ?? 18;
      // Compute GST component assuming selling price includes GST for B2C / or exclusive display
      const gstOutputPaise = sellingPaise > 0 ? Math.round((sellingPaise * gstRate) / (100 + gstRate)) : 0;

      const cogs = p.purchaseCost ?? null;
      const cogsPaise = cogs != null ? toPaise(cogs) : null;
      const totalFees = fromPaise(commissionPaise + paymentFeePaise) + estShipping;
      const profitPerUnit = cogsPaise != null && sellingPrice > 0
        ? Math.round((sellingPrice - cogs! - totalFees - fromPaise(gstOutputPaise)) * 100) / 100
        : null;
      const netMarginPercent = profitPerUnit != null && sellingPrice > 0
        ? Math.round((profitPerUnit / sellingPrice) * 1000) / 10
        : null;

      const catPrices = (peersByCat.get(p.categoryId) || []).slice().sort((a, b) => a - b);
      const peerCount = catPrices.length;
      const peerMin = peerCount > 0 ? catPrices[0] : null;
      const peerMax = peerCount > 0 ? catPrices[peerCount - 1] : null;
      const peerMedian = peerCount > 0 ? catPrices[Math.floor(peerCount / 2)] : null;

      // Recommended price range grounded ONLY in real peer data or fee-adjusted COGS floor
      const feeRatio = (commissionPct + paymentFeePct) / 100;
      const minViableFromCogs = cogs != null ? Math.ceil((cogs + estShipping) / Math.max(0.5, 1 - feeRatio - 0.1)) : null;
      const recommendedRange =
        peerMedian != null
          ? {
              min: minViableFromCogs != null ? Math.max(minViableFromCogs, Math.round(peerMedian * 0.92)) : Math.round(peerMedian * 0.9),
              max: Math.round(peerMedian * 1.1),
              basis: "Verified category peer catalog median & fee floor",
            }
          : minViableFromCogs != null
          ? {
              min: minViableFromCogs,
              max: Math.round(minViableFromCogs * 1.25),
              basis: "COGS + platform fees + target 10–25% margin floor",
            }
          : null;

      const slabs = Array.isArray(p.priceSlabs) ? (p.priceSlabs as Array<{ minQty: number; price: number }>) : [];
      const qtyMargins = [1, 5, 10, 25, 50].map((qty) => {
        const matchedSlab = slabs.filter((s) => qty >= Number(s.minQty)).sort((a, b) => b.minQty - a.minQty)[0];
        const tierPrice = matchedSlab ? Number(matchedSlab.price) : sellingPrice;
        const tierFee = (tierPrice * (commissionPct + paymentFeePct)) / 100 + estShipping;
        const tierGst = (tierPrice * gstRate) / (100 + gstRate);
        const tierProfit = cogs != null ? Math.round((tierPrice - cogs - tierFee - tierGst) * 100) / 100 : null;
        return {
          qty,
          unitPrice: tierPrice,
          profitPerUnit: tierProfit,
          totalProfit: tierProfit != null ? Math.round(tierProfit * qty) : null,
        };
      });

      return {
        productId: p.id,
        name: p.name,
        categoryName: p.category?.name || "General",
        sellingPrice,
        purchaseCost: cogs,
        platformCommissionPercent: commissionPct,
        platformCommissionAmount: fromPaise(commissionPaise),
        paymentFeePercent: paymentFeePct,
        paymentFeeAmount: fromPaise(paymentFeePaise),
        estimatedShippingCost: estShipping,
        gstRatePercent: gstRate,
        gstComponentAmount: fromPaise(gstOutputPaise),
        profitPerUnit,
        netMarginPercent,
        peerBenchmark: peerCount > 0 ? { peerCount, peerMin, peerMedian, peerMax } : null,
        recommendedRange,
        qtyMargins,
      };
    });

    res.json({ commissionPct, paymentFeePct, items: analysis });
  } catch (err) {
    next(err);
  }
});

const updatePricingSchema = z.object({
  purchaseCost: z.coerce.number().min(0).nullable().optional(),
  priceFixed: z.coerce.number().positive().optional(),
  priceMin: z.coerce.number().positive().optional(),
});

router.patch("/pricing/:productId", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product || product.sellerId !== seller.id) {
      return res.status(404).json({ error: "Product not found" });
    }

    const body = updatePricingSchema.parse(req.body);
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.product.update({
        where: { id: product.id },
        data: {
          ...(body.purchaseCost !== undefined ? { purchaseCost: body.purchaseCost } : {}),
          ...(body.priceFixed !== undefined ? { priceFixed: body.priceFixed } : {}),
          ...(body.priceMin !== undefined ? { priceMin: body.priceMin } : {}),
        },
      });
      const newSnap = body.priceFixed ?? body.priceMin;
      if (newSnap !== undefined) {
        await tx.productPriceHistory.create({
          data: { productId: product.id, price: newSnap, source: "PRICING_INTELLIGENCE" },
        });
      }
      return row;
    });

    res.json({ ok: true, product: updated });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 3. MULTI-LOCATION INVENTORY INTELLIGENCE
// ============================================================================

async function ensureDefaultWarehouse(sellerId: string, city?: string | null, state?: string | null) {
  let warehouses = await prisma.warehouseLocation.findMany({
    where: { sellerId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  if (warehouses.length === 0) {
    const created = await prisma.warehouseLocation.create({
      data: {
        sellerId,
        name: "Primary Fulfillment Center",
        code: "WH-MAIN",
        city: city || "Coimbatore",
        state: state || "Tamil Nadu",
        pincode: "641001",
        isDefault: true,
      },
    });
    warehouses = [created];
  }
  return warehouses;
}

router.get("/inventory", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const warehouses = await ensureDefaultWarehouse(seller.id, seller.city, seller.state);
    const defaultWh = warehouses[0];

    const [products, existingBalances, movements] = await Promise.all([
      prisma.product.findMany({
        where: { sellerId: seller.id },
        select: { id: true, name: true, stock: true, lowStockThreshold: true, status: true, hsnCode: true },
        orderBy: { name: "asc" },
      }),
      prisma.inventoryBalance.findMany({
        where: { warehouse: { sellerId: seller.id } },
        include: {
          warehouse: { select: { id: true, name: true, code: true, city: true } },
          product: { select: { id: true, name: true, stock: true, lowStockThreshold: true } },
        },
      }),
      prisma.stockMovement.findMany({
        where: { sellerId: seller.id },
        include: {
          product: { select: { id: true, name: true } },
          warehouse: { select: { id: true, name: true, code: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
    ]);

    // Backfill default warehouse balance rows for any seller product missing a balance row yet
    const balancedProductIds = new Set(existingBalances.map((b) => b.productId));
    const missingProducts = products.filter((p) => !balancedProductIds.has(p.id));
    if (missingProducts.length > 0) {
      await Promise.all(
        missingProducts.map((p) =>
          prisma.inventoryBalance.create({
            data: {
              warehouseId: defaultWh.id,
              productId: p.id,
              availableQty: p.stock ?? 0,
              reservedQty: 0,
              damagedQty: 0,
              reorderThreshold: p.lowStockThreshold || 5,
            },
          })
        )
      );
    }

    const balances =
      missingProducts.length > 0
        ? await prisma.inventoryBalance.findMany({
            where: { warehouse: { sellerId: seller.id } },
            include: {
              warehouse: { select: { id: true, name: true, code: true, city: true } },
              product: { select: { id: true, name: true, stock: true, lowStockThreshold: true } },
            },
          })
        : existingBalances;

    const lowStockAlerts = balances.filter((b) => b.availableQty <= b.reorderThreshold);

    res.json({
      warehouses,
      balances,
      lowStockAlerts,
      movements,
      products,
    });
  } catch (err) {
    next(err);
  }
});

const warehouseSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(20).toUpperCase(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/),
  address: z.string().max(300).optional(),
  isDefault: z.boolean().default(false),
});

router.post("/inventory/warehouses", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = warehouseSchema.parse(req.body);

    const created = await prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.warehouseLocation.updateMany({ where: { sellerId: seller.id }, data: { isDefault: false } });
      }
      return tx.warehouseLocation.create({
        data: { ...data, sellerId: seller.id },
      });
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

const adjustStockSchema = z.object({
  warehouseId: z.string().min(1),
  productId: z.string().min(1),
  deltaQty: z.number().int(),
  movementType: z.enum(["RESTOCK", "DAMAGE", "RECONCILE", "RESERVE", "RELEASE"]),
  reorderThreshold: z.number().int().min(0).optional(),
  note: z.string().max(300).optional(),
});

router.post("/inventory/adjust", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const body = adjustStockSchema.parse(req.body);

    const [warehouse, product] = await Promise.all([
      prisma.warehouseLocation.findUnique({ where: { id: body.warehouseId } }),
      prisma.product.findUnique({ where: { id: body.productId } }),
    ]);
    if (!warehouse || warehouse.sellerId !== seller.id) {
      return res.status(404).json({ error: "Warehouse not found" });
    }
    if (!product || product.sellerId !== seller.id) {
      return res.status(404).json({ error: "Product not found" });
    }

    const updatedBalance = await prisma.$transaction(async (tx) => {
      const existing = await tx.inventoryBalance.findFirst({
        where: { warehouseId: warehouse.id, productId: product.id, variantId: null },
      });
      const prevAvail = existing?.availableQty ?? (product.stock ?? 0);
      const prevReserved = existing?.reservedQty ?? 0;
      const prevDamaged = existing?.damagedQty ?? 0;

      let nextAvail = prevAvail;
      let nextReserved = prevReserved;
      let nextDamaged = prevDamaged;

      if (body.movementType === "RESTOCK") {
        nextAvail = Math.max(0, prevAvail + body.deltaQty);
      } else if (body.movementType === "DAMAGE") {
        const dmg = Math.abs(body.deltaQty);
        nextAvail = Math.max(0, prevAvail - dmg);
        nextDamaged = prevDamaged + dmg;
      } else if (body.movementType === "RESERVE") {
        const rsv = Math.min(prevAvail, Math.abs(body.deltaQty));
        nextAvail = prevAvail - rsv;
        nextReserved = prevReserved + rsv;
      } else if (body.movementType === "RELEASE") {
        const rel = Math.min(prevReserved, Math.abs(body.deltaQty));
        nextReserved = prevReserved - rel;
        nextAvail = prevAvail + rel;
      } else {
        // RECONCILE: treat deltaQty as absolute delta to available
        nextAvail = Math.max(0, prevAvail + body.deltaQty);
      }

      const bal = existing
        ? await tx.inventoryBalance.update({
            where: { id: existing.id },
            data: {
              availableQty: nextAvail,
              reservedQty: nextReserved,
              damagedQty: nextDamaged,
              ...(body.reorderThreshold !== undefined ? { reorderThreshold: body.reorderThreshold } : {}),
            },
          })
        : await tx.inventoryBalance.create({
            data: {
              warehouseId: warehouse.id,
              productId: product.id,
              availableQty: nextAvail,
              reservedQty: nextReserved,
              damagedQty: nextDamaged,
              reorderThreshold: body.reorderThreshold ?? product.lowStockThreshold ?? 5,
            },
          });

      await tx.stockMovement.create({
        data: {
          sellerId: seller.id,
          warehouseId: warehouse.id,
          productId: product.id,
          changeQty: body.deltaQty,
          movementType: body.movementType,
          note: body.note ?? null,
        },
      });

      const allWh = await tx.inventoryBalance.findMany({
        where: { productId: product.id, variantId: null },
        select: { availableQty: true },
      });
      const totalAvail = allWh.reduce((s, r) => s + r.availableQty, 0);
      await tx.product.update({
        where: { id: product.id },
        data: {
          stock: totalAvail,
          ...(body.reorderThreshold !== undefined ? { lowStockThreshold: body.reorderThreshold } : {}),
        },
      });

      return { bal, totalAvail };
    });

    if (updatedBalance.totalAvail > 0) {
      checkBackInStock(product.id).catch(() => undefined);
    } else {
      checkLowStock(product.id).catch(() => undefined);
    }

    res.json({ ok: true, balance: updatedBalance.bal, totalProductStock: updatedBalance.totalAvail });
  } catch (err) {
    next(err);
  }
});

const reconcileSchema = z.object({
  entries: z
    .array(
      z.object({
        productId: z.string().min(1),
        warehouseId: z.string().optional(),
        countedAvailableQty: z.number().int().min(0),
        damagedQty: z.number().int().min(0).optional(),
        reorderThreshold: z.number().int().min(0).optional(),
        note: z.string().max(300).optional(),
      })
    )
    .min(1)
    .max(200),
});

router.post("/inventory/reconcile", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const body = reconcileSchema.parse(req.body);
    const warehouses = await ensureDefaultWarehouse(seller.id, seller.city, seller.state);
    const defaultWhId = warehouses[0].id;
    const validWhIds = new Set(warehouses.map((w) => w.id));

    const results = await prisma.$transaction(async (tx) => {
      let updatedCount = 0;
      for (const entry of body.entries) {
        const product = await tx.product.findUnique({ where: { id: entry.productId } });
        if (!product || product.sellerId !== seller.id) continue;
        const targetWhId = entry.warehouseId && validWhIds.has(entry.warehouseId) ? entry.warehouseId : defaultWhId;
        const existing = await tx.inventoryBalance.findFirst({
          where: { warehouseId: targetWhId, productId: product.id, variantId: null },
        });
        const prevQty = existing?.availableQty ?? (product.stock ?? 0);
        const diff = entry.countedAvailableQty - prevQty;

        if (existing) {
          await tx.inventoryBalance.update({
            where: { id: existing.id },
            data: {
              availableQty: entry.countedAvailableQty,
              ...(entry.damagedQty !== undefined ? { damagedQty: entry.damagedQty } : {}),
              ...(entry.reorderThreshold !== undefined ? { reorderThreshold: entry.reorderThreshold } : {}),
            },
          });
        } else {
          await tx.inventoryBalance.create({
            data: {
              warehouseId: targetWhId,
              productId: product.id,
              availableQty: entry.countedAvailableQty,
              damagedQty: entry.damagedQty ?? 0,
              reorderThreshold: entry.reorderThreshold ?? product.lowStockThreshold ?? 5,
            },
          });
        }

        await tx.stockMovement.create({
          data: {
            sellerId: seller.id,
            warehouseId: targetWhId,
            productId: product.id,
            changeQty: diff,
            movementType: "RECONCILE",
            note: entry.note || `Physical reconciliation (${prevQty} → ${entry.countedAvailableQty})`,
          },
        });

        const totalRows = await tx.inventoryBalance.findMany({
          where: { productId: product.id, variantId: null },
          select: { availableQty: true },
        });
        const totalAvail = totalRows.reduce((s, r) => s + r.availableQty, 0);
        await tx.product.update({ where: { id: product.id }, data: { stock: totalAvail } });
        updatedCount += 1;
      }
      return updatedCount;
    });

    res.json({ ok: true, updatedCount: results });
  } catch (err) {
    next(err);
  }
});

export default router;
