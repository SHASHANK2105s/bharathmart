import { randomUUID } from "crypto";
import { Router } from "express";
import { z } from "zod";
import { Prisma, ProductRelationType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth, requireRole, requireVerifiedBuyer } from "../middleware/auth";
import { notify } from "../lib/notify";
import { auditLogger } from "../services/auditLogger.service";
import { resolveEffectiveUnitPrice, validateMoq } from "../utils/b2bPricing";
import { toPaise, percentOfPaise, roundInr } from "../utils/money";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";
import { recordOrderCaptureLedger, recordImmutableLedgerEntry } from "../services/ledger.service";
import { recordCheckoutReservationInTx } from "../services/stockReservation.service";

const router = Router();

const DEFAULT_PLANS = [
  {
    planCode: "BUYER_FREE",
    targetRole: "BUYER",
    displayName: "Buyer Standard (Free)",
    priceInr: 0,
    durationDays: 365,
    leadCreditsPerMonth: 0,
    featuresJson: { rfqsPerMonth: 10, savedCarts: 5, installationAddons: true },
  },
  {
    planCode: "BUYER_BUSINESS",
    targetRole: "BUYER",
    displayName: "Business Procurement Plus",
    priceInr: 2499,
    durationDays: 365,
    leadCreditsPerMonth: 0,
    featuresJson: { rfqsPerMonth: 100, savedCarts: 50, departmentApprovals: true, paymentTermsEligible: true },
  },
  {
    planCode: "BUYER_ENTERPRISE",
    targetRole: "BUYER",
    displayName: "Enterprise Supply Chain",
    priceInr: 9999,
    durationDays: 365,
    leadCreditsPerMonth: 0,
    featuresJson: { unlimitedRfqs: true, multiLevelApprovals: true, contractPricing: true, dedicatedAm: true },
  },
  {
    planCode: "SELLER_FREE",
    targetRole: "SELLER",
    displayName: "Seller Starter (Free)",
    priceInr: 0,
    durationDays: 365,
    leadCreditsPerMonth: 5,
    featuresJson: { maxProducts: 25, bulkUpload: false, analytics: "BASIC" },
  },
  {
    planCode: "SELLER_PROFESSIONAL",
    targetRole: "SELLER",
    displayName: "Seller Professional",
    priceInr: 4999,
    durationDays: 365,
    leadCreditsPerMonth: 60,
    featuresJson: { maxProducts: 500, bulkUpload: true, locationPricing: true, analytics: "ADVANCED" },
  },
  {
    planCode: "SELLER_ENTERPRISE",
    targetRole: "SELLER",
    displayName: "Seller Enterprise",
    priceInr: 14999,
    durationDays: 365,
    leadCreditsPerMonth: 300,
    featuresJson: { unlimitedProducts: true, apiKeys: true, warehouseOps: true, prioritySupport: true },
  },
  {
    planCode: "PROVIDER_FREE",
    targetRole: "SERVICE_PROVIDER",
    displayName: "Service Provider Free Listing",
    priceInr: 0,
    durationDays: 365,
    leadCreditsPerMonth: 3,
    featuresJson: { maxServices: 10, maxTechnicians: 3, amcContracts: false },
  },
  {
    planCode: "PROVIDER_PROFESSIONAL",
    targetRole: "SERVICE_PROVIDER",
    displayName: "Service Provider Professional",
    priceInr: 3999,
    durationDays: 365,
    leadCreditsPerMonth: 45,
    featuresJson: { maxServices: 100, maxTechnicians: 25, amcContracts: true, slaReports: true },
  },
  {
    planCode: "PROVIDER_ENTERPRISE",
    targetRole: "SERVICE_PROVIDER",
    displayName: "Service Provider Enterprise",
    priceInr: 11999,
    durationDays: 365,
    leadCreditsPerMonth: 200,
    featuresJson: { unlimitedServices: true, unlimitedTechnicians: true, apiWebhooks: true, priorityDispatch: true },
  },
];

const ECOMMERCE_2027_CHECKLIST_DEFAULTS = [
  {
    ruleRef: "CPR-2027-DARK-PATTERNS",
    title: "Prohibition of Dark Patterns (CCPA Guidelines / 2026 Amendment): no pre-checked hidden add-ons, false scarcity, or drip pricing",
    category: "DARK_PATTERNS",
    systemControlStatus: "IMPLEMENTED",
  },
  {
    ruleRef: "CPR-2027-SPONSORED-DISCLOSURE",
    title: "Clear & Prominent Disclosure of Sponsored Products and Sponsored Services distinct from organic ranking",
    category: "SPONSORED_DISCLOSURE",
    systemControlStatus: "IMPLEMENTED",
  },
  {
    ruleRef: "CPR-2027-SELLER-IDENTITY",
    title: "Mandatory display of Seller / Service Provider legal name, verified status, country of origin, GST/contact & grievance details",
    category: "SELLER_IDENTITY",
    systemControlStatus: "IMPLEMENTED",
  },
  {
    ruleRef: "CPR-2027-GRIEVANCE-SLA",
    title: "Grievance Officer acknowledgement <= 48h and resolution <= 30 days tracked via Support & Compliance queues",
    category: "GRIEVANCE_SLA",
    systemControlStatus: "IMPLEMENTED",
  },
  {
    ruleRef: "CPR-2027-REFUND-CANCELLATION",
    title: "Pre-dispatch cancellation refund reversal, non-restrictive return/service cancellation terms & transparent fees",
    category: "CANCELLATION_PARITY",
    systemControlStatus: "IMPLEMENTED",
  },
  {
    ruleRef: "CPR-2027-LEGAL-COUNSEL-AUDIT",
    title: "Formal external Indian legal counsel signoff on 2026 Consumer Protection (E-Commerce) Amendment (effective 1 Jan 2027)",
    category: "SERVICE_LIABILITY",
    systemControlStatus: "MANUAL_POLICY",
  },
];

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

// ============================================================================
// 1. UNIFIED CATALOGUE ECOSYSTEM (SPARES, ACCESSORIES, BUNDLES, SERVICE ADDONS)
// ============================================================================

