import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { auditLogger } from "../services/auditLogger.service";
import { resolveEffectiveUnitPrice, validateMoq } from "../utils/b2bPricing";

const router = Router();

// Admin/Marketing analytics & campaign routes require ADMIN, SUPER_ADMIN, or MARKETING_MANAGER;
// Sellers can also view/manage their own seller-scoped coupons and campaigns on /seller/*.

// ============================================================================
// MARKETING CAMPAIGNS
// ============================================================================

const campaignSchema = z.object({
  name: z.string().trim().min(2).max(120),
  campaignType: z.enum([
    "COUPON_PROMO",
    "SEASONAL_SALE",
    "ABANDONED_CART",
    "REORDER_NUDGE",
    "REFERRAL_PUSH",
    "PRICE_DROP",
  ]),
  sellerId: z.string().optional(),
  budgetLimitInr: z.number().min(0).default(0),
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"]).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
});

router.get(
  "/campaigns",
  requireAuth,
  requireRole("ADMIN", "MARKETING_MANAGER"),
  async (_req, res, next) => {
    try {
      const campaigns = await prisma.marketingCampaign.findMany({
        include: {
          seller: { select: { id: true, companyName: true } },
          _count: { select: { coupons: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      res.json(campaigns);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/campaigns",
  requireAuth,
  requireRole("ADMIN", "MARKETING_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const data = campaignSchema.parse(req.body);
      const created = await prisma.marketingCampaign.create({
        data: {
          name: data.name,
          campaignType: data.campaignType,
          createdById: req.user!.id,
          sellerId: data.sellerId ?? null,
          budgetLimitInr: data.budgetLimitInr,
          status: data.status ?? "ACTIVE",
          startsAt: data.startsAt ? new Date(data.startsAt) : null,
          endsAt: data.endsAt ? new Date(data.endsAt) : null,
          metadata: (data.metadata as Prisma.InputJsonValue) ?? undefined,
        },
      });
      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "MarketingCampaign",
        resourceId: created.id,
        status: "SUCCESS",
        details: { event: "MARKETING_CAMPAIGN_CREATED", name: created.name },
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/campaigns/:id",
  requireAuth,
  requireRole("ADMIN", "MARKETING_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const patchSchema = z.object({
        status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"]).optional(),
        budgetLimitInr: z.number().min(0).optional(),
        endsAt: z.string().datetime().nullable().optional(),
      });
      const data = patchSchema.parse(req.body);
      const updated = await prisma.marketingCampaign.update({
        where: { id: req.params.id },
        data: {
          ...(data.status ? { status: data.status } : {}),
          ...(data.budgetLimitInr !== undefined ? { budgetLimitInr: data.budgetLimitInr } : {}),
          ...(data.endsAt !== undefined ? { endsAt: data.endsAt ? new Date(data.endsAt) : null } : {}),
        },
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// SELLER-SCOPED COUPONS & MULTI-PROMO VALIDATION
// ============================================================================

const sellerCouponSchema = z.object({
  code: z.string().trim().min(3).max(30),
  discountType: z.enum(["PERCENT", "FLAT"]),
  discountValue: z.number().positive(),
  minOrderAmount: z.number().positive().optional(),
  maxDiscountAmount: z.number().positive().optional(),
  usageLimit: z.number().int().positive().optional(),
  categorySlug: z.string().optional(),
  productIds: z.array(z.string()).max(100).optional(),
  targetUserIds: z.array(z.string()).max(500).optional(),
  stackable: z.boolean().optional(),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
});

router.get("/seller/coupons", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const coupons = await prisma.coupon.findMany({
      where: { sellerId: seller.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(coupons);
  } catch (err) {
    next(err);
  }
});

router.post("/seller/coupons", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = sellerCouponSchema.parse(req.body);
    if (data.discountType === "PERCENT" && data.discountValue > 80) {
      return res.status(400).json({ error: "Seller percentage coupons cannot exceed 80%." });
    }
    if (data.productIds && data.productIds.length > 0) {
      const owned = await prisma.product.count({
        where: { id: { in: data.productIds }, sellerId: seller.id },
      });
      if (owned !== data.productIds.length) {
        return res.status(403).json({ error: "All productIds in a seller coupon must belong to your store." });
      }
    }
    const upper = data.code.toUpperCase();
    const exists = await prisma.coupon.findUnique({ where: { code: upper } });
    if (exists) return res.status(409).json({ error: "Coupon code already exists" });
    const created = await prisma.coupon.create({
      data: {
        ...data,
        code: upper,
        sellerId: seller.id,
        startsAt: data.startsAt ? new Date(data.startsAt) : undefined,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// Validate a stack of candidate coupon codes against cart items server-side
router.post("/coupons/validate-stack", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      codes: z.array(z.string().min(2).max(30)).min(1).max(5),
      items: z
        .array(
          z.object({
            productId: z.string(),
            quantity: z.number().int().positive(),
          })
        )
        .min(1),
    });
    const { codes, items } = schema.parse(req.body);
    const normalizedCodes = Array.from(new Set(codes.map((c) => c.trim().toUpperCase())));

    const [coupons, products, buyerProfile] = await Promise.all([
      prisma.coupon.findMany({ where: { code: { in: normalizedCodes } } }),
      prisma.product.findMany({
        where: { id: { in: items.map((i) => i.productId) } },
        include: { category: { select: { slug: true } } },
      }),
      prisma.buyerProfile.findUnique({ where: { userId: req.user!.id }, select: { id: true } }),
    ]);

    const couponByCode = new Map(coupons.map((c) => [c.code, c]));
    const productById = new Map(products.map((p) => [p.id, p]));
    const resolvedLines: Array<{ product: typeof products[number]; quantity: number; lineTotal: number }> = [];

    for (const item of items) {
      const p = productById.get(item.productId);
      if (!p) return res.status(404).json({ error: `Product ${item.productId} not found` });
      const moqCheck = validateMoq({ productName: p.name, productMoq: p.moq, quantity: item.quantity });
      if (!moqCheck.ok) return res.status(400).json({ error: moqCheck.error });
      const { unitPrice } = await resolveEffectiveUnitPrice({
        prisma,
        product: p,
        buyerProfileId: buyerProfile?.id,
        quantity: item.quantity,
      });
      resolvedLines.push({ product: p, quantity: item.quantity, lineTotal: unitPrice * item.quantity });
    }

    const subtotalInr = resolvedLines.reduce((s, l) => s + l.lineTotal, 0);
    const now = new Date();
    const applied: Array<{ code: string; discountInr: number; stackable: boolean }> = [];
    let nonStackableCount = 0;

    for (const code of normalizedCodes) {
      const coupon = couponByCode.get(code);
      if (!coupon || !coupon.active) {
        return res.status(400).json({ error: `Coupon ${code} is invalid or inactive` });
      }
      if (coupon.startsAt && coupon.startsAt > now) {
        return res.status(400).json({ error: `Coupon ${code} has not started yet` });
      }
      if (coupon.expiresAt && coupon.expiresAt < now) {
        return res.status(400).json({ error: `Coupon ${code} has expired` });
      }
      if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
        return res.status(400).json({ error: `Coupon ${code} reached its usage limit` });
      }
      if (coupon.targetUserIds.length > 0 && !coupon.targetUserIds.includes(req.user!.id)) {
        return res.status(403).json({ error: `Coupon ${code} is not assigned to your account` });
      }
      if (!coupon.stackable) {
        nonStackableCount += 1;
        if (normalizedCodes.length > 1) {
          return res.status(400).json({ error: `Coupon ${code} cannot be combined with other promo codes.` });
        }
      }
      const eligible = resolvedLines.filter((l) => {
        if (coupon.sellerId && l.product.sellerId !== coupon.sellerId) return false;
        if (coupon.productIds.length > 0 && !coupon.productIds.includes(l.product.id)) return false;
        if (coupon.categorySlug && l.product.category.slug !== coupon.categorySlug) return false;
        return true;
      });
      const eligibleSum = eligible.reduce((s, l) => s + l.lineTotal, 0);
      if (eligibleSum <= 0) {
        return res.status(400).json({ error: `Coupon ${code} does not match any products in cart.` });
      }
      if (coupon.minOrderAmount != null && eligibleSum < coupon.minOrderAmount) {
        return res.status(400).json({ error: `Coupon ${code} requires minimum ₹${coupon.minOrderAmount} on eligible items.` });
      }
      let disc = coupon.discountType === "PERCENT" ? (eligibleSum * coupon.discountValue) / 100 : coupon.discountValue;
      if (coupon.maxDiscountAmount != null && coupon.maxDiscountAmount > 0) {
        disc = Math.min(disc, coupon.maxDiscountAmount);
      }
      disc = Math.min(disc, eligibleSum);
      applied.push({ code: coupon.code, discountInr: Math.round(disc * 100) / 100, stackable: coupon.stackable });
    }

    const totalDiscountInr = Math.min(
      subtotalInr,
      Math.round(applied.reduce((s, a) => s + a.discountInr, 0) * 100) / 100
    );

    res.json({
      subtotalInr,
      totalDiscountInr,
      payableSubtotalInr: Math.max(0, Math.round((subtotalInr - totalDiscountInr) * 100) / 100),
      nonStackableCount,
      appliedCoupons: applied,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// ABANDONED CART REMINDERS & GROWTH ATTRIBUTION ANALYTICS
// ============================================================================

import { scanAndNotifyAbandonedCarts } from "../utils/growthAlerts";

router.post(
  "/abandoned-carts/scan",
  requireAuth,
  requireRole("ADMIN", "MARKETING_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const hours = Math.min(168, Math.max(1, Number(req.body?.thresholdHours || 24)));
      const result = await scanAndNotifyAbandonedCarts(hours);
      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "AbandonedCartReminderLog",
        status: "SUCCESS",
        details: { event: "ABANDONED_CART_SCAN", ...result },
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/analytics",
  requireAuth,
  requireRole("ADMIN", "MARKETING_MANAGER", "FINANCE_ADMIN"),
  async (_req, res, next) => {
    try {
      const [campaigns, coupons, adStats, adClickCount, adImpressionCount, referralsCount, remindersCount, recoveredRemindersCount] =
        await Promise.all([
          prisma.marketingCampaign.findMany({ orderBy: { createdAt: "desc" } }),
          prisma.coupon.findMany({ orderBy: { usedCount: "desc" }, take: 25 }),
          prisma.adCampaign.aggregate({
            _sum: { totalSpent: true },
          }),
          prisma.adEvent.count({ where: { eventType: "CLICK", isFraudBlocked: false } }),
          prisma.adEvent.count({ where: { eventType: "IMPRESSION" } }),
          prisma.referral.count({ where: { rewarded: true } }),
          prisma.abandonedCartReminderLog.count(),
          prisma.abandonedCartReminderLog.count({ where: { recoveredOrderId: { not: null } } }),
        ]);

      const totalCampaignSpend = campaigns.reduce((s, c) => s + c.actualSpendInr, 0);
      const totalAttributedGmv = campaigns.reduce((s, c) => s + c.attributedGmvInr, 0);
      const totalAttributedOrders = campaigns.reduce((s, c) => s + c.attributedOrders, 0);

      res.json({
        summary: {
          activeCampaigns: campaigns.filter((c) => c.status === "ACTIVE").length,
          totalCampaignSpendInr: totalCampaignSpend,
          totalAttributedOrders,
          totalAttributedGmvInr: totalAttributedGmv,
          roas: totalCampaignSpend > 0 ? Math.round((totalAttributedGmv / totalCampaignSpend) * 100) / 100 : null,
          adClickSpendInr: adStats._sum?.totalSpent ?? 0,
          adClicks: adClickCount,
          adImpressions: adImpressionCount,
          rewardedReferrals: referralsCount,
          abandonedCartRemindersSent: remindersCount,
          abandonedCartRecovered: recoveredRemindersCount,
        },
        campaigns,
        topCoupons: coupons,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Reorder nudge helper for buyers with older completed orders
router.post(
  "/reorder-nudges/send",
  requireAuth,
  requireRole("ADMIN", "MARKETING_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const cutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000);
      const recentDelivered = await prisma.order.findMany({
        where: { status: "DELIVERED", createdAt: { lte: cutoff } },
        select: { id: true, buyerId: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      const seenBuyers = new Set<string>();
      let sent = 0;
      for (const ord of recentDelivered) {
        if (seenBuyers.has(ord.buyerId)) continue;
        seenBuyers.add(ord.buyerId);
        await notify({
          userId: ord.buyerId,
          type: "WORKFLOW_NOTIFICATION",
          message: "Your previous delivered order is ready for 1-click bulk reorder in your Procurement Hub.",
          link: "/dashboard/buyer",
        }).catch(() => undefined);
        sent++;
      }
      res.json({ nudgesSent: sent });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
