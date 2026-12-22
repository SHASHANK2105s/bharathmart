import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "SUPER_ADMIN"));

// Platform configuration & RBAC controls
router.get("/platform-config", async (_req, res, next) => {
  try {
    const config = await prisma.platformConfig.upsert({
      where: { id: "default" },
      update: {},
      create: {
        id: "default",
        defaultCommissionPercent: Number(process.env.PLATFORM_COMMISSION_PERCENT || 5),
        adClickMinCooldownSec: 30,
        featureFlags: {
          escrowEnabled: true,
          adsEnabled: true,
          aiCopilotEnabled: true,
          b2bRfqEnabled: true,
        },
      },
    });
    res.json(config);
  } catch (err) {
    next(err);
  }
});

const platformConfigSchema = z.object({
  defaultCommissionPercent: z.number().min(0).max(35),
  adClickMinCooldownSec: z.number().int().min(5).max(3600),
  featureFlags: z.record(z.boolean()).optional(),
});

router.put("/platform-config", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = platformConfigSchema.parse(req.body);
    const updated = await prisma.platformConfig.upsert({
      where: { id: "default" },
      update: {
        defaultCommissionPercent: body.defaultCommissionPercent,
        adClickMinCooldownSec: body.adClickMinCooldownSec,
        ...(body.featureFlags ? { featureFlags: body.featureFlags } : {}),
        updatedByUserId: req.user!.id,
      },
      create: {
        id: "default",
        defaultCommissionPercent: body.defaultCommissionPercent,
        adClickMinCooldownSec: body.adClickMinCooldownSec,
        featureFlags: body.featureFlags ?? {},
        updatedByUserId: req.user!.id,
      },
    });

    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "PlatformConfig",
      status: "SUCCESS",
      ipAddress: req.ip,
      details: body,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Seller Commission Rate Override (SUPER_ADMIN only)
router.patch("/sellers/:id/commission", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { commissionPercent } = z
      .object({ commissionPercent: z.number().min(0).max(35).nullable() })
      .parse(req.body);
    const updated = await prisma.sellerProfile.update({
      where: { id: req.params.id },
      data: { commissionPercent },
    });
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `Seller:${updated.id}`,
      status: "SUCCESS",
      details: { commissionPercent },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Admin Ad Campaign Approval & Fraud Monitoring
router.get("/ad-campaigns", async (_req, res, next) => {
  try {
    const campaigns = await prisma.adCampaign.findMany({
      include: {
        seller: { select: { id: true, companyName: true, verificationStatus: true } },
        _count: { select: { events: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const cIds = campaigns.map((c) => c.id);
    const fraudCounts = cIds.length
      ? await prisma.adEvent.groupBy({
          by: ["campaignId"],
          where: { campaignId: { in: cIds }, isFraudBlocked: true },
          _count: { _all: true },
        })
      : [];
    const fraudMap = new Map(fraudCounts.map((f) => [f.campaignId, f._count._all]));

    res.json(
      campaigns.map((c) => ({
        ...c,
        fraudBlockedCount: fraudMap.get(c.id) || 0,
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.patch("/ad-campaigns/:id/review", async (req: AuthedRequest, res, next) => {
  try {
    const { action, rejectionReason } = z
      .object({
        action: z.enum(["APPROVE", "REJECT"]),
        rejectionReason: z.string().max(300).optional(),
      })
      .parse(req.body);

    const updated = await prisma.adCampaign.update({
      where: { id: req.params.id },
      data:
        action === "APPROVE"
          ? { status: "ACTIVE", approvedAt: new Date(), rejectionReason: null }
          : { status: "REJECTED", rejectionReason: rejectionReason || "Rejected during policy review" },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `AdCampaign:${updated.id}`,
      status: "SUCCESS",
      details: { action, rejectionReason },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Unified Moderation & Quality Control Overview (Buyers, Duplicate Listings, RFQs, Fraud/Abuse)
router.get("/moderation/overview", async (_req, res, next) => {
  try {
    const [pendingBuyers, openRfqs, productsForDupes, fraudEvents, openReports] = await Promise.all([
      prisma.buyerProfile.findMany({
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.buyRequirement.findMany({
        where: { status: "OPEN" },
        include: {
          buyer: { select: { name: true, email: true } },
          category: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.product.findMany({
        where: { status: { in: ["ACTIVE", "PENDING"] } },
        select: { id: true, name: true, brand: true, sellerId: true, status: true, priceFixed: true, priceMin: true, seller: { select: { companyName: true } } },
        take: 400,
      }),
      prisma.adEvent.count({ where: { isFraudBlocked: true } }),
      prisma.report.findMany({
        where: { status: "OPEN" },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
    ]);

    // Detect potential duplicate listings by normalized name
    const nameMap = new Map<string, typeof productsForDupes>();
    for (const p of productsForDupes) {
      const norm = p.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (!nameMap.has(norm)) nameMap.set(norm, []);
      nameMap.get(norm)!.push(p);
    }
    const duplicateGroups = Array.from(nameMap.entries())
      .filter(([, group]) => group.length > 1)
      .slice(0, 20)
      .map(([normalizedName, items]) => ({ normalizedName, count: items.length, items }));

    res.json({
      buyerProfiles: pendingBuyers,
      openRfqs,
      duplicateGroups,
      abuseSignals: {
        blockedAdClicks: fraudEvents,
        openReportsCount: openReports.length,
        openReports,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Buyer Business Profile Admin Verification
router.patch("/buyer-profiles/:id/verify", async (req: AuthedRequest, res, next) => {
  try {
    const { decision, verificationNote } = z
      .object({
        decision: z.enum(["VERIFIED", "REJECTED"]),
        verificationNote: z.string().max(400).optional(),
      })
      .parse(req.body);

    const updated = await prisma.buyerProfile.update({
      where: { id: req.params.id },
      data: {
        verificationStatus: decision,
        verificationNote: verificationNote ?? null,
        verifiedAt: decision === "VERIFIED" ? new Date() : null,
        gstVerificationSource: decision === "VERIFIED" ? "ADMIN_DOC_REVIEW" : "SELF_DECLARED",
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `BuyerProfile:${updated.id}`,
      status: "SUCCESS",
      details: { decision, verificationNote },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// RFQ Moderation (close spam/policy-violating RFQs)
router.patch("/rfqs/:id/moderate", async (req: AuthedRequest, res, next) => {
  try {
    const { status } = z.object({ status: z.enum(["CLOSED", "OPEN"]) }).parse(req.body);
    const updated = await prisma.buyRequirement.update({
      where: { id: req.params.id },
      data: { status },
    });
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `BuyRequirement:${updated.id}`,
      status: "SUCCESS",
      details: { status },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Super Admin User Role Assignment (RBAC Governance)
const roleUpdateSchema = z.object({
  role: z.enum([
    "BUYER",
    "SELLER",
    "AGENT",
    "FINANCE_ADMIN",
    "FINANCE_OFFICER",
    "ADMIN",
    "SUPER_ADMIN",
    "MARKETING_MANAGER",
    "DEVOPS_ENGINEER",
    "SECURITY_OFFICER",
    "COMPLIANCE_OFFICER",
    "CATALOGUE_MANAGER",
    "CUSTOMER_SUCCESS_MANAGER",
    "LOGISTICS_MANAGER",
    "WAREHOUSE_MANAGER",
    "PROCUREMENT_MANAGER",
    "INTEGRATION_MANAGER",
    "SUPPORT_AGENT",
    "CLIENT",
    "ENGINEER",
    "SUPPLIER",
    "DISTRIBUTOR",
  ]),
});

router.patch("/users/:id/role", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ error: "Cannot change your own role" });
    }
    const { role } = roleUpdateSchema.parse(req.body);
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { name: true } });
    if (!target) return res.status(404).json({ error: "User not found" });

    const [updated] = await prisma.$transaction([
      prisma.user.update({
        where: { id: req.params.id },
        data: { role },
        select: { id: true, name: true, email: true, role: true },
      }),
      ...(role === "SELLER"
        ? [
            prisma.sellerProfile.upsert({
              where: { userId: req.params.id },
              update: {},
              create: { userId: req.params.id, companyName: `${target.name}'s Business` },
            }),
          ]
        : []),
      ...(role === "AGENT"
        ? [
            prisma.agentProfile.upsert({
              where: { userId: req.params.id },
              update: {},
              create: { userId: req.params.id },
            }),
          ]
        : []),
    ]);

    await auditLogger.log({
      action: "ROLE_CHANGED",
      severity: "CRITICAL",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `User:${updated.id}`,
      status: "SUCCESS",
      ipAddress: req.ip,
      details: { targetEmail: updated.email, newRole: role },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
