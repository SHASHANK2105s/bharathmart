import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { notify } from "../lib/notify";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";
import { roundInr } from "../utils/money";
import {
  resolveSellerAccess,
  SELLER_ROLE_PRESETS,
  SellerStaffRole,
} from "../utils/sellerAccess";

const router = Router();

const safeOptionalUrl = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .refine((v) => !v || isSafeMediaOrUploadUrl(v), {
    message: "Must be a valid http(s) URL or uploaded asset path",
  });

// ============================================================================
// 1. SELLER TEAM & MULTI-USER PERMISSIONS
//    (Amazon Seller Central User Permissions + IndiaMART LMS Sub-Users)
// ============================================================================

const staffRoleEnum = z.enum([
  "STORE_ADMIN",
  "CATALOG_EDITOR",
  "LEAD_MANAGER",
  "ORDER_FULFILLER",
  "FINANCE_VIEWER",
]);

router.get("/seller-team/my-access", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) {
      return res.json({ hasAccess: false, isOwner: false, permissions: null, seller: null });
    }
    return res.json({
      hasAccess: true,
      isOwner: access.isOwner,
      staffRole: access.staffRole,
      permissions: access.permissions,
      seller: {
        id: access.seller.id,
        companyName: access.seller.companyName,
        accountType: access.seller.accountType,
        status: access.seller.status,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/seller-team", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller access required" });
    if (!access.isOwner && !access.permissions.team) {
      return res.status(403).json({ error: "Team management permission required" });
    }

    const members = await prisma.sellerTeamMember.findMany({
      where: { sellerId: access.seller.id },
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      sellerId: access.seller.id,
      companyName: access.seller.companyName,
      presets: SELLER_ROLE_PRESETS,
      members,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/seller-team/invite", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.team)) {
      return res.status(403).json({ error: "Only the store owner or Store Admin can invite team members" });
    }

    const schema = z.object({
      invitedEmail: z.string().trim().email().toLowerCase(),
      fullName: z.string().trim().min(2).max(100),
      staffRole: staffRoleEnum.default("LEAD_MANAGER"),
      customPermissions: z.record(z.boolean()).optional(),
    });
    const data = schema.parse(req.body);

    const existingUser = await prisma.user.findUnique({
      where: { email: data.invitedEmail },
      select: { id: true, name: true, email: true },
    });
    if (existingUser && existingUser.id === access.seller.userId) {
      return res.status(400).json({ error: "The store owner already has full access." });
    }

    const preset = SELLER_ROLE_PRESETS[data.staffRole as SellerStaffRole];
    const permissions = data.customPermissions ? { ...preset, ...data.customPermissions } : preset;

    const member = await prisma.sellerTeamMember.upsert({
      where: {
        sellerId_invitedEmail: {
          sellerId: access.seller.id,
          invitedEmail: data.invitedEmail,
        },
      },
      update: {
        fullName: data.fullName,
        staffRole: data.staffRole,
        permissionsJson: permissions as Prisma.InputJsonValue,
        userId: existingUser?.id ?? null,
        status: existingUser ? "ACTIVE" : "INVITED",
        invitedByUserId: req.user!.id,
      },
      create: {
        sellerId: access.seller.id,
        invitedEmail: data.invitedEmail,
        fullName: data.fullName,
        staffRole: data.staffRole,
        permissionsJson: permissions as Prisma.InputJsonValue,
        userId: existingUser?.id ?? null,
        status: existingUser ? "ACTIVE" : "INVITED",
        invitedByUserId: req.user!.id,
      },
    });

    if (existingUser) {
      await notify({
        userId: existingUser.id,
        message: `You were added as ${data.staffRole} on ${access.seller.companyName}'s Seller Dashboard.`,
        type: "WORKFLOW_NOTIFICATION",
        link: "/dashboard/seller",
      }).catch(() => undefined);
    }

    res.status(201).json(member);
  } catch (err) {
    next(err);
  }
});

