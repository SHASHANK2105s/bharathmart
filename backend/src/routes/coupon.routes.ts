import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

const couponSchema = z.object({
  code: z.string().min(3).max(30),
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
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
});

// Admin / Marketing Manager: create a coupon.
router.post("/", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = couponSchema.parse(req.body);
    const existing = await prisma.coupon.findUnique({ where: { code: data.code.trim().toUpperCase() } });
    if (existing) return res.status(409).json({ error: "A coupon with this code already exists" });
    const coupon = await prisma.coupon.create({
      data: {
        ...data,
        code: data.code.trim().toUpperCase(),
        startsAt: data.startsAt ? new Date(data.startsAt) : undefined,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined,
      },
    });
    res.status(201).json(coupon);
  } catch (err) {
    next(err);
  }
});

// Admin / Marketing Manager: list all coupons.
router.get("/", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (_req, res, next) => {
  try {
    const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: "desc" } });
    res.json(coupons);
  } catch (err) {
    next(err);
  }
});

// Admin / Marketing Manager: deactivate a coupon (soft — keeps history/usedCount intact).
router.patch("/:id/deactivate", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const coupon = await prisma.coupon.update({ where: { id: req.params.id }, data: { active: false } });
    res.json(coupon);
  } catch (err) {
    next(err);
  }
});

// Buyer-facing: check a coupon before checkout (checkout itself re-validates
// server-side regardless — this is just for instant UI feedback).
router.get("/validate/:code", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const code = String(req.params.code).trim().toUpperCase();
    const coupon = await prisma.coupon.findUnique({ where: { code } });
    if (!coupon || !coupon.active) return res.status(404).json({ error: "Invalid coupon code" });
    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) {
      return res.status(400).json({ error: "This coupon promotion has not started yet" });
    }
    if (coupon.expiresAt && coupon.expiresAt < now) {
      return res.status(400).json({ error: "This coupon has expired" });
    }
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
      return res.status(400).json({ error: "This coupon has reached its usage limit" });
    }
    if (coupon.targetUserIds.length > 0 && !coupon.targetUserIds.includes(req.user!.id)) {
      return res.status(403).json({ error: "This coupon is restricted to eligible customer accounts" });
    }
    res.json({
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderAmount: coupon.minOrderAmount,
      maxDiscountAmount: coupon.maxDiscountAmount,
      sellerId: coupon.sellerId,
      categorySlug: coupon.categorySlug,
      productIds: coupon.productIds,
      stackable: coupon.stackable,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
