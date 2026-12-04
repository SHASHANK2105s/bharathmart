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
  usageLimit: z.number().int().positive().optional(),
  expiresAt: z.string().datetime().optional(),
});

// Admin: create a coupon.
router.post("/", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const data = couponSchema.parse(req.body);
    const existing = await prisma.coupon.findUnique({ where: { code: data.code.trim().toUpperCase() } });
    if (existing) return res.status(409).json({ error: "A coupon with this code already exists" });
    const coupon = await prisma.coupon.create({
      data: { ...data, code: data.code.trim().toUpperCase(), expiresAt: data.expiresAt ? new Date(data.expiresAt) : undefined },
    });
    res.status(201).json(coupon);
  } catch (err) {
    next(err);
  }
});

// Admin: list all coupons.
router.get("/", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: "desc" } });
    res.json(coupons);
  } catch (err) {
    next(err);
  }
});

// Admin: deactivate a coupon (soft — keeps history/usedCount intact).
router.patch("/:id/deactivate", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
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
    if (coupon.expiresAt && coupon.expiresAt < new Date()) {
      return res.status(400).json({ error: "This coupon has expired" });
    }
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
      return res.status(400).json({ error: "This coupon has reached its usage limit" });
    }
    res.json({
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderAmount: coupon.minOrderAmount,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
