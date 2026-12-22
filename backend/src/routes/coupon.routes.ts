import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth, requireRole } from "../middleware/auth";
import { evaluateCouponEligibility } from "../utils/couponEngine";
import { toPaise } from "../utils/money";

const router = Router();

const couponSchema = z.object({
  code: z.string().trim().min(3).max(30),
  discountType: z.enum(["PERCENT", "FLAT"]),
  discountValue: z.number().positive(),
  minOrderAmount: z.number().positive().optional(),
  maxDiscountAmount: z.number().positive().optional(),
  usageLimit: z.number().int().positive().optional(),
  sellerId: z.string().optional(),
  campaignId: z.string().optional(),
  categorySlug: z.string().optional(),
  productIds: z.array(z.string()).max(100).optional(),
  targetUserIds: z.array(z.string()).max(500).optional(),
  stackable: z.boolean().optional(),
  applicableTo: z.enum(["ORDER", "SUBSCRIPTION", "BUYER_PRIME", "SERVICE", "ALL"]).optional().default("ORDER"),
  perUserLimit: z.number().int().min(1).max(100).optional().nullable(),
  firstOrderOnly: z.boolean().optional().default(false),
  primeOnly: z.boolean().optional().default(false),
  isClippable: z.boolean().optional().default(false),
  badgeText: z.string().trim().max(40).optional().nullable(),
  targetSegment: z
    .enum(["ALL", "NEW_BUYERS", "PRIME_ONLY", "CART_ABANDONERS", "REPEAT_BUYERS", "B2B_VERIFIED"])
    .optional()
    .default("ALL"),
  bonusLeadCredits: z.number().int().min(0).max(500).optional().default(0),
  affiliateCode: z.string().trim().max(40).optional().nullable(),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
});

// Admin / Marketing Manager: create a coupon.
router.post("/", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = couponSchema.parse(req.body);
    const upper = data.code.trim().toUpperCase();
    const existing = await prisma.coupon.findUnique({ where: { code: upper } });
    if (existing) return res.status(409).json({ error: "A coupon with this code already exists" });

    const coupon = await prisma.coupon.create({
      data: {
        ...data,
        code: upper,
        badgeText: data.badgeText || null,
        affiliateCode: data.affiliateCode ? data.affiliateCode.toUpperCase() : null,
        startsAt: data.startsAt ? new Date(data.startsAt) : undefined,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined,
      },
    });
    res.status(201).json(coupon);
  } catch (err) {
    next(err);
  }
});