router.patch("/seller-team/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.team)) {
      return res.status(403).json({ error: "Only the store owner or Store Admin can update team members" });
    }

    const schema = z.object({
      staffRole: staffRoleEnum.optional(),
      status: z.enum(["ACTIVE", "SUSPENDED", "INVITED"]).optional(),
      permissionsJson: z.record(z.boolean()).optional(),
    });
    const data = schema.parse(req.body);

    const existing = await prisma.sellerTeamMember.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== access.seller.id) {
      return res.status(404).json({ error: "Team member not found" });
    }

    const updatedPerms = data.permissionsJson
      ? data.permissionsJson
      : data.staffRole
      ? SELLER_ROLE_PRESETS[data.staffRole]
      : (existing.permissionsJson as Record<string, boolean>);

    const updated = await prisma.sellerTeamMember.update({
      where: { id: existing.id },
      data: {
        ...(data.staffRole ? { staffRole: data.staffRole } : {}),
        ...(data.status ? { status: data.status } : {}),
        permissionsJson: updatedPerms as Prisma.InputJsonValue,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/seller-team/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.team)) {
      return res.status(403).json({ error: "Team management permission required" });
    }

    const existing = await prisma.sellerTeamMember.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== access.seller.id) {
      return res.status(404).json({ error: "Team member not found" });
    }

    await prisma.sellerTeamMember.delete({ where: { id: existing.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 2. AMAZON BRAND REGISTRY & IP / COUNTERFEIT PROTECTION
// ============================================================================

router.get("/brands/verified-public", async (_req, res, next) => {
  try {
    const verified = await prisma.brandRegistry.findMany({
      where: { status: "VERIFIED" },
      select: {
        id: true,
        brandName: true,
        trademarkClass: true,
        jurisdiction: true,
        seller: { select: { id: true, companyName: true } },
      },
      orderBy: { brandName: "asc" },
      take: 200,
    });
    res.json(verified);
  } catch (err) {
    next(err);
  }
});

router.get("/brands/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });

    const [brands, claims] = await Promise.all([
      prisma.brandRegistry.findMany({
        where: { sellerId: access.seller.id },
        orderBy: { createdAt: "desc" },
      }),
      prisma.brandInfringementClaim.findMany({
        where: { reportedBySellerId: access.seller.id },
        include: {
          brand: { select: { id: true, brandName: true } },
          targetProduct: { select: { id: true, name: true, brand: true, status: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    res.json({ brands, claims });
  } catch (err) {
    next(err);
  }
});

router.post("/brands", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.catalog)) {
      return res.status(403).json({ error: "Catalog / Brand management permission required" });
    }

    const schema = z.object({
      brandName: z.string().trim().min(2).max(100),
      trademarkNumber: z.string().trim().min(3).max(60),
      trademarkClass: z.string().trim().min(2).max(80).default("Class 7 (Machinery)"),
      jurisdiction: z.string().trim().min(2).max(20).default("IN"),
      officialWebsite: safeOptionalUrl,
      certificateUrl: safeOptionalUrl,
    });
    const data = schema.parse(req.body);

    const created = await prisma.brandRegistry.create({
      data: {
        sellerId: access.seller.id,
        brandName: data.brandName,
        trademarkNumber: data.trademarkNumber.toUpperCase(),
        trademarkClass: data.trademarkClass,
        jurisdiction: data.jurisdiction.toUpperCase(),
        officialWebsite: data.officialWebsite || null,
        certificateUrl: data.certificateUrl || null,
        status: "PENDING",
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.post("/brands/:id/claims", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });

    const brand = await prisma.brandRegistry.findUnique({ where: { id: req.params.id } });
    if (!brand || brand.sellerId !== access.seller.id) {
      return res.status(404).json({ error: "Brand registration not found" });
    }
    if (brand.status !== "VERIFIED") {
      return res.status(400).json({ error: "Brand must be VERIFIED before filing infringement claims." });
    }

    const schema = z.object({
      targetProductId: z.string().trim().min(2),
      reason: z.string().trim().min(10).max(1500),
      evidenceUrl: safeOptionalUrl,
    });
    const data = schema.parse(req.body);

    const targetProduct = await prisma.product.findUnique({
      where: { id: data.targetProductId },
      select: { id: true, name: true },
    });
    if (!targetProduct) return res.status(404).json({ error: "Target product listing not found" });

    const claim = await prisma.brandInfringementClaim.create({
      data: {
        brandId: brand.id,
        reportedBySellerId: access.seller.id,
        targetProductId: targetProduct.id,
        reason: data.reason,
        evidenceUrl: data.evidenceUrl || null,
        status: "OPEN",
      },
    });
    res.status(201).json(claim);
  } catch (err) {
    next(err);
  }
});

router.get(
  "/admin/brands",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"),
  async (_req, res, next) => {
    try {
      const [brands, claims] = await Promise.all([
        prisma.brandRegistry.findMany({
          include: { seller: { select: { id: true, companyName: true, city: true, gstNo: true } } },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.brandInfringementClaim.findMany({
          include: {
            brand: { select: { id: true, brandName: true, trademarkNumber: true } },
            reportedBySeller: { select: { id: true, companyName: true } },
            targetProduct: { select: { id: true, name: true, status: true, sellerId: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      ]);
      res.json({ brands, claims });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/brands/:id/moderate",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const schema = z.object({
        status: z.enum(["VERIFIED", "REJECTED", "REVOKED"]),
        adminNote: z.string().trim().max(500).optional(),
      });
      const data = schema.parse(req.body);

      const brand = await prisma.brandRegistry.update({
        where: { id: req.params.id },
        data: {
          status: data.status,
          adminNote: data.adminNote ?? null,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
        },
        include: { seller: { select: { userId: true } } },
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: data.status === "VERIFIED" ? "INFO" : "WARNING",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "BrandRegistry",
        resourceId: brand.id,
        status: "SUCCESS",
        details: { event: "BRAND_REGISTRY_MODERATED", brandName: brand.brandName, status: data.status },
      });

      await notify({
        userId: brand.seller.userId,
        message: `Brand Registry status for "${brand.brandName}" is now ${data.status}.`,
        type: "TRUST_BADGE_STATUS",
        link: "/dashboard/seller?tab=brandRegistry",
      }).catch(() => undefined);

      res.json(brand);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/brand-claims/:id",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const schema = z.object({
        status: z.enum(["UNDER_REVIEW", "REMOVED", "DISMISSED"]),
        resolutionNote: z.string().trim().max(500).optional(),
      });
      const data = schema.parse(req.body);

      const existing = await prisma.brandInfringementClaim.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: "Claim not found" });

      const updated = await prisma.$transaction(async (tx) => {
        if (data.status === "REMOVED") {
          await tx.product.update({
            where: { id: existing.targetProductId },
            data: { status: "REJECTED" },
          });
        }
        return tx.brandInfringementClaim.update({
          where: { id: existing.id },
          data: {
            status: data.status,
            resolutionNote: data.resolutionNote ?? null,
            resolvedAt: data.status === "UNDER_REVIEW" ? null : new Date(),
          },
        });
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: data.status === "REMOVED" ? "WARNING" : "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "BrandInfringementClaim",
        resourceId: updated.id,
        status: "SUCCESS",
        details: { event: "BRAND_IP_CLAIM_RESOLVED", status: data.status, targetProductId: existing.targetProductId },
      });

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. INDIAMART VERIFIED EXPORTER DESK (IEC, Incoterms & Cross-Border RFQs)
// ============================================================================

router.get("/exporter/profile", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });

    res.json({
      sellerId: access.seller.id,
      companyName: access.seller.companyName,
      iecCode: access.seller.iecCode,
      gstNo: access.seller.gstNo,
      exportReady: access.seller.exportReady,
      exportCountries: access.seller.exportCountries,
      acceptedIncoterms: access.seller.acceptedIncoterms,
      exportCertifications: access.seller.exportCertifications,
      primaryExportPort: access.seller.primaryExportPort,
      verificationStatus: access.seller.verificationStatus,
      readinessScore:
        (access.seller.iecCode ? 35 : 0) +
        (access.seller.exportReady ? 20 : 0) +
        (access.seller.exportCountries.length > 0 ? 15 : 0) +
        (access.seller.acceptedIncoterms.length > 0 ? 15 : 0) +
        (access.seller.primaryExportPort ? 15 : 0),
    });
  } catch (err) {
    next(err);
  }
});

router.put("/exporter/profile", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.catalog && !access.permissions.leads)) {
      return res.status(403).json({ error: "Seller exporter edit permission required" });
    }

    const schema = z.object({
      iecCode: z.string().trim().min(5).max(30).optional().nullable(),
      exportReady: z.boolean().optional(),
      exportCountries: z.array(z.string().trim().min(2).max(60)).max(50).optional(),
      acceptedIncoterms: z.array(z.enum(["EXW", "FCA", "FOB", "CIF", "CIP", "DAP", "DDP"])).max(10).optional(),
      exportCertifications: z.array(z.string().trim().min(2).max(60)).max(20).optional(),
      primaryExportPort: z.string().trim().max(120).optional().nullable(),
    });
    const data = schema.parse(req.body);

    const updated = await prisma.sellerProfile.update({
      where: { id: access.seller.id },
      data: {
        ...(data.iecCode !== undefined ? { iecCode: data.iecCode || null } : {}),
        ...(data.exportReady !== undefined ? { exportReady: data.exportReady } : {}),
        ...(data.exportCountries !== undefined ? { exportCountries: data.exportCountries } : {}),
        ...(data.acceptedIncoterms !== undefined ? { acceptedIncoterms: data.acceptedIncoterms } : {}),
        ...(data.exportCertifications !== undefined ? { exportCertifications: data.exportCertifications } : {}),
        ...(data.primaryExportPort !== undefined ? { primaryExportPort: data.primaryExportPort || null } : {}),
      },
      select: {
        id: true,
        iecCode: true,
        exportReady: true,
        exportCountries: true,
        acceptedIncoterms: true,
        exportCertifications: true,
        primaryExportPort: true,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/exporter/international-leads", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });

    const reqs = await prisma.buyRequirement.findMany({
      where: {
        status: "OPEN",
        OR: [
          { deliveryCity: { contains: "UAE", mode: "insensitive" } },
          { deliveryCity: { contains: "Dubai", mode: "insensitive" } },
          { deliveryCity: { contains: "Kenya", mode: "insensitive" } },
          { deliveryCity: { contains: "Sri Lanka", mode: "insensitive" } },
          { deliveryCity: { contains: "USA", mode: "insensitive" } },
          { deliveryCity: { contains: "UK", mode: "insensitive" } },
          { deliveryCity: { contains: "Export", mode: "insensitive" } },
          { description: { contains: "export", mode: "insensitive" } },
          { description: { contains: "FOB", mode: "insensitive" } },
          { description: { contains: "CIF", mode: "insensitive" } },
        ],
      },
      include: { category: { select: { name: true, slug: true } } },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    res.json(reqs);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 4. AMAZON ASSOCIATES / CREATOR & INFLUENCER AFFILIATE PORTAL
// ============================================================================

function makeAffiliateCode(seedName: string): string {
  const clean = seedName.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6) || "PARTNER";
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `BM${clean}${rand}`;
}

router.post("/affiliates/enroll", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      channelName: z.string().trim().min(2).max(120),
      platformType: z.enum(["CONTENT_CREATOR", "YOUTUBE", "BLOG_MEDIA", "CONSULTANT", "B2B_BROKER"]).default("CONTENT_CREATOR"),
      socialOrSiteUrl: safeOptionalUrl,
      payoutUpiOrBank: z.string().trim().max(150).optional(),
    });
    const data = schema.parse(req.body);

    const existing = await prisma.affiliateProfile.findUnique({ where: { userId: req.user!.id } });
    if (existing) {
      const updated = await prisma.affiliateProfile.update({
        where: { id: existing.id },
        data: {
          channelName: data.channelName,
          platformType: data.platformType,
          socialOrSiteUrl: data.socialOrSiteUrl || existing.socialOrSiteUrl,
          payoutUpiOrBank: data.payoutUpiOrBank || existing.payoutUpiOrBank,
        },
      });
      return res.json(updated);
    }

    const created = await prisma.affiliateProfile.create({
      data: {
        userId: req.user!.id,
        affiliateCode: makeAffiliateCode(data.channelName),
        channelName: data.channelName,
        platformType: data.platformType,
        socialOrSiteUrl: data.socialOrSiteUrl || null,
        payoutUpiOrBank: data.payoutUpiOrBank || null,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/affiliates/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const profile = await prisma.affiliateProfile.findUnique({
      where: { userId: req.user!.id },
      include: {
        links: {
          include: { product: { select: { id: true, name: true, priceFixed: true, priceMin: true } } },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
        commissions: {
          include: { order: { select: { id: true, status: true, createdAt: true, totalAmount: true } } },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });
    if (!profile) return res.json({ enrolled: false, profile: null });
    res.json({ enrolled: true, profile });
  } catch (err) {
    next(err);
  }
});

router.post("/affiliates/links", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const profile = await prisma.affiliateProfile.findUnique({ where: { userId: req.user!.id } });
    if (!profile) return res.status(404).json({ error: "Enroll as an Associate / Affiliate first" });

    const schema = z.object({
      productId: z.string().optional(),
      categorySlug: z.string().trim().max(80).optional(),
      label: z.string().trim().max(120).optional(),
    });
    const data = schema.parse(req.body);

    const shortSlug = `${profile.affiliateCode.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`;
    const link = await prisma.affiliateLink.create({
      data: {
        affiliateId: profile.id,
        productId: data.productId || null,
        categorySlug: data.categorySlug || null,
        shortSlug,
        label: data.label || null,
      },
    });
    res.status(201).json(link);
  } catch (err) {
    next(err);
  }
});

router.post("/affiliates/track-click", async (req, res, next) => {
  try {
    const schema = z.object({
      affiliateCode: z.string().trim().min(3).max(60),
      shortSlug: z.string().trim().max(80).optional(),
    });
    const data = schema.parse(req.body);

    const profile = await prisma.affiliateProfile.findUnique({
      where: { affiliateCode: data.affiliateCode.toUpperCase() },
      select: { id: true, status: true },
    });
    if (!profile || profile.status !== "ACTIVE") {
      return res.json({ tracked: false });
    }

    await prisma.affiliateProfile.update({
      where: { id: profile.id },
      data: { totalClicks: { increment: 1 } },
    });

    if (data.shortSlug) {
      await prisma.affiliateLink
        .updateMany({
          where: { affiliateId: profile.id, shortSlug: data.shortSlug },
          data: { clicks: { increment: 1 } },
        })
        .catch(() => undefined);
    }

    res.json({ tracked: true, affiliateCode: data.affiliateCode.toUpperCase() });
  } catch (err) {
    next(err);
  }
});

router.post("/affiliates/payout-request", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      payoutUpiOrBank: z.string().trim().min(4).max(150),
    });
    const data = schema.parse(req.body);
    const profile = await prisma.affiliateProfile.findUnique({ where: { userId: req.user!.id } });
    if (!profile) return res.status(404).json({ error: "Affiliate profile not found" });

    const updated = await prisma.affiliateProfile.update({
      where: { id: profile.id },
      data: { payoutUpiOrBank: data.payoutUpiOrBank },
    });
    res.json({ success: true, payoutUpiOrBank: updated.payoutUpiOrBank });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/admin/affiliates",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "MARKETING_MANAGER", "FINANCE_ADMIN", "FINANCE_OFFICER"),
  async (_req, res, next) => {
    try {
      const [affiliates, pendingCommissions] = await Promise.all([
        prisma.affiliateProfile.findMany({
          include: { user: { select: { name: true, email: true } } },
          orderBy: { totalEarnedInr: "desc" },
          take: 100,
        }),
        prisma.affiliateCommission.findMany({
          include: {
            affiliate: { select: { affiliateCode: true, channelName: true, payoutUpiOrBank: true } },
            order: { select: { id: true, status: true, paymentStatus: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      ]);
      res.json({ affiliates, pendingCommissions });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/affiliates/commissions/:id/settle",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const schema = z.object({
        status: z.enum(["APPROVED", "PAID", "CANCELLED"]),
        payoutRef: z.string().trim().max(100).optional(),
      });
      const data = schema.parse(req.body);

      const existing = await prisma.affiliateCommission.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: "Commission record not found" });

      const result = await prisma.$transaction(async (tx) => {
        const updated = await tx.affiliateCommission.update({
          where: { id: existing.id },
          data: {
            status: data.status,
            payoutRef: data.payoutRef || existing.payoutRef,
            settledAt: data.status === "PAID" ? new Date() : existing.settledAt,
          },
        });
        if (data.status === "PAID" && existing.status !== "PAID") {
          await tx.affiliateProfile.update({
            where: { id: existing.affiliateId },
            data: { paidOutInr: { increment: roundInr(existing.commissionInr) } },
          });
        }
        return updated;
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "AffiliateCommission",
        resourceId: result.id,
        status: "SUCCESS",
        details: { event: "AFFILIATE_COMMISSION_UPDATED", status: data.status, commissionInr: result.commissionInr },
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 5. AMAZON FLEX / RELAY DELIVERY PARTNER & FLEET PORTAL
// ============================================================================

router.post("/delivery-partner/enroll", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(100),
      phone: z.string().trim().min(8).max(20),
      vehicleType: z.enum(["TWO_WHEELER", "CARGO_VAN", "MINI_TRUCK", "HEAVY_FREIGHT", "COURIER_FLEET"]).default("CARGO_VAN"),
      vehicleRegNumber: z.string().trim().min(4).max(30),
      licenseNumber: z.string().trim().max(40).optional(),
      operatingCities: z.array(z.string().trim().min(2).max(60)).min(1).max(30),
      operatingStates: z.array(z.string().trim().min(2).max(60)).max(20).optional(),
    });
    const data = schema.parse(req.body);

    const profile = await prisma.deliveryPartnerProfile.upsert({
      where: { userId: req.user!.id },
      update: {
        fullName: data.fullName,
        phone: data.phone,
        vehicleType: data.vehicleType,
        vehicleRegNumber: data.vehicleRegNumber.toUpperCase(),
        licenseNumber: data.licenseNumber || null,
        operatingCities: data.operatingCities,
        operatingStates: data.operatingStates ?? [],
      },
      create: {
        userId: req.user!.id,
        fullName: data.fullName,
        phone: data.phone,
        vehicleType: data.vehicleType,
        vehicleRegNumber: data.vehicleRegNumber.toUpperCase(),
        licenseNumber: data.licenseNumber || null,
        operatingCities: data.operatingCities,
        operatingStates: data.operatingStates ?? [],
        verificationStatus: "PENDING",
      },
    });

    res.status(201).json(profile);
  } catch (err) {
    next(err);
  }
});

router.get("/delivery-partner/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const profile = await prisma.deliveryPartnerProfile.findUnique({
      where: { userId: req.user!.id },
      include: {
        assignments: {
          include: {
            order: {
              select: {
                id: true,
                status: true,
                totalAmount: true,
                seller: { select: { companyName: true, city: true, state: true } },
                address: { select: { city: true, state: true, pincode: true } },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });
    if (!profile) return res.json({ enrolled: false, profile: null });
    res.json({ enrolled: true, profile });
  } catch (err) {
    next(err);
  }
});

router.put("/delivery-partner/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      isAvailable: z.boolean().optional(),
      operatingCities: z.array(z.string().trim().min(2).max(60)).max(30).optional(),
      vehicleType: z.enum(["TWO_WHEELER", "CARGO_VAN", "MINI_TRUCK", "HEAVY_FREIGHT", "COURIER_FLEET"]).optional(),
    });
    const data = schema.parse(req.body);
    const existing = await prisma.deliveryPartnerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!existing) return res.status(404).json({ error: "Delivery partner profile not found" });

    const updated = await prisma.deliveryPartnerProfile.update({
      where: { id: existing.id },
      data: {
        ...(data.isAvailable !== undefined ? { isAvailable: data.isAvailable } : {}),
        ...(data.operatingCities !== undefined ? { operatingCities: data.operatingCities } : {}),
        ...(data.vehicleType !== undefined ? { vehicleType: data.vehicleType } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/delivery-partner/loads", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const partner = await prisma.deliveryPartnerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!partner) return res.status(403).json({ error: "Enroll as a Delivery / Fleet Partner first" });

    const openOrders = await prisma.order.findMany({
      where: {
        status: { in: ["CONFIRMED", "SHIPPED"] },
        deliveryAssignments: { none: { status: { in: ["CLAIMED", "PICKED_UP", "IN_TRANSIT"] } } },
      },
      select: {
        id: true,
        status: true,
        totalAmount: true,
        shippingCharge: true,
        estimatedDeliveryAt: true,
        createdAt: true,
        seller: { select: { companyName: true, city: true, state: true } },
        address: { select: { city: true, state: true, pincode: true } },
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    res.json({
      verificationStatus: partner.verificationStatus,
      openLoads: openOrders.map((o) => ({
        orderId: o.id,
        status: o.status,
        pickupCity: o.seller.city || "Coimbatore",
        pickupState: o.seller.state || "Tamil Nadu",
        sellerName: o.seller.companyName,
        dropCity: o.address?.city || "Destination City",
        dropState: o.address?.state || "",
        dropPincode: o.address?.pincode || "",
        itemCount: o._count.items,
        estimatedPayoutInr: roundInr(Math.max(250, (o.shippingCharge || 0) + o.totalAmount * 0.015)),
        estimatedDeliveryAt: o.estimatedDeliveryAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/delivery-partner/loads/:orderId/claim", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const partner = await prisma.deliveryPartnerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!partner) return res.status(403).json({ error: "Delivery partner profile required" });
    if (partner.verificationStatus !== "VERIFIED") {
      return res.status(403).json({ error: "Your carrier profile must be VERIFIED by Admin/Logistics before claiming loads." });
    }

    const order = await prisma.order.findUnique({
      where: { id: req.params.orderId },
      include: {
        seller: { select: { city: true, userId: true } },
        address: { select: { city: true } },
        deliveryAssignments: { where: { status: { in: ["CLAIMED", "PICKED_UP", "IN_TRANSIT"] } } },
      },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.deliveryAssignments.length > 0) {
      return res.status(409).json({ error: "Load already claimed by another carrier." });
    }

    const payoutInr = roundInr(Math.max(250, (order.shippingCharge || 0) + order.totalAmount * 0.015));
    const assignment = await prisma.deliveryAssignment.create({
      data: {
        orderId: order.id,
        partnerId: partner.id,
        pickupCity: order.seller.city || "Origin Hub",
        dropCity: order.address?.city || "Buyer City",
        payoutInr,
        status: "CLAIMED",
      },
    });

    await notify({
      userId: order.buyerId,
      message: `Carrier ${partner.fullName} (${partner.vehicleType}) assigned to deliver order #${order.id.slice(-8)}.`,
      type: "ORDER_STATUS",
      link: "/dashboard/buyer?tab=orders",
    }).catch(() => undefined);

    res.status(201).json(assignment);
  } catch (err) {
    next(err);
  }
});

router.patch("/delivery-partner/assignments/:id/status", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const partner = await prisma.deliveryPartnerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!partner) return res.status(403).json({ error: "Delivery partner profile required" });

    const schema = z.object({
      status: z.enum(["PICKED_UP", "IN_TRANSIT", "DELIVERED", "CANCELLED"]),
      podNote: z.string().trim().max(500).optional(),
      podPhotoUrl: safeOptionalUrl,
    });
    const data = schema.parse(req.body);

    const assignment = await prisma.deliveryAssignment.findUnique({
      where: { id: req.params.id },
      include: { order: { select: { id: true, buyerId: true, status: true } } },
    });
    if (!assignment || assignment.partnerId !== partner.id) {
      return res.status(404).json({ error: "Delivery assignment not found" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.deliveryAssignment.update({
        where: { id: assignment.id },
        data: {
          status: data.status,
          podNote: data.podNote ?? assignment.podNote,
          podPhotoUrl: data.podPhotoUrl ?? assignment.podPhotoUrl,
          pickedUpAt: data.status === "PICKED_UP" && !assignment.pickedUpAt ? new Date() : assignment.pickedUpAt,
          deliveredAt: data.status === "DELIVERED" ? new Date() : assignment.deliveredAt,
        },
      });
      if (data.status === "DELIVERED" && assignment.status !== "DELIVERED") {
        await tx.deliveryPartnerProfile.update({
          where: { id: partner.id },
          data: { totalDeliveries: { increment: 1 } },
        });
      }
      return next;
    });

    await notify({
      userId: assignment.order.buyerId,
      message: `Delivery status for order #${assignment.order.id.slice(-8)}: ${data.status}${data.podNote ? ` — ${data.podNote}` : ""}.`,
      type: "ORDER_STATUS",
      link: "/dashboard/buyer?tab=orders",
    }).catch(() => undefined);

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get(
  "/admin/delivery-partners",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER", "WAREHOUSE_MANAGER"),
  async (_req, res, next) => {
    try {
      const partners = await prisma.deliveryPartnerProfile.findMany({
        include: {
          user: { select: { id: true, email: true } },
          _count: { select: { assignments: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      res.json(partners);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/delivery-partners/:id/verify",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER", "WAREHOUSE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const schema = z.object({
        verificationStatus: z.enum(["VERIFIED", "REJECTED", "SUSPENDED"]),
      });
      const data = schema.parse(req.body);

      const updated = await prisma.deliveryPartnerProfile.update({
        where: { id: req.params.id },
        data: { verificationStatus: data.verificationStatus },
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: data.verificationStatus === "VERIFIED" ? "INFO" : "WARNING",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "DeliveryPartnerProfile",
        resourceId: updated.id,
        status: "SUCCESS",
        details: { event: "DELIVERY_PARTNER_VERIFIED", verificationStatus: data.verificationStatus },
      });

      await notify({
        userId: updated.userId,
        message: `Your Fleet / Delivery Partner verification is now ${data.verificationStatus}.`,
        type: "TRUST_BADGE_STATUS",
        link: "/dashboard/delivery",
      }).catch(() => undefined);

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