router.get("/products/:id/ecosystem", async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        categoryId: true,
        productType: true,
        modelNumber: true,
        isCustomizable: true,
        installationAvailable: true,
        deliveryEstimateDays: true,
        specs: true,
      },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const [relations, serviceAddons, categoryAttributes] = await Promise.all([
      prisma.productRelation.findMany({
        where: { sourceProductId: product.id },
        include: {
          relatedProduct: {
            select: {
              id: true,
              name: true,
              priceFixed: true,
              priceMin: true,
              stock: true,
              images: true,
              productType: true,
              modelNumber: true,
              seller: { select: { id: true, companyName: true, accountType: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.productServiceAddon.findMany({
        where: { productId: product.id },
        include: {
          serviceListing: {
            include: {
              category: { select: { id: true, name: true, slug: true } },
              provider: { select: { id: true, businessName: true, verificationStatus: true, avgRating: true, city: true } },
            },
          },
        },
      }),
      prisma.categoryAttribute.findMany({
        where: { categoryId: product.categoryId },
        orderBy: { sortOrder: "asc" },
      }),
    ]);

    res.json({
      product,
      compatibleSpares: relations.filter((r) => r.relationType === "COMPATIBLE_SPARE"),
      accessories: relations.filter((r) => r.relationType === "ACCESSORY"),
      bundleComponents: relations.filter((r) => r.relationType === "BUNDLE_COMPONENT"),
      replacements: relations.filter((r) => r.relationType === "REPLACEMENT"),
      recommended: relations.filter((r) => r.relationType === "RECOMMENDED" || r.relationType === "PREREQUISITE"),
      serviceAddons,
      categoryAttributes,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/products/:id/relations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: { userId: true } } },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "CATALOGUE_MANAGER"].includes(req.user!.role);
    if (product.seller.userId !== req.user!.id && !isAdmin) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const body = z
      .object({
        relatedProductId: z.string().min(1),
        relationType: z.nativeEnum(ProductRelationType),
        bundleQuantity: z.coerce.number().int().min(1).max(1000).default(1),
        bundleDiscountPct: z.coerce.number().min(0).max(80).default(0),
        compatibilityNote: z.string().max(300).optional().nullable(),
      })
      .parse(req.body);
    if (body.relatedProductId === product.id) {
      return res.status(400).json({ error: "Cannot relate product to itself" });
    }
    const rel = await prisma.productRelation.upsert({
      where: {
        sourceProductId_relatedProductId_relationType: {
          sourceProductId: product.id,
          relatedProductId: body.relatedProductId,
          relationType: body.relationType,
        },
      },
      update: {
        bundleQuantity: body.bundleQuantity,
        bundleDiscountPct: body.bundleDiscountPct,
        compatibilityNote: body.compatibilityNote ?? null,
      },
      create: {
        sourceProductId: product.id,
        relatedProductId: body.relatedProductId,
        relationType: body.relationType,
        bundleQuantity: body.bundleQuantity,
        bundleDiscountPct: body.bundleDiscountPct,
        compatibilityNote: body.compatibilityNote ?? null,
      },
      include: { relatedProduct: { select: { id: true, name: true, productType: true, priceFixed: true } } },
    });
    res.status(201).json(rel);
  } catch (err) {
    next(err);
  }
});

router.delete("/products/:id/relations/:relationId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: { userId: true } } },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "CATALOGUE_MANAGER"].includes(req.user!.role);
    if (product.seller.userId !== req.user!.id && !isAdmin) return res.status(403).json({ error: "Forbidden" });
    await prisma.productRelation.deleteMany({
      where: { id: req.params.relationId, sourceProductId: product.id },
    });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

router.post("/products/:id/service-addons", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: { userId: true } } },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "CATALOGUE_MANAGER"].includes(req.user!.role);
    if (product.seller.userId !== req.user!.id && !isAdmin) return res.status(403).json({ error: "Forbidden" });

    const body = z
      .object({
        serviceListingId: z.string().min(1),
        addonType: z.enum(["INSTALLATION", "COMMISSIONING", "AMC", "INSPECTION", "SPARES_FITMENT"]).default("INSTALLATION"),
        bundlePriceInr: z.coerce.number().min(0).optional().nullable(),
        isRequired: z.boolean().default(false),
      })
      .parse(req.body);

    const svc = await prisma.serviceListing.findUnique({ where: { id: body.serviceListingId } });
    if (!svc) return res.status(404).json({ error: "Service listing not found" });

    // Dark-pattern safeguard (Consumer Protection Rules 2026/2027): never auto-check optional paid add-ons
    const addon = await prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id: product.id },
        data: { installationAvailable: true },
      });
      return tx.productServiceAddon.upsert({
        where: {
          productId_serviceListingId_addonType: {
            productId: product.id,
            serviceListingId: svc.id,
            addonType: body.addonType,
          },
        },
        update: {
          bundlePriceInr: body.bundlePriceInr ?? null,
          isRequired: body.isRequired,
          isDefaultChecked: false,
        },
        create: {
          productId: product.id,
          serviceListingId: svc.id,
          addonType: body.addonType,
          bundlePriceInr: body.bundlePriceInr ?? null,
          isRequired: body.isRequired,
          isDefaultChecked: false,
        },
        include: { serviceListing: { select: { id: true, title: true, basePrice: true } } },
      });
    });

    res.status(201).json(addon);
  } catch (err) {
    next(err);
  }
});

router.post("/products/:id/validate-specs", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const specsInput = (req.body?.specs && typeof req.body.specs === "object" ? req.body.specs : product.specs || {}) as Record<string, any>;
    const attrs = await prisma.categoryAttribute.findMany({ where: { categoryId: product.categoryId } });

    const errors: string[] = [];
    for (const a of attrs) {
      const val = specsInput[a.key] ?? specsInput[a.label];
      if (a.isRequired && (val === undefined || val === null || String(val).trim() === "")) {
        errors.push(`Missing required attribute "${a.label}" (${a.key})`);
        continue;
      }
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        if (a.dataType === "NUMBER" && !Number.isFinite(Number(val))) {
          errors.push(`Attribute "${a.label}" must be a valid number`);
        }
        if (a.dataType === "SELECT" && a.options.length > 0 && !a.options.includes(String(val))) {
          errors.push(`Attribute "${a.label}" must be one of: ${a.options.join(", ")}`);
        }
      }
    }
    res.json({ valid: errors.length === 0, errors, attributesChecked: attrs.length });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 2. SAVED CARTS & UNIFIED PRODUCT + SERVICE CHECKOUT
// ============================================================================

router.get("/saved-carts", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const list = await prisma.savedCart.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

router.post("/saved-carts", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().trim().min(1).max(120),
        notes: z.string().max(400).optional(),
        items: z
          .array(
            z.object({
              productId: z.string().min(1),
              quantity: z.coerce.number().int().positive(),
              variantId: z.string().optional().nullable(),
            })
          )
          .optional(),
      })
      .parse(req.body);

    let itemsToSave = body.items;
    if (!itemsToSave || itemsToSave.length === 0) {
      const cart = await prisma.cart.findUnique({
        where: { userId: req.user!.id },
        include: { items: true },
      });
      if (!cart || cart.items.length === 0) {
        return res.status(400).json({ error: "No items provided and active cart is empty" });
      }
      itemsToSave = cart.items.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        variantId: it.variantId,
      }));
    }

    const saved = await prisma.savedCart.create({
      data: {
        userId: req.user!.id,
        name: body.name,
        notes: body.notes ?? null,
        itemsJson: itemsToSave as any,
      },
    });
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
});

router.post("/saved-carts/:id/restore", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const saved = await prisma.savedCart.findUnique({ where: { id: req.params.id } });
    if (!saved || saved.userId !== req.user!.id) return res.status(404).json({ error: "Saved cart not found" });
    const items = Array.isArray(saved.itemsJson) ? (saved.itemsJson as any[]) : [];
    const cart = await prisma.cart.upsert({
      where: { userId: req.user!.id },
      update: {},
      create: { userId: req.user!.id },
    });
    let restored = 0;
    for (const item of items) {
      const prod = await prisma.product.findUnique({ where: { id: item.productId } });
      if (!prod || prod.status !== "ACTIVE") continue;
      const existing = await prisma.cartItem.findFirst({
        where: { cartId: cart.id, productId: prod.id, variantId: item.variantId ?? null, offerId: null },
      });
      if (existing) {
        await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity: existing.quantity + (Number(item.quantity) || 1) } });
      } else {
        await prisma.cartItem.create({
          data: {
            cartId: cart.id,
            productId: prod.id,
            variantId: item.variantId ?? null,
            quantity: Number(item.quantity) || 1,
          },
        });
      }
      restored++;
    }
    res.json({ restored, savedCartId: saved.id });
  } catch (err) {
    next(err);
  }
});