// Admin / Marketing Manager: list all coupons with redemption counts.
router.get("/", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (_req, res, next) => {
  try {
    const coupons = await prisma.coupon.findMany({
      include: {
        seller: { select: { id: true, companyName: true } },
        _count: { select: { redemptions: true, clippedBy: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(coupons);
  } catch (err) {
    next(err);
  }
});

// Admin / Marketing Manager: deactivate or toggle coupon active state.
router.patch("/:id/deactivate", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const coupon = await prisma.coupon.update({ where: { id: req.params.id }, data: { active: false } });
    res.json(coupon);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/toggle", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Coupon not found" });
    const coupon = await prisma.coupon.update({
      where: { id: existing.id },
      data: { active: !existing.active },
    });
    res.json(coupon);
  } catch (err) {
    next(err);
  }
});

// Amazon-style public/buyer discovery for Clippable Vouchers on Product Cards, PDP, Deals & Search.
router.get("/discover", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { productId, sellerId, categorySlug, applicableTo } = req.query as Record<string, string | undefined>;
    const now = new Date();
    const candidates = await prisma.coupon.findMany({
      where: {
        active: true,
        isClippable: true,
        targetUserIds: { isEmpty: true },
        applicableTo: applicableTo ? { in: [applicableTo, "ALL"] } : { in: ["ORDER", "ALL"] },
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
      },
      orderBy: [{ discountValue: "desc" }, { createdAt: "desc" }],
      take: 40,
    });

    const filtered = candidates.filter((c) => {
      if (c.usageLimit != null && c.usedCount >= c.usageLimit) return false;
      if (sellerId && c.sellerId && c.sellerId !== sellerId) return false;
      if (categorySlug && c.categorySlug && c.categorySlug !== categorySlug) return false;
      if (productId && c.productIds.length > 0 && !c.productIds.includes(productId)) return false;
      return true;
    });

    let clippedIds = new Set<string>();
    if (req.user?.id && filtered.length > 0) {
      const clipped = await prisma.clippedCoupon.findMany({
        where: { userId: req.user.id, couponId: { in: filtered.map((f) => f.id) }, redeemedAt: null },
        select: { couponId: true },
      });
      clippedIds = new Set(clipped.map((c) => c.couponId));
    }

    res.json(
      filtered.map((c) => ({
        id: c.id,
        code: c.code,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderAmount: c.minOrderAmount,
        maxDiscountAmount: c.maxDiscountAmount,
        badgeText:
          c.badgeText ||
          (c.discountType === "PERCENT" ? `Save ${c.discountValue}% w/ Coupon` : `Save ₹${c.discountValue} w/ Coupon`),
        sellerId: c.sellerId,
        categorySlug: c.categorySlug,
        productIds: c.productIds,
        primeOnly: c.primeOnly,
        firstOrderOnly: c.firstOrderOnly,
        targetSegment: c.targetSegment,
        stackable: c.stackable,
        expiresAt: c.expiresAt,
        clipped: clippedIds.has(c.id),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// Buyer's clipped vouchers + Checkout wallet drawer feed
router.get("/clipped/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const now = new Date();
    const [clippedRows, publicPromos] = await Promise.all([
      prisma.clippedCoupon.findMany({
        where: { userId: req.user!.id, redeemedAt: null },
        include: { coupon: true },
        orderBy: { clippedAt: "desc" },
      }),
      prisma.coupon.findMany({
        where: {
          active: true,
          applicableTo: { in: ["ORDER", "ALL"] },
          OR: [{ targetUserIds: { has: req.user!.id } }, { isClippable: true }],
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          ],
        },
        orderBy: { discountValue: "desc" },
        take: 25,
      }),
    ]);

    const seen = new Set<string>();
    const combined: any[] = [];
    for (const r of clippedRows) {
      if (!r.coupon.active) continue;
      if (r.coupon.expiresAt && r.coupon.expiresAt <= now) continue;
      seen.add(r.coupon.id);
      combined.push({ ...r.coupon, clipped: true });
    }
    for (const p of publicPromos) {
      if (seen.has(p.id)) continue;
      if (p.usageLimit != null && p.usedCount >= p.usageLimit) continue;
      combined.push({ ...p, clipped: false });
    }

    res.json(combined);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/clip", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const coupon = await prisma.coupon.findUnique({ where: { id: req.params.id } });
    if (!coupon || !coupon.active || !coupon.isClippable) {
      return res.status(404).json({ error: "Clippable coupon not found or inactive" });
    }
    const clipped = await prisma.clippedCoupon.upsert({
      where: { userId_couponId: { userId: req.user!.id, couponId: coupon.id } },
      update: { redeemedAt: null, clippedAt: new Date() },
      create: { userId: req.user!.id, couponId: coupon.id },
    });
    res.status(201).json({ clipped: true, couponId: coupon.id, code: coupon.code, record: clipped });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id/clip", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await prisma.clippedCoupon.deleteMany({
      where: { userId: req.user!.id, couponId: req.params.id },
    });
    res.json({ clipped: false });
  } catch (err) {
    next(err);
  }
});

// Buyer-facing: validate a coupon code before checkout (supports ORDER, SUBSCRIPTION, BUYER_PRIME).
router.get("/validate/:code", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const code = String(req.params.code).trim().toUpperCase();
    const scope = (req.query.scope as "ORDER" | "SUBSCRIPTION" | "BUYER_PRIME" | "SERVICE") || "ORDER";
    const subtotalInr = Number(req.query.subtotal || 0);
    const coupon = await prisma.coupon.findUnique({ where: { code } });
    if (!coupon || !coupon.active) return res.status(404).json({ error: "Invalid coupon code" });

    const check = await evaluateCouponEligibility(prisma, {
      coupon,
      userId: req.user!.id,
      scope,
      eligiblePaise: subtotalInr > 0 ? toPaise(subtotalInr) : toPaise(coupon.minOrderAmount || 100000),
    });

    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }

    res.json({
      id: coupon.id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderAmount: coupon.minOrderAmount,
      maxDiscountAmount: coupon.maxDiscountAmount,
      sellerId: coupon.sellerId,
      categorySlug: coupon.categorySlug,
      productIds: coupon.productIds,
      stackable: coupon.stackable,
      applicableTo: coupon.applicableTo,
      bonusLeadCredits: coupon.bonusLeadCredits,
      badgeText: coupon.badgeText,
      primeOnly: coupon.primeOnly,
      firstOrderOnly: coupon.firstOrderOnly,
      targetSegment: coupon.targetSegment,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
