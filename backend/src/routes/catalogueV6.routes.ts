import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { requirePermission } from "../utils/rbac";

const router = Router();
router.use(requireAuth, requireRole("CATALOGUE_MANAGER", "ADMIN", "SUPER_ADMIN"));

function computeCompleteness(p: any) {
  let score = 0;
  const missing: string[] = [];
  if (p.name && p.name.trim().length >= 12) score += 15; else missing.push("Descriptive title (>=12 chars)");
  if (p.description && p.description.trim().length >= 80) score += 15; else missing.push("Detailed description (>=80 chars)");
  if (Array.isArray(p.images) && p.images.length >= 2) score += 15; else missing.push("At least 2 product images");
  if (p.specs && typeof p.specs === "object" && Object.keys(p.specs).length >= 2) score += 15; else missing.push("Technical specifications");
  if (p.brand) score += 10; else missing.push("Brand");
  if (p.hsnCode) score += 10; else missing.push("HSN code");
  if (p.priceFixed != null || p.priceMin != null) score += 10; else missing.push("Pricing");
  if (p.catalogPdfUrl || p.videoUrl) score += 10; else missing.push("Catalog PDF or demo video");
  return { score, missing };
}

router.get("/overview", requirePermission("catalogue.view"), async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const categoryId = typeof req.query.categoryId === "string" && req.query.categoryId !== "ALL" ? req.query.categoryId : undefined;
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(10, Number(req.query.pageSize) || 25));

    const where: Prisma.ProductWhereInput = {
      ...(status ? { status: status as any } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { brand: { contains: q, mode: "insensitive" } },
              { hsnCode: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [
      products,
      totalProducts,
      categories,
      attributes,
      mediaQueue,
      merchRules,
      duplicateIssues,
      authDeclarations,
      versionHistory,
    ] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          category: { select: { id: true, name: true, slug: true, isRestricted: true } },
          seller: { select: { id: true, companyName: true, accountType: true, verificationStatus: true } },
          variants: { select: { id: true, sku: true, attributes: true, priceFixed: true, stock: true } },
          offers: {
            where: { isActive: true },
            select: { id: true, sellerId: true, price: true, stock: true, minOrderQty: true, seller: { select: { companyName: true } } },
          },
        },
        orderBy: [{ createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.product.count({ where }),
      prisma.category.findMany({ include: { attributes: true, _count: { select: { products: true } } }, orderBy: { name: "asc" } }),
      prisma.categoryAttribute.findMany({ include: { category: { select: { name: true } } }, orderBy: [{ categoryId: "asc" }, { sortOrder: "asc" }] }),
      prisma.mediaModerationItem.findMany({
        include: { product: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.merchandisingRule.findMany({
        include: {
          product: { select: { id: true, name: true, status: true } },
          category: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.dataQualityIssue.findMany({
        where: { issueType: "DUPLICATE_PRODUCT", status: "OPEN" },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.productAuthenticityDeclaration.findMany({
        include: { product: { select: { id: true, name: true } }, seller: { select: { id: true, companyName: true } } },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.productVersionHistory.findMany({
        include: { product: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
    ]);

    const enrichedProducts = products.map((p: any) => ({
      ...p,
      completeness: computeCompleteness(p),
    }));

    // Real duplicate detection across seller-scoped SKUs/titles (preserving seller ownership!)
    const titleClusters = new Map<string, typeof enrichedProducts>();
    for (const p of enrichedProducts) {
      const key = p.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const arr = titleClusters.get(key) || [];
      arr.push(p);
      titleClusters.set(key, arr);
    }
    const crossSellerMatches = Array.from(titleClusters.entries())
      .filter(([, arr]) => arr.length > 1)
      .map(([normalizedTitle, items]) => ({
        normalizedTitle,
        note: "Seller pricing, inventory, SKU, and fulfilment ownership remain strictly separate per offer/listing.",
        listings: items.map((i) => ({
          id: i.id,
          name: i.name,
          sellerId: i.sellerId,
          sellerName: i.seller.companyName,
          price: i.priceFixed ?? i.priceMin,
          stock: i.stock,
          status: i.status,
        })),
      }));

    res.json({
      products: enrichedProducts,
      pagination: { page, pageSize, total: totalProducts, totalPages: Math.max(1, Math.ceil(totalProducts / pageSize)) },
      categories,
      attributes,
      mediaQueue,
      merchandisingRules: merchRules,
      duplicateIssues,
      crossSellerMatches,
      authDeclarations,
      versionHistory,
      qualitySummary: {
        totalInPage: enrichedProducts.length,
        avgCompletenessPct:
          enrichedProducts.length > 0
            ? Math.round(enrichedProducts.reduce((s, p) => s + p.completeness.score, 0) / enrichedProducts.length)
            : 0,
        pendingApprovalCount: enrichedProducts.filter((p) => p.status === "PENDING").length,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Approve / Reject product + snapshot ProductVersionHistory (preserves seller ownership)
router.patch("/products/:id/moderate", requirePermission("catalogue.moderate"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["ACTIVE", "REJECTED", "PENDING"]),
        note: z.string().trim().max(500).optional(),
        isFeatured: z.boolean().optional(),
      })
      .parse(req.body);

    const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Product not found" });

    const prevVersions = await prisma.productVersionHistory.count({ where: { productId: existing.id } });
    const updated = await prisma.$transaction(async (tx) => {
      const prod = await tx.product.update({
        where: { id: existing.id },
        data: {
          status: body.status,
          ...(body.isFeatured !== undefined ? { isFeatured: body.isFeatured } : {}),
        },
      });
      await tx.productVersionHistory.create({
        data: {
          productId: prod.id,
          versionNumber: prevVersions + 1,
          actorId: req.user!.id,
          actorRole: req.user!.role,
          changeType: "MODERATE",
          snapshotJson: {
            name: prod.name,
            status: prod.status,
            sellerId: prod.sellerId,
            priceFixed: prod.priceFixed,
            priceMin: prod.priceMin,
            stock: prod.stock,
            isFeatured: prod.isFeatured,
          } as Prisma.InputJsonValue,
          note: body.note || `Status set to ${body.status}`,
        },
      });
      return prod;
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `Product:${updated.id}`,
      status: "SUCCESS",
      details: { status: body.status, note: body.note },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Bulk catalogue correction (safe, audited, preserves individual seller ownership)
router.post("/products/bulk-correct", requirePermission("catalogue.bulk.import"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        updates: z
          .array(
            z.object({
              productId: z.string().min(1),
              brand: z.string().trim().max(80).optional(),
              hsnCode: z.string().trim().max(16).optional(),
              categoryId: z.string().optional(),
              isFeatured: z.boolean().optional(),
              status: z.enum(["ACTIVE", "PENDING", "REJECTED"]).optional(),
            })
          )
          .min(1)
          .max(100),
        note: z.string().trim().min(3).max(300),
      })
      .parse(req.body);

    let updatedCount = 0;
    for (const u of body.updates) {
      const prod = await prisma.product.findUnique({ where: { id: u.productId } });
      if (!prod) continue;
      const ver = await prisma.productVersionHistory.count({ where: { productId: prod.id } });
      await prisma.$transaction(async (tx) => {
        const nextProd = await tx.product.update({
          where: { id: prod.id },
          data: {
            ...(u.brand !== undefined ? { brand: u.brand } : {}),
            ...(u.hsnCode !== undefined ? { hsnCode: u.hsnCode } : {}),
            ...(u.categoryId !== undefined ? { categoryId: u.categoryId } : {}),
            ...(u.isFeatured !== undefined ? { isFeatured: u.isFeatured } : {}),
            ...(u.status !== undefined ? { status: u.status } : {}),
          },
        });
        await tx.productVersionHistory.create({
          data: {
            productId: prod.id,
            versionNumber: ver + 1,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            changeType: "BULK_CORRECTION",
            snapshotJson: { brand: nextProd.brand, hsnCode: nextProd.hsnCode, categoryId: nextProd.categoryId, status: nextProd.status } as Prisma.InputJsonValue,
            note: body.note,
          },
        });
      });
      updatedCount++;
    }

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "CatalogueBulkCorrect",
      status: "SUCCESS",
      details: { updatedCount, note: body.note },
    });

    res.json({ updatedCount });
  } catch (err) {
    next(err);
  }
});

// Category Attribute Dictionary & Restricted Category Controls
router.post("/categories/:categoryId/attributes", requirePermission("catalogue.attributes.manage"), async (req, res, next) => {
  try {
    const body = z
      .object({
        key: z.string().trim().min(2).max(50).regex(/^[a-z0-9_]+$/),
        label: z.string().trim().min(2).max(80),
        dataType: z.enum(["TEXT", "NUMBER", "SELECT", "BOOLEAN"]).default("TEXT"),
        unit: z.string().trim().max(24).optional(),
        options: z.array(z.string()).default([]),
        isRequired: z.boolean().default(false),
      })
      .parse(req.body);

    const attr = await prisma.categoryAttribute.upsert({
      where: { categoryId_key: { categoryId: req.params.categoryId, key: body.key } },
      update: { label: body.label, dataType: body.dataType, unit: body.unit ?? null, options: body.options, isRequired: body.isRequired },
      create: { categoryId: req.params.categoryId, ...body, unit: body.unit ?? null },
    });
    res.status(201).json(attr);
  } catch (err) {
    next(err);
  }
});

router.patch("/categories/:categoryId/restriction", requirePermission("catalogue.attributes.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        isRestricted: z.boolean(),
        requiresApproval: z.boolean().default(true),
        restrictionNote: z.string().trim().max(400).optional(),
      })
      .parse(req.body);

    const updated = await prisma.category.update({
      where: { id: req.params.categoryId },
      data: body,
    });
    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `Category:${updated.slug}`,
      status: "SUCCESS",
      details: body,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Image / Document Moderation Queue
router.post("/media-moderation", requirePermission("catalogue.moderate"), async (req, res, next) => {
  try {
    const body = z
      .object({
        productId: z.string().min(1),
        mediaType: z.enum(["IMAGE", "CATALOG_PDF", "CERTIFICATE"]),
        mediaUrl: z.string().min(1),
      })
      .parse(req.body);

    const product = await prisma.product.findUnique({ where: { id: body.productId }, select: { id: true, sellerId: true } });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const item = await prisma.mediaModerationItem.create({
      data: {
        productId: product.id,
        sellerId: product.sellerId,
        mediaType: body.mediaType,
        mediaUrl: body.mediaUrl,
        status: "PENDING",
      },
    });
    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

router.patch("/media-moderation/:id", requirePermission("catalogue.moderate"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["APPROVED", "REJECTED", "FLAGGED"]),
        moderationNote: z.string().trim().max(400).optional(),
      })
      .parse(req.body);

    const updated = await prisma.mediaModerationItem.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        moderationNote: body.moderationNote ?? null,
        moderatedById: req.user!.id,
        moderatedAt: new Date(),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Merchandising & Featured Rules
router.post("/merchandising", requirePermission("catalogue.merchandising.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        title: z.string().trim().min(3).max(120),
        ruleType: z.enum(["FEATURED_PRODUCT", "SEARCH_PIN", "CATEGORY_BOOST"]),
        queryTerm: z.string().trim().max(80).optional(),
        categoryId: z.string().optional(),
        productId: z.string().optional(),
        boostWeight: z.number().min(0.1).max(10).default(2.0),
      })
      .parse(req.body);

    const rule = await prisma.merchandisingRule.create({
      data: {
        ...body,
        createdById: req.user!.id,
      },
    });
    if (body.productId && body.ruleType === "FEATURED_PRODUCT") {
      await prisma.product.update({
        where: { id: body.productId },
        data: { isFeatured: true, merchandisingBoost: body.boostWeight },
      });
    }
    res.status(201).json(rule);
  } catch (err) {
    next(err);
  }
});

export default router;