router.delete("/saved-carts/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const saved = await prisma.savedCart.findUnique({ where: { id: req.params.id } });
    if (!saved || saved.userId !== req.user!.id) return res.status(404).json({ error: "Saved cart not found" });
    await prisma.savedCart.delete({ where: { id: saved.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Unified Product + Service Checkout (Product Order(s) + Linked ServiceBooking/WorkOrder under common MarketplaceTransaction)
const unifiedCheckoutSchema = z.object({
  addressId: z.string().min(1),
  paymentMethod: z.enum(["ONLINE", "COD", "UPI_DIRECT"]).default("ONLINE"),
  upiUtr: z.string().trim().min(6).max(60).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().int().positive(),
        variantId: z.string().optional().nullable(),
        giftWrap: z.boolean().optional(),
        giftMessage: z.string().trim().max(300).optional(),
      })
    )
    .default([]),
  serviceAddons: z
    .array(
      z.object({
        serviceListingId: z.string().min(1),
        linkedProductId: z.string().optional().nullable(),
        addonType: z.enum(["INSTALLATION", "COMMISSIONING", "AMC", "INSPECTION", "SPARES_FITMENT", "DIRECT"]).default("INSTALLATION"),
        preferredDate: z.coerce.date(),
        timeSlot: z.string().max(60).optional(),
        siteDetails: z.string().max(800).optional(),
      })
    )
    .default([]),
});

router.post("/unified-checkout", requireAuth, requireVerifiedBuyer, async (req: AuthedRequest, res, next) => {
  try {
    const data = unifiedCheckoutSchema.parse(req.body);
    if (data.items.length === 0 && data.serviceAddons.length === 0) {
      return res.status(400).json({ error: "At least one product or service must be included" });
    }
    const address = await prisma.address.findUnique({ where: { id: data.addressId } });
    if (!address || address.userId !== req.user!.id) {
      return res.status(404).json({ error: "Delivery/service address not found" });
    }

    if (data.paymentMethod === "UPI_DIRECT" && data.upiUtr) {
      const conflict = await prisma.order.findFirst({
        where: { razorpayPaymentId: `upi_${data.upiUtr}`, status: { notIn: ["CANCELLED", "REFUNDED"] } },
      });
      if (conflict) return res.status(409).json({ error: "Duplicate UPI UTR already submitted on another order." });
    }

    const isMockMode =
      process.env.NODE_ENV !== "production" && (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";

    const products = data.items.length
      ? await prisma.product.findMany({
          where: { id: { in: data.items.map((i) => i.productId) }, status: "ACTIVE" },
          include: { variants: true, seller: true },
        })
      : [];
    const prodMap = new Map(products.map((p) => [p.id, p]));

    const serviceListings = data.serviceAddons.length
      ? await prisma.serviceListing.findMany({
          where: { id: { in: data.serviceAddons.map((s) => s.serviceListingId) }, status: "ACTIVE" },
          include: { provider: true, category: true },
        })
      : [];
    const svcMap = new Map(serviceListings.map((s) => [s.id, s]));

    const bySeller = new Map<string, { sellerId: string; total: number; items: { productId: string; quantity: number; price: number; hsnCode: string | null; gstRatePercent: number }[] }>();
    let productGrand = 0;

    const buyerProfile = await prisma.buyerProfile.findUnique({ where: { userId: req.user!.id } });

    for (const line of data.items) {
      const prod = prodMap.get(line.productId);
      if (!prod) return res.status(404).json({ error: `Active product ${line.productId} not found` });
      if (prod.stock != null && prod.stock < line.quantity) {
        return res.status(400).json({ error: `Insufficient stock for "${prod.name}"` });
      }
      const moqRes = validateMoq({ productName: prod.name, productMoq: prod.moq, quantity: line.quantity });
      if (!moqRes.ok) return res.status(400).json({ error: moqRes.error });

      const variant = line.variantId ? prod.variants.find((v) => v.id === line.variantId) : undefined;
      const pricing = await resolveEffectiveUnitPrice({
        prisma,
        product: prod,
        variantPriceFixed: variant?.priceFixed,
        buyerProfileId: buyerProfile?.id,
        deliveryState: address.state,
        deliveryCity: address.city,
        quantity: line.quantity,
      });
      const lineSub = roundInr(pricing.unitPrice * line.quantity);
      productGrand = roundInr(productGrand + lineSub);

      if (!bySeller.has(prod.sellerId)) {
        bySeller.set(prod.sellerId, { sellerId: prod.sellerId, total: 0, items: [] });
      }
      const grp = bySeller.get(prod.sellerId)!;
      grp.total = roundInr(grp.total + lineSub);
      grp.items.push({
        productId: prod.id,
        quantity: line.quantity,
        price: pricing.unitPrice,
        hsnCode: prod.hsnCode,
        gstRatePercent: prod.gstRatePercent ?? 18,
      });
    }

    let serviceGrand = 0;
    for (const addon of data.serviceAddons) {
      const svc = svcMap.get(addon.serviceListingId);
      if (!svc) return res.status(404).json({ error: `Active service listing ${addon.serviceListingId} not found` });
      let unitSvcPrice = svc.basePrice + (svc.travelCharge || 0);
      if (addon.linkedProductId) {
        const linkedAddon = await prisma.productServiceAddon.findFirst({
          where: { productId: addon.linkedProductId, serviceListingId: svc.id },
        });
        if (linkedAddon?.bundlePriceInr != null) unitSvcPrice = linkedAddon.bundlePriceInr;
      }
      serviceGrand = roundInr(serviceGrand + unitSvcPrice);
    }

    const kind =
      data.items.length > 0 && data.serviceAddons.length > 0
        ? "HYBRID_PRODUCT_SERVICE"
        : data.items.length > 0
        ? "PRODUCT_ONLY"
        : "SERVICE_ONLY";

    const refCode = `TXN-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const grandTotal = roundInr(productGrand + serviceGrand);
    const paymentOrder =
      data.paymentMethod === "ONLINE" && !isMockMode ? await createPaymentOrder(grandTotal, refCode) : null;
    const paymentStatus =
      data.paymentMethod === "COD"
        ? "cod_pending"
        : data.paymentMethod === "UPI_DIRECT"
        ? data.upiUtr
          ? "upi_pending_verification"
          : "upi_awaiting_payment"
        : isMockMode
        ? `mock_paid:unified_${Date.now()}`
        : "pending";

    const dbPaymentMethod = data.paymentMethod === "COD" ? ("COD" as const) : ("ONLINE" as const);
    const result = await prisma.$transaction(async (tx) => {
      const txn = await tx.marketplaceTransaction.create({
        data: {
          referenceCode: refCode,
          buyerId: req.user!.id,
          transactionKind: kind,
          productTotal: productGrand,
          serviceTotal: serviceGrand,
          grandTotal: roundInr(productGrand + serviceGrand),
          paymentMethod: dbPaymentMethod,
          paymentStatus,
        },
      });

      const createdOrders = [];
      const groupId = randomUUID();
      for (const grp of bySeller.values()) {
        for (const it of grp.items) {
          const dec = await tx.product.updateMany({
            where: { id: it.productId, OR: [{ stock: null }, { stock: { gte: it.quantity } }] },
            data: { stock: { decrement: it.quantity } },
          });
          if (dec.count === 0) throw new Error(`Insufficient stock for product ${it.productId}`);
        }
        const ord = await tx.order.create({
          data: {
            buyerId: req.user!.id,
            sellerId: grp.sellerId,
            addressId: address.id,
            totalAmount: grp.total,
            paymentMethod: dbPaymentMethod,
            paymentStatus,
            razorpayOrderId: paymentOrder?.provider === "razorpay" ? paymentOrder.orderId : null,
            razorpayPaymentId: data.paymentMethod === "UPI_DIRECT" && data.upiUtr ? `upi_${data.upiUtr}` : null,
            checkoutGroupId: groupId,
            transactionRefId: txn.id,
            requestInstallation: data.serviceAddons.some((s) => s.addonType === "INSTALLATION"),
            items: { create: grp.items },
          },
          include: { items: true },
        });
        for (const it of grp.items) {
          await recordCheckoutReservationInTx(tx, {
            orderId: ord.id,
            userId: req.user!.id,
            sellerId: grp.sellerId,
            productId: it.productId,
            quantity: it.quantity,
            committedImmediately: true,
          });
        }
        createdOrders.push(ord);
      }

      const firstOrderId = createdOrders[0]?.id ?? null;
      const createdBookings = [];
      let idx = 1;
      for (const addon of data.serviceAddons) {
        const svc = svcMap.get(addon.serviceListingId)!;
        const suffix = `${Date.now().toString(36).toUpperCase().slice(-5)}${idx++}`;
        let svcPrice = svc.basePrice + (svc.travelCharge || 0);
        if (addon.linkedProductId) {
          const linkedAddon = await prisma.productServiceAddon.findFirst({
            where: { productId: addon.linkedProductId, serviceListingId: svc.id },
          });
          if (linkedAddon?.bundlePriceInr != null) svcPrice = linkedAddon.bundlePriceInr;
        }

        const booking = await tx.serviceBooking.create({
          data: {
            bookingNumber: `SBK-${suffix}`,
            transactionRefId: txn.id,
            linkedOrderId: firstOrderId,
            buyerId: req.user!.id,
            providerId: svc.providerId,
            serviceListingId: svc.id,
            bookingType: addon.addonType,
            preferredDate: addon.preferredDate,
            timeSlot: addon.timeSlot ?? "10:00 AM - 01:00 PM",
            serviceAddressJson: {
              street: address.line1 + (address.line2 ? `, ${address.line2}` : ""),
              city: address.city,
              state: address.state,
              pincode: address.pincode,
            },
            siteDetails: addon.siteDetails ?? null,
            pricingModel: svc.pricingModel,
            quotedTotal: svcPrice,
            advancePaid: data.paymentMethod === "ONLINE" && isMockMode ? svcPrice : 0,
            paymentMethod: dbPaymentMethod,
            paymentStatus,
            status: "ACCEPTED",
          },
        });
        const workOrder = await tx.serviceWorkOrder.create({
          data: {
            workOrderNumber: `WO-${suffix}`,
            bookingId: booking.id,
            providerId: svc.providerId,
            buyerId: req.user!.id,
            status: "ACCEPTED",
            scheduledAt: addon.preferredDate,
            scopeOfWork: svc.scopeOfWork,
            finalAmount: svcPrice,
            paymentStatus,
          },
        });
        createdBookings.push({ booking, workOrder });
      }

      return { transaction: txn, orders: createdOrders, serviceBookings: createdBookings };
    });

    if (paymentOrder?.provider === "razorpay" && paymentOrder.orderId) {
      await prisma.webhookEventLog
        .upsert({
          where: { idempotencyKey: `razorpay_intent:${paymentOrder.orderId}` },
          update: {
            payload: {
              scope: "UNIFIED_CHECKOUT",
              userId: req.user!.id,
              referenceCode: refCode,
              grandTotal,
            },
          },
          create: {
            provider: "RAZORPAY",
            eventId: paymentOrder.orderId,
            eventType: "PAYMENT_INTENT",
            signatureValid: true,
            idempotencyKey: `razorpay_intent:${paymentOrder.orderId}`,
            payloadHash: paymentOrder.orderId,
            status: "PENDING",
            payload: {
              scope: "UNIFIED_CHECKOUT",
              userId: req.user!.id,
              referenceCode: refCode,
              grandTotal,
            },
          },
        })
        .catch(() => undefined);
    }

    if (data.paymentMethod === "ONLINE" && isMockMode) {
      for (const ord of result.orders) {
        await recordOrderCaptureLedger({
          id: ord.id,
          buyerId: ord.buyerId,
          sellerId: ord.sellerId,
          totalAmount: ord.totalAmount,
          platformCommission: roundInr(ord.totalAmount * 0.05),
        }).catch(() => undefined);
      }
    }

    res.status(201).json({
      ...result,
      payment: paymentOrder
        ? {
            provider: paymentOrder.provider,
            requiresAction: true,
            orderId: paymentOrder.orderId,
            keyId: paymentOrder.keyId,
            amount: paymentOrder.amount,
            currency: paymentOrder.currency,
          }
        : { provider: data.paymentMethod.toLowerCase(), requiresAction: false },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/unified-checkout/:referenceCode/verify-payment", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        razorpayOrderId: z.string().min(1),
        razorpayPaymentId: z.string().min(1),
        razorpaySignature: z.string().min(1),
      })
      .parse(req.body);

    const txn = await prisma.marketplaceTransaction.findFirst({
      where: { referenceCode: req.params.referenceCode, buyerId: req.user!.id },
      include: { orders: true, serviceBookings: true },
    });
    if (!txn) return res.status(404).json({ error: "Marketplace transaction not found" });

    if (txn.paymentStatus.startsWith("razorpay_paid:") || txn.paymentStatus.startsWith("mock_paid:")) {
      return res.json({ verified: true, referenceCode: txn.referenceCode, paymentStatus: txn.paymentStatus });
    }

    const intentLog = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `razorpay_intent:${body.razorpayOrderId}` },
    });
    const intentPayload = (intentLog?.payload || {}) as Record<string, any>;
    const orderMatchesTxn = txn.orders.some((o) => o.razorpayOrderId === body.razorpayOrderId);
    const intentMatchesTxn =
      intentPayload.scope === "UNIFIED_CHECKOUT" &&
      intentPayload.userId === req.user!.id &&
      intentPayload.referenceCode === txn.referenceCode;
    if (!orderMatchesTxn && !intentMatchesTxn) {
      return res.status(400).json({ error: "Razorpay order does not belong to this marketplace transaction" });
    }

    const replayLog = await prisma.webhookEventLog.findFirst({
      where: {
        idempotencyKey: {
          in: [`razorpay_verified:${body.razorpayOrderId}`, `razorpay_payment:${body.razorpayPaymentId}`],
        },
      },
    });
    if (replayLog) {
      return res.status(409).json({ error: "Payment reference already redeemed" });
    }

    const valid = verifyPaymentSignature(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature);
    if (!valid) return res.status(400).json({ error: "Invalid payment verification signature" });

    const paidStatus = `razorpay_paid:${body.razorpayPaymentId}`;
    await prisma.$transaction(async (tx) => {
      await tx.webhookEventLog.createMany({
        data: [
          {
            provider: "RAZORPAY",
            eventId: body.razorpayOrderId,
            eventType: "PAYMENT_VERIFIED",
            signatureValid: true,
            idempotencyKey: `razorpay_verified:${body.razorpayOrderId}`,
            payloadHash: body.razorpayPaymentId,
            status: "PROCESSED",
            payload: { referenceCode: txn.referenceCode, userId: req.user!.id },
          },
          {
            provider: "RAZORPAY",
            eventId: body.razorpayPaymentId,
            eventType: "PAYMENT_CONSUMED",
            signatureValid: true,
            idempotencyKey: `razorpay_payment:${body.razorpayPaymentId}`,
            payloadHash: body.razorpayOrderId,
            status: "PROCESSED",
            payload: { referenceCode: txn.referenceCode, userId: req.user!.id },
          },
        ],
      });
      await tx.marketplaceTransaction.update({
        where: { id: txn.id },
        data: { paymentStatus: paidStatus },
      });
      await tx.order.updateMany({
        where: { transactionRefId: txn.id },
        data: { paymentStatus: paidStatus, razorpayOrderId: body.razorpayOrderId, razorpayPaymentId: body.razorpayPaymentId },
      });
      await tx.serviceBooking.updateMany({
        where: { transactionRefId: txn.id },
        data: { paymentStatus: paidStatus, paymentRef: body.razorpayPaymentId },
      });
      for (const b of txn.serviceBookings) {
        await tx.serviceWorkOrder.updateMany({ where: { bookingId: b.id }, data: { paymentStatus: paidStatus } });
      }
    });

    for (const ord of txn.orders) {
      await recordOrderCaptureLedger({
        id: ord.id,
        buyerId: ord.buyerId,
        sellerId: ord.sellerId,
        totalAmount: ord.totalAmount,
        platformCommission: roundInr(ord.totalAmount * 0.05),
      }).catch(() => undefined);
    }

    res.json({ verified: true, referenceCode: txn.referenceCode, paymentStatus: paidStatus });
  } catch (err) {
    next(err);
  }
});

router.get("/transactions/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const list = await prisma.marketplaceTransaction.findMany({
      where: { buyerId: req.user!.id },
      include: {
        orders: { include: { items: { include: { product: { select: { id: true, name: true } } } } } },
        serviceBookings: {
          include: {
            serviceListing: { select: { id: true, title: true } },
            workOrder: { select: { id: true, workOrderNumber: true, status: true, technicianId: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 3. B2B QUOTATION REVISIONS, MATRIX, PO FULFILMENT & BUSINESS PAYMENT TERMS
// ============================================================================

router.post("/b2b/quotations/:id/revise", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const q = await prisma.quotation.findUnique({
      where: { id: req.params.id },
      include: { inquiry: true, seller: true },
    });
    if (!q) return res.status(404).json({ error: "Quotation not found" });
    const isSeller = q.seller.userId === req.user!.id;
    const isBuyer = q.inquiry?.buyerId === req.user!.id;
    if (!isSeller && !isBuyer) return res.status(403).json({ error: "Forbidden" });

    const body = z
      .object({
        unitPrice: z.coerce.number().positive(),
        moq: z.coerce.number().int().positive().optional(),
        deliveryTimeDays: z.coerce.number().int().positive().optional(),
        taxRatePercent: z.coerce.number().min(0).max(28).optional(),
        shippingCost: z.coerce.number().min(0).optional(),
        warrantyMonths: z.coerce.number().int().min(0).max(120).optional(),
        paymentTerms: z.string().max(120).optional(),
        note: z.string().max(500).optional(),
      })
      .parse(req.body);

    const nextVersion = q.versionNumber + 1;
    const updated = await prisma.$transaction(async (tx) => {
      const rev = await tx.quotationRevision.create({
        data: {
          quotationId: q.id,
          versionNumber: nextVersion,
          actorId: req.user!.id,
          actorRole: isSeller ? "SELLER" : "BUYER",
          unitPrice: body.unitPrice,
          moq: body.moq ?? q.moq,
          deliveryDays: body.deliveryTimeDays ?? q.deliveryTimeDays,
          taxRatePercent: body.taxRatePercent ?? q.taxRatePercent,
          shippingCost: body.shippingCost ?? q.shippingCost,
          warrantyMonths: body.warrantyMonths ?? q.warrantyMonths,
          paymentTerms: body.paymentTerms ?? q.paymentTerms,
          note: body.note ?? null,
        },
      });
      const updatedQ = await tx.quotation.update({
        where: { id: q.id },
        data: {
          unitPrice: body.unitPrice,
          moq: body.moq ?? q.moq,
          deliveryTimeDays: body.deliveryTimeDays ?? q.deliveryTimeDays,
          taxRatePercent: body.taxRatePercent ?? q.taxRatePercent,
          shippingCost: body.shippingCost ?? q.shippingCost,
          warrantyMonths: body.warrantyMonths ?? q.warrantyMonths,
          paymentTerms: body.paymentTerms ?? q.paymentTerms,
          versionNumber: nextVersion,
        },
      });
      return { quotation: updatedQ, revision: rev };
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/b2b/quotations/:id/comparison-matrix", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const seed = await prisma.quotation.findUnique({ where: { id: req.params.id } });
    if (!seed) return res.status(404).json({ error: "Quotation not found" });
    const siblingWhere: Prisma.QuotationWhereInput = seed.inquiryId
      ? { inquiryId: seed.inquiryId }
      : seed.buyRequirementId
      ? { buyRequirementId: seed.buyRequirementId }
      : { id: seed.id };

    const peers = await prisma.quotation.findMany({
      where: siblingWhere,
      include: {
        seller: { select: { id: true, companyName: true, verificationStatus: true, trustBadgeTier: true, rating: true, city: true } },
        revisions: { orderBy: { versionNumber: "desc" } },
      },
      orderBy: { unitPrice: "asc" },
    });

    const matrix = peers.map((q) => {
      const gstPct = q.taxRatePercent ?? 18;
      const subtotal = q.unitPrice * q.moq;
      const landedTotal = roundInr(subtotal * (1 + gstPct / 100) + (q.shippingCost || 0) - (q.discountAmount || 0));
      return {
        quotationId: q.id,
        seller: q.seller,
        unitPrice: q.unitPrice,
        moq: q.moq,
        gstRatePercent: gstPct,
        shippingCost: q.shippingCost || 0,
        landedTotalForMoq: landedTotal,
        deliveryTimeDays: q.deliveryTimeDays,
        warrantyMonths: q.warrantyMonths ?? 12,
        paymentTerms: q.paymentTerms ?? "Advance",
        versionNumber: q.versionNumber,
        status: q.status,
      };
    });
    res.json(matrix);
  } catch (err) {
    next(err);
  }
});

router.get("/b2b/purchase-orders/seller", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.json([]);
    const pos = await prisma.buyerPurchaseOrder.findMany({
      where: { sellerId: seller.id },
      include: {
        buyerProfile: { select: { id: true, businessName: true, gstNo: true, city: true } },
        items: true,
        poShipments: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(pos);
  } catch (err) {
    next(err);
  }
});

router.post("/b2b/purchase-orders/:id/supplier-respond", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const po = await prisma.buyerPurchaseOrder.findUnique({ where: { id: req.params.id }, include: { buyerProfile: true } });
    if (!po || po.sellerId !== seller?.id) return res.status(404).json({ error: "Purchase Order not found" });

    const body = z
      .object({
        action: z.enum(["ACCEPT", "REQUEST_REVISION", "REJECT"]),
        note: z.string().max(500).optional(),
      })
      .parse(req.body);

    const updated = await prisma.buyerPurchaseOrder.update({
      where: { id: po.id },
      data: {
        supplierStatus: body.action === "ACCEPT" ? "ACCEPTED" : body.action === "REQUEST_REVISION" ? "REVISION_REQUESTED" : "REJECTED",
        supplierAcceptedAt: body.action === "ACCEPT" ? new Date() : po.supplierAcceptedAt,
        supplierRejectionNote: body.note ?? null,
        revisionNumber: body.action === "REQUEST_REVISION" ? { increment: 1 } : undefined,
      },
    });
    notify({
      userId: po.buyerProfile.userId,
      type: "ORDER_STATUS",
      message: `Supplier ${body.action} on Purchase Order ${po.poNumber}.`,
      link: "/dashboard/buyer?tab=procurement",
    }).catch(() => undefined);
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/b2b/purchase-orders/:id/shipments", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const po = await prisma.buyerPurchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { items: true, poShipments: true },
    });
    if (!po || po.sellerId !== seller?.id) return res.status(404).json({ error: "Purchase Order not found" });

    const body = z
      .object({
        carrier: z.string().min(2).max(80),
        trackingNumber: z.string().min(2).max(120),
        shippedQty: z.coerce.number().int().positive(),
        invoiceNumber: z.string().max(80).optional(),
      })
      .parse(req.body);

    const totalOrdered = po.items.reduce((s, it) => s + it.quantity, 0);
    const prevShipped = po.poShipments.reduce((s, sh) => s + sh.shippedQty, 0);
    const nextTotalShipped = prevShipped + body.shippedQty;
    const isFull = nextTotalShipped >= totalOrdered;

    const result = await prisma.$transaction(async (tx) => {
      const shp = await tx.purchaseOrderShipment.create({
        data: {
          purchaseOrderId: po.id,
          shipmentNumber: `POSHP-${po.poShipments.length + 1}`,
          carrier: body.carrier,
          trackingNumber: body.trackingNumber,
          shippedQty: body.shippedQty,
          invoiceNumber: body.invoiceNumber ?? null,
        },
      });
      const updatedPo = await tx.buyerPurchaseOrder.update({
        where: { id: po.id },
        data: {
          status: isFull ? "FULFILLED" : "PARTIALLY_FULFILLED",
          supplierStatus: isFull ? "FULFILLED" : "PARTIAL_FULFILLED",
        },
        include: { poShipments: true },
      });
      return { shipment: shp, purchaseOrder: updatedPo };
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/b2b/purchase-orders/:id/reconcile-invoice", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const po = await prisma.buyerPurchaseOrder.findUnique({
      where: { id: req.params.id },
      include: { buyerProfile: true, seller: true },
    });
    if (!po) return res.status(404).json({ error: "Purchase Order not found" });
    const allowed =
      po.buyerProfile.userId === req.user!.id ||
      po.seller.userId === req.user!.id ||
      ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(req.user!.role);
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    const body = z.object({ invoiceNumber: z.string().trim().min(2).max(80) }).parse(req.body);
    const updated = await prisma.buyerPurchaseOrder.update({
      where: { id: po.id },
      data: { invoiceReconciled: true, reconciledInvoiceNo: body.invoiceNumber },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/b2b/payment-terms", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const buyerProfile = await prisma.buyerProfile.findUnique({ where: { userId: req.user!.id } });
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(req.user!.role);
    if (!buyerProfile && !sellerProfile && !isAdmin) return res.json([]);

    const terms = await prisma.businessPaymentTermApproval.findMany({
      where: isAdmin
        ? {}
        : {
            OR: [
              ...(buyerProfile ? [{ buyerProfileId: buyerProfile.id }] : []),
              ...(sellerProfile ? [{ sellerId: sellerProfile.id }] : []),
            ],
          },
      include: {
        buyerProfile: { select: { id: true, businessName: true, verificationStatus: true } },
        seller: { select: { id: true, companyName: true, verificationStatus: true } },
      },
      orderBy: { updatedAt: "desc" },
    });
    res.json(terms);
  } catch (err) {
    next(err);
  }
});

router.post("/b2b/payment-terms/approve", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        buyerProfileId: z.string().min(1),
        sellerId: z.string().min(1),
        approvedTerms: z.array(z.enum(["ADVANCE", "FULL", "MILESTONE", "APPROVED_CREDIT", "PARTIAL"])).min(1),
        creditLimitInr: z.coerce.number().min(0).optional().nullable(),
        netDays: z.coerce.number().int().min(0).max(120).optional().nullable(),
        notes: z.string().max(400).optional(),
      })
      .parse(req.body);

    const seller = await prisma.sellerProfile.findUnique({ where: { id: body.sellerId } });
    const buyer = await prisma.buyerProfile.findUnique({ where: { id: body.buyerProfileId } });
    if (!seller || !buyer) return res.status(404).json({ error: "Seller or Buyer business profile not found" });

    const isSellerOwner = seller.userId === req.user!.id;
    const isFinanceAdmin = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(req.user!.role);
    if (!isSellerOwner && !isFinanceAdmin) return res.status(403).json({ error: "Forbidden" });

    if (seller.verificationStatus !== "VERIFIED" || buyer.verificationStatus !== "VERIFIED") {
      return res.status(400).json({
        error: "Configurable B2B payment terms require BOTH seller and buyer business profiles to be VERIFIED.",
      });
    }

    const row = await prisma.businessPaymentTermApproval.upsert({
      where: { buyerProfileId_sellerId: { buyerProfileId: buyer.id, sellerId: seller.id } },
      update: {
        approvedTerms: body.approvedTerms,
        creditLimitInr: body.creditLimitInr ?? null,
        netDays: body.netDays ?? null,
        status: "APPROVED",
        approvedById: req.user!.id,
        approvedAt: new Date(),
        notes: body.notes ?? null,
      },
      create: {
        buyerProfileId: buyer.id,
        sellerId: seller.id,
        approvedTerms: body.approvedTerms,
        creditLimitInr: body.creditLimitInr ?? null,
        netDays: body.netDays ?? null,
        status: "APPROVED",
        approvedById: req.user!.id,
        approvedAt: new Date(),
        notes: body.notes ?? null,
      },
    });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 4. MONETISATION PLANS, USAGE SUBSCRIPTIONS & SPONSORED SERVICE PLACEMENT
// ============================================================================

router.get("/monetisation/plans", async (_req, res, next) => {
  try {
    const dbPlans = await prisma.commercialPlanConfig.findMany({ where: { isActive: true } });
    const byCode = new Map(dbPlans.map((p) => [p.planCode, p]));
    for (const def of DEFAULT_PLANS) {
      if (!byCode.has(def.planCode)) byCode.set(def.planCode, def as any);
    }
    res.json(Array.from(byCode.values()));
  } catch (err) {
    next(err);
  }
});

router.get("/monetisation/subscriptions/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const subs = await prisma.commercialEntitlementSubscription.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
    });
    res.json(subs);
  } catch (err) {
    next(err);
  }
});

router.post("/monetisation/subscriptions/subscribe", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        targetRole: z.enum(["BUYER", "SELLER", "SERVICE_PROVIDER"]),
        planCode: z.string().min(2).max(80),
      })
      .parse(req.body);

    const dbPlan = await prisma.commercialPlanConfig.findUnique({ where: { planCode: body.planCode } });
    const plan = dbPlan || DEFAULT_PLANS.find((p) => p.planCode === body.planCode);
    if (!plan) return res.status(404).json({ error: "Plan not found" });

    const isMockMode =
      process.env.NODE_ENV !== "production" && (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";
    if (plan.priceInr > 0 && !isMockMode) {
      const paymentOrder = await createPaymentOrder(plan.priceInr, `sub_${body.planCode}_${req.user!.id.slice(-6)}`);
      if (paymentOrder?.orderId) {
        await prisma.webhookEventLog
          .upsert({
            where: { idempotencyKey: `razorpay_intent:${paymentOrder.orderId}` },
            update: {
              payload: {
                scope: "SUBSCRIPTION",
                userId: req.user!.id,
                targetRole: body.targetRole,
                planCode: plan.planCode,
                priceInr: plan.priceInr,
              },
            },
            create: {
              provider: "RAZORPAY",
              eventId: paymentOrder.orderId,
              eventType: "PAYMENT_INTENT",
              signatureValid: true,
              idempotencyKey: `razorpay_intent:${paymentOrder.orderId}`,
              payloadHash: paymentOrder.orderId,
              status: "PENDING",
              payload: {
                scope: "SUBSCRIPTION",
                userId: req.user!.id,
                targetRole: body.targetRole,
                planCode: plan.planCode,
                priceInr: plan.priceInr,
              },
            },
          })
          .catch(() => undefined);
      }
      return res.json({
        status: "PAYMENT_REQUIRED",
        requiresAction: true,
        targetRole: body.targetRole,
        planCode: plan.planCode,
        payment: paymentOrder,
      });
    }

    const now = new Date();
    const endsAt = new Date(now.getTime() + plan.durationDays * 86_400_000);
    const invoiceNumber = `SUB-INV-${Date.now().toString(36).toUpperCase()}`;

    const sub = await prisma.commercialEntitlementSubscription.upsert({
      where: { userId_targetRole: { userId: req.user!.id, targetRole: body.targetRole } },
      update: {
        planCode: plan.planCode,
        status: "ACTIVE",
        startsAt: now,
        endsAt,
        graceUntil: null,
        pricePaidInr: plan.priceInr,
        invoiceNumber,
        paymentRef: plan.priceInr > 0 ? `mock_sub_${Date.now()}` : null,
        cancelledAt: null,
      },
      create: {
        userId: req.user!.id,
        targetRole: body.targetRole,
        planCode: plan.planCode,
        status: "ACTIVE",
        startsAt: now,
        endsAt,
        pricePaidInr: plan.priceInr,
        invoiceNumber,
        paymentRef: plan.priceInr > 0 ? `mock_sub_${Date.now()}` : null,
      },
    });
    res.json(sub);
  } catch (err) {
    next(err);
  }
});

router.post("/monetisation/subscriptions/verify-payment", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        targetRole: z.enum(["BUYER", "SELLER", "SERVICE_PROVIDER"]),
        planCode: z.string().min(2).max(80),
        razorpayOrderId: z.string().min(1),
        razorpayPaymentId: z.string().min(1),
        razorpaySignature: z.string().min(1),
      })
      .parse(req.body);

    const dbPlan = await prisma.commercialPlanConfig.findUnique({ where: { planCode: body.planCode } });
    const plan = dbPlan || DEFAULT_PLANS.find((p) => p.planCode === body.planCode);
    if (!plan) return res.status(404).json({ error: "Plan not found" });

    const intentLog = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `razorpay_intent:${body.razorpayOrderId}` },
    });
    const intentPayload = (intentLog?.payload || {}) as Record<string, any>;
    if (
      !intentLog ||
      intentPayload.scope !== "SUBSCRIPTION" ||
      intentPayload.userId !== req.user!.id ||
      intentPayload.targetRole !== body.targetRole ||
      intentPayload.planCode !== plan.planCode
    ) {
      return res.status(400).json({ error: "Razorpay order does not match this subscription intent" });
    }

    const replayLog = await prisma.webhookEventLog.findFirst({
      where: {
        idempotencyKey: {
          in: [`razorpay_verified:${body.razorpayOrderId}`, `razorpay_payment:${body.razorpayPaymentId}`],
        },
      },
    });
    if (replayLog) {
      return res.status(409).json({ error: "Payment reference already redeemed" });
    }

    if (!verifyPaymentSignature(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature)) {
      return res.status(400).json({ error: "Invalid payment signature" });
    }

    const now = new Date();
    const endsAt = new Date(now.getTime() + plan.durationDays * 86_400_000);
    const invoiceNumber = `SUB-INV-${Date.now().toString(36).toUpperCase()}`;
    const sub = await prisma.$transaction(async (tx) => {
      await tx.webhookEventLog.createMany({
        data: [
          {
            provider: "RAZORPAY",
            eventId: body.razorpayOrderId,
            eventType: "PAYMENT_VERIFIED",
            signatureValid: true,
            idempotencyKey: `razorpay_verified:${body.razorpayOrderId}`,
            payloadHash: body.razorpayPaymentId,
            status: "PROCESSED",
            payload: { userId: req.user!.id, targetRole: body.targetRole, planCode: plan.planCode },
          },
          {
            provider: "RAZORPAY",
            eventId: body.razorpayPaymentId,
            eventType: "PAYMENT_CONSUMED",
            signatureValid: true,
            idempotencyKey: `razorpay_payment:${body.razorpayPaymentId}`,
            payloadHash: body.razorpayOrderId,
            status: "PROCESSED",
            payload: { userId: req.user!.id, targetRole: body.targetRole, planCode: plan.planCode },
          },
        ],
      });
      return tx.commercialEntitlementSubscription.upsert({
        where: { userId_targetRole: { userId: req.user!.id, targetRole: body.targetRole } },
        update: {
          planCode: plan.planCode,
          status: "ACTIVE",
          startsAt: now,
          endsAt,
          graceUntil: null,
          pricePaidInr: plan.priceInr,
          invoiceNumber,
          paymentRef: body.razorpayPaymentId,
          cancelledAt: null,
        },
        create: {
          userId: req.user!.id,
          targetRole: body.targetRole,
          planCode: plan.planCode,
          status: "ACTIVE",
          startsAt: now,
          endsAt,
          pricePaidInr: plan.priceInr,
          invoiceNumber,
          paymentRef: body.razorpayPaymentId,
        },
      });
    });
    res.json(sub);
  } catch (err) {
    next(err);
  }
});

router.post("/monetisation/subscriptions/cancel", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z.object({ targetRole: z.enum(["BUYER", "SELLER", "SERVICE_PROVIDER"]) }).parse(req.body);
    const existing = await prisma.commercialEntitlementSubscription.findUnique({
      where: { userId_targetRole: { userId: req.user!.id, targetRole: body.targetRole } },
    });
    if (!existing) return res.status(404).json({ error: "No active subscription found" });
    const graceUntil = new Date(Date.now() + 7 * 86_400_000);
    const updated = await prisma.commercialEntitlementSubscription.update({
      where: { id: existing.id },
      data: { status: "GRACE_PERIOD", cancelledAt: new Date(), graceUntil },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/monetisation/sponsored-services", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        serviceListingId: z.string().min(1),
        planType: z.enum(["SEARCH_TOP", "CATEGORY_FEATURED"]).default("SEARCH_TOP"),
        days: z.coerce.number().int().min(1).max(90).default(7),
      })
      .parse(req.body);

    const provider = await prisma.serviceProviderProfile.findUnique({ where: { userId: req.user!.id } });
    const listing = await prisma.serviceListing.findUnique({ where: { id: body.serviceListingId } });
    if (!provider || !listing || listing.providerId !== provider.id) {
      return res.status(404).json({ error: "Service listing not owned by provider" });
    }
    const isMockMode =
      process.env.NODE_ENV !== "production" && (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";
    const amountPaid = body.days * (body.planType === "CATEGORY_FEATURED" ? 299 : 199);
    if (!isMockMode) {
      const paymentOrder = await createPaymentOrder(amountPaid, `sboost_${listing.id.slice(-8)}`);
      if (paymentOrder?.orderId) {
        await prisma.webhookEventLog
          .upsert({
            where: { idempotencyKey: `razorpay_intent:${paymentOrder.orderId}` },
            update: {
              payload: {
                scope: "SPONSORED_SERVICE",
                userId: req.user!.id,
                serviceListingId: listing.id,
                planType: body.planType,
                days: body.days,
                amountPaid,
              },
            },
            create: {
              provider: "RAZORPAY",
              eventId: paymentOrder.orderId,
              eventType: "PAYMENT_INTENT",
              signatureValid: true,
              idempotencyKey: `razorpay_intent:${paymentOrder.orderId}`,
              payloadHash: paymentOrder.orderId,
              status: "PENDING",
              payload: {
                scope: "SPONSORED_SERVICE",
                userId: req.user!.id,
                serviceListingId: listing.id,
                planType: body.planType,
                days: body.days,
                amountPaid,
              },
            },
          })
          .catch(() => undefined);
      }
      return res.json({
        status: "PAYMENT_REQUIRED",
        requiresAction: true,
        serviceListingId: listing.id,
        planType: body.planType,
        days: body.days,
        amountPaid,
        payment: paymentOrder,
      });
    }
    const endAt = new Date(Date.now() + body.days * 86_400_000);

    const boost = await prisma.$transaction(async (tx) => {
      const b = await tx.sponsoredServiceBoost.create({
        data: {
          serviceListingId: listing.id,
          providerId: provider.id,
          planType: body.planType,
          amountPaid,
          disclosureLabel: "Sponsored Service",
          status: "ACTIVE",
          endAt,
        },
      });
      await tx.serviceListing.update({
        where: { id: listing.id },
        data: { isSponsored: true, sponsoredUntil: endAt },
      });
      return b;
    });
    res.status(201).json(boost);
  } catch (err) {
    next(err);
  }
});

router.post("/monetisation/sponsored-services/verify-payment", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        serviceListingId: z.string().min(1),
        planType: z.enum(["SEARCH_TOP", "CATEGORY_FEATURED"]).default("SEARCH_TOP"),
        days: z.coerce.number().int().min(1).max(90).default(7),
        razorpayOrderId: z.string().min(1),
        razorpayPaymentId: z.string().min(1),
        razorpaySignature: z.string().min(1),
      })
      .parse(req.body);

    const provider = await prisma.serviceProviderProfile.findUnique({ where: { userId: req.user!.id } });
    const listing = await prisma.serviceListing.findUnique({ where: { id: body.serviceListingId } });
    if (!provider || !listing || listing.providerId !== provider.id) {
      return res.status(404).json({ error: "Service listing not owned by provider" });
    }

    const intentLog = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `razorpay_intent:${body.razorpayOrderId}` },
    });
    const intentPayload = (intentLog?.payload || {}) as Record<string, any>;
    if (
      !intentLog ||
      intentPayload.scope !== "SPONSORED_SERVICE" ||
      intentPayload.userId !== req.user!.id ||
      intentPayload.serviceListingId !== listing.id ||
      intentPayload.planType !== body.planType ||
      Number(intentPayload.days) !== body.days
    ) {
      return res.status(400).json({ error: "Razorpay order does not match this sponsored service boost intent" });
    }

    const replayLog = await prisma.webhookEventLog.findFirst({
      where: {
        idempotencyKey: {
          in: [`razorpay_verified:${body.razorpayOrderId}`, `razorpay_payment:${body.razorpayPaymentId}`],
        },
      },
    });
    if (replayLog) {
      return res.status(409).json({ error: "Payment reference already redeemed" });
    }

    if (!verifyPaymentSignature(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature)) {
      return res.status(400).json({ error: "Invalid payment signature" });
    }

    const endAt = new Date(Date.now() + body.days * 86_400_000);
    const amountPaid = body.days * (body.planType === "CATEGORY_FEATURED" ? 299 : 199);
    const boost = await prisma.$transaction(async (tx) => {
      await tx.webhookEventLog.createMany({
        data: [
          {
            provider: "RAZORPAY",
            eventId: body.razorpayOrderId,
            eventType: "PAYMENT_VERIFIED",
            signatureValid: true,
            idempotencyKey: `razorpay_verified:${body.razorpayOrderId}`,
            payloadHash: body.razorpayPaymentId,
            status: "PROCESSED",
            payload: { userId: req.user!.id, serviceListingId: listing.id },
          },
          {
            provider: "RAZORPAY",
            eventId: body.razorpayPaymentId,
            eventType: "PAYMENT_CONSUMED",
            signatureValid: true,
            idempotencyKey: `razorpay_payment:${body.razorpayPaymentId}`,
            payloadHash: body.razorpayOrderId,
            status: "PROCESSED",
            payload: { userId: req.user!.id, serviceListingId: listing.id },
          },
        ],
      });
      const b = await tx.sponsoredServiceBoost.create({
        data: {
          serviceListingId: listing.id,
          providerId: provider.id,
          planType: body.planType,
          amountPaid,
          disclosureLabel: "Sponsored Service",
          status: "ACTIVE",
          endAt,
        },
      });
      await tx.serviceListing.update({
        where: { id: listing.id },
        data: { isSponsored: true, sponsoredUntil: endAt },
      });
      return b;
    });
    res.status(201).json(boost);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 5. UNIFIED SEARCH & INTENT ROUTING + CONSOLIDATED BI + 2027 COMPLIANCE
// ============================================================================

router.get("/search/unified", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const area = typeof req.query.area === "string" ? req.query.area.trim() : "";
    const qLower = rawQ.toLowerCase();

    let detectedIntent: "SERVICE" | "SUPPLIER" | "SPARE_PART" | "HYBRID" | "PRODUCT" = "PRODUCT";
    let commercialIntent:
      | "RETAIL_PRODUCT"
      | "BULK_B2B"
      | "MANUFACTURER_SUPPLIER"
      | "PROFESSIONAL_SERVICE"
      | "TECHNICIAN"
      | "SPARE_PART"
      | "INSTALLATION_REPAIR" = "RETAIL_PRODUCT";

    if (/(technician|engineer|mechanic|electrician|field visit|on-site support)/i.test(qLower)) {
      detectedIntent = "SERVICE";
      commercialIntent = "TECHNICIAN";
    } else if (/(install|commissioning|repair|maintenance|amc|calibration|overhaul)/i.test(qLower)) {
      detectedIntent = /(machine|product|plant|equipment)/i.test(qLower) ? "HYBRID" : "SERVICE";
      commercialIntent = "INSTALLATION_REPAIR";
    } else if (/(service|consultancy|fabrication|inspection|rental|erection)/i.test(qLower)) {
      detectedIntent = "SERVICE";
      commercialIntent = "PROFESSIONAL_SERVICE";
    } else if (/(manufacturer|supplier|factory|distributor|vendor)/i.test(qLower)) {
      detectedIntent = "SUPPLIER";
      commercialIntent = "MANUFACTURER_SUPPLIER";
    } else if (/(bulk|wholesale|quote|rfq|moq|pallet|container)/i.test(qLower)) {
      detectedIntent = "SUPPLIER";
      commercialIntent = "BULK_B2B";
    } else if (/(spare|part|jaw|sensor|belt|gasket|replacement|accessory|kit|bundle)/i.test(qLower)) {
      detectedIntent = "SPARE_PART";
      commercialIntent = "SPARE_PART";
    }

    const synonyms = rawQ
      ? await prisma.searchSynonym.findMany({
          where: { isActive: true, term: { contains: rawQ, mode: "insensitive" } },
          take: 5,
        })
      : [];
    const terms = Array.from(new Set([rawQ, ...synonyms.flatMap((s) => s.synonyms)].filter(Boolean)));

    const [products, services, suppliers, technicians] = await Promise.all([
      prisma.product.findMany({
        where: {
          status: "ACTIVE",
          ...(terms.length
            ? {
                OR: terms.flatMap((t) => [
                  { name: { contains: t, mode: "insensitive" as const } },
                  { description: { contains: t, mode: "insensitive" as const } },
                  { brand: { contains: t, mode: "insensitive" as const } },
                  { modelNumber: { contains: t, mode: "insensitive" as const } },
                  { sku: { contains: t, mode: "insensitive" as const } },
                  { barcode: { contains: t, mode: "insensitive" as const } },
                ]),
              }
            : {}),
        },
        include: { category: { select: { id: true, name: true, slug: true } }, seller: { select: { id: true, companyName: true, accountType: true, city: true } } },
        orderBy: [{ isFeatured: "desc" }, { views: "desc" }],
        take: 15,
      }),
      prisma.serviceListing.findMany({
        where: {
          status: "ACTIVE",
          ...(terms.length
            ? {
                OR: terms.flatMap((t) => [
                  { title: { contains: t, mode: "insensitive" as const } },
                  { description: { contains: t, mode: "insensitive" as const } },
                  { scopeOfWork: { contains: t, mode: "insensitive" as const } },
                ]),
              }
            : {}),
          ...(area ? { OR: [{ serviceAreas: { has: area } }, { provider: { city: { equals: area, mode: "insensitive" } } }] } : {}),
        },
        include: { category: true, provider: { select: { id: true, businessName: true, avgRating: true, verificationStatus: true, city: true } } },
        orderBy: [{ isSponsored: "desc" }, { views: "desc" }],
        take: 15,
      }),
      prisma.sellerProfile.findMany({
        where: {
          status: "APPROVED",
          ...(terms.length
            ? {
                OR: terms.flatMap((t) => [
                  { companyName: { contains: t, mode: "insensitive" as const } },
                  { aboutUs: { contains: t, mode: "insensitive" as const } },
                  { city: { contains: t, mode: "insensitive" as const } },
                ]),
              }
            : {}),
        },
        select: {
          id: true,
          companyName: true,
          accountType: true,
          aboutUs: true,
          yearsInBusiness: true,
          city: true,
          state: true,
          verificationStatus: true,
          trustBadgeTier: true,
          rating: true,
          isServiceProvider: true,
        },
        take: 10,
      }),
      prisma.technicianProfile.findMany({
        where: {
          isAvailable: true,
          ...(terms.length
            ? {
                OR: terms.flatMap((t) => [
                  { name: { contains: t, mode: "insensitive" as const } },
                  { skills: { has: t } },
                  { serviceAreas: { has: t } },
                ]),
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          qualifications: true,
          skills: true,
          serviceAreas: true,
          avgRating: true,
          completedJobsCount: true,
          provider: { select: { id: true, businessName: true, city: true } },
        },
        take: 8,
      }),
    ]);

    const spares = products.filter((p) => p.productType === "SPARE_PART" || p.productType === "ACCESSORY");

    // Typo tolerance fallback when exact matches are empty
    let didYouMean: string | null = null;
    if (rawQ.length >= 3 && products.length === 0 && services.length === 0) {
      const candidates = await prisma.product.findMany({ where: { status: "ACTIVE" }, select: { name: true }, take: 50 });
      let bestDist = 3;
      for (const c of candidates) {
        const firstWord = c.name.split(/\s+/)[0].toLowerCase();
        const dist = levenshtein(qLower.split(/\s+/)[0], firstWord);
        if (dist > 0 && dist <= bestDist) {
          bestDist = dist;
          didYouMean = c.name;
        }
      }
    }

    const now = new Date();
    res.json({
      query: rawQ,
      detectedIntent,
      commercialIntent,
      didYouMean,
      aiSafetyNote: "Results sourced directly from verified database catalog & providers; zero fabricated specifications.",
      products,
      spares,
      services: services.map((s) => ({
        ...s,
        isSponsoredDisplay: s.isSponsored && (!s.sponsoredUntil || s.sponsoredUntil > now),
        disclosureLabel: s.isSponsored && (!s.sponsoredUntil || s.sponsoredUntil > now) ? "Sponsored Service" : null,
      })),
      suppliers,
      technicians,
    });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/analytics/consolidated",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "MARKETING_MANAGER"),
  async (_req, res, next) => {
    try {
      const [
        orderAgg,
        cancelledOrders,
        returnedOrders,
        activeCartsWithItems,
        rfqCount,
        quoteCount,
        acceptedQuotes,
        poAgg,
        totalBookings,
        workOrdersCompleted,
        workOrdersSlaBreached,
        serviceRevenueAgg,
        serviceCancellations,
        subRevenueAgg,
      ] = await Promise.all([
        prisma.order.aggregate({ _sum: { totalAmount: true, platformCommission: true }, _count: { id: true } }),
        prisma.order.count({ where: { status: "CANCELLED" } }),
        prisma.returnRequest.count(),
        prisma.cart.count({ where: { items: { some: {} } } }),
        prisma.inquiry.count(),
        prisma.quotation.count(),
        prisma.quotation.count({ where: { status: "ACCEPTED" } }),
        prisma.buyerPurchaseOrder.aggregate({ _sum: { totalAmountInr: true }, _count: { id: true } }),
        prisma.serviceBooking.count(),
        prisma.serviceWorkOrder.count({ where: { status: { in: ["COMPLETED", "CUSTOMER_APPROVED", "SETTLED"] } } }),
        prisma.serviceWorkOrder.count({ where: { slaBreached: true } }),
        prisma.serviceWorkOrder.aggregate({
          where: { status: { in: ["CUSTOMER_APPROVED", "SETTLED"] } },
          _sum: { finalAmount: true, commissionAmount: true },
        }),
        prisma.serviceBooking.count({ where: { status: "CANCELLED" } }),
        prisma.commercialEntitlementSubscription.aggregate({
          where: { status: "ACTIVE" },
          _sum: { pricePaidInr: true },
          _count: { id: true },
        }),
      ]);

      const quoteAcceptanceRate = quoteCount > 0 ? Math.round((acceptedQuotes / quoteCount) * 1000) / 10 : 0;
      const totalWorkOrders = await prisma.serviceWorkOrder.count();
      const slaCompliancePct =
        totalWorkOrders > 0 ? Math.round(((totalWorkOrders - workOrdersSlaBreached) / totalWorkOrders) * 1000) / 10 : 100;

      res.json({
        generatedAt: new Date().toISOString(),
        marketplace: {
          productGmvInr: roundInr(orderAgg._sum.totalAmount || 0),
          productCommissionInr: roundInr(orderAgg._sum.platformCommission || 0),
          totalOrders: orderAgg._count.id,
          subscriptionRevenueInr: roundInr(subRevenueAgg._sum.pricePaidInr || 0),
          activeCommercialSubscriptions: subRevenueAgg._count.id,
        },
        b2c: {
          cancelledOrders,
          totalReturnRequests: returnedOrders,
          activeCartsWithItems,
        },
        b2b: {
          totalRfqs: rfqCount,
          totalQuotations: quoteCount,
          acceptedQuotations: acceptedQuotes,
          quoteConversionPct: quoteAcceptanceRate,
          enterprisePoCount: poAgg._count.id,
          enterprisePoValueInr: roundInr(poAgg._sum.totalAmountInr || 0),
        },
        services: {
          totalBookings,
          completedWorkOrders: workOrdersCompleted,
          slaCompliancePct,
          slaBreachedCount: workOrdersSlaBreached,
          cancelledBookings: serviceCancellations,
          serviceGrossRevenueInr: roundInr(serviceRevenueAgg._sum.finalAmount || 0),
          serviceCommissionInr: roundInr(serviceRevenueAgg._sum.commissionAmount || 0),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/compliance/ecommerce-2027",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER"),
  async (_req, res, next) => {
    try {
      for (const item of ECOMMERCE_2027_CHECKLIST_DEFAULTS) {
        await prisma.complianceChecklistItem.upsert({
          where: { ruleRef: item.ruleRef },
          update: {},
          create: item,
        });
      }
      const items = await prisma.complianceChecklistItem.findMany({ orderBy: { ruleRef: "asc" } });
      const legalApprovedCount = items.filter((i) => i.legalCounselStatus === "APPROVED").length;
      res.json({
        disclaimer: "Technical controls implemented; statutory compliance requires formal review by qualified Indian legal counsel prior to Jan 1, 2027.",
        legalApprovedCount,
        totalItems: items.length,
        items,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/compliance/ecommerce-2027/:ruleRef",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = z
        .object({
          legalCounselStatus: z.enum(["PENDING_LEGAL_REVIEW", "APPROVED", "ACTION_REQUIRED"]),
          reviewerNote: z.string().max(600).optional().nullable(),
        })
        .parse(req.body);
      const updated = await prisma.complianceChecklistItem.update({
        where: { ruleRef: req.params.ruleRef },
        data: {
          legalCounselStatus: body.legalCounselStatus,
          reviewerNote: body.reviewerNote ?? null,
          updatedById: req.user!.id,
        },
      });
      await auditLogger.log({
        action: "CONFIG_CHANGED",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "ComplianceChecklistItem",
        resourceId: updated.ruleRef,
        status: "SUCCESS",
        details: body,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
