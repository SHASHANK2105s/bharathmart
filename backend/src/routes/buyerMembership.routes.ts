import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";
import { evaluateCouponEligibility } from "../utils/couponEngine";
import { fromPaise, toPaise } from "../utils/money";

// Buyer membership tier (Prime-style). Uses verified Razorpay checkout when
// gateway is enabled; instant mock upgrade allowed strictly in non-production mock mode.
const router = Router();

export const PRIME_ANNUAL_PRICE = 999;
export const PRIME_BENEFITS = [
  `Free delivery on every order — no ₹${process.env.FREE_SHIPPING_THRESHOLD || 499} minimum`,
  "Early access to deals before they go public",
  "A Prime badge on your profile",
];

async function getOrCreateMembership(buyerId: string) {
  const existing = await prisma.buyerMembership.findUnique({ where: { buyerId } });
  if (existing) return existing;
  return prisma.buyerMembership.create({ data: { buyerId } });
}

export async function isPrimeMember(buyerId: string): Promise<boolean> {
  const membership = await prisma.buyerMembership.findUnique({ where: { buyerId } });
  if (!membership || membership.tier !== "PRIME" || membership.paymentStatus !== "ACTIVE") return false;
  return !membership.endDate || membership.endDate > new Date();
}

router.use(requireAuth);

router.get("/me", async (req: AuthedRequest, res, next) => {
  try {
    const membership = await getOrCreateMembership(req.user!.id);
    res.json({ ...membership, priceRupees: PRIME_ANNUAL_PRICE, benefits: PRIME_BENEFITS });
  } catch (err) {
    next(err);
  }
});

router.post("/checkout", async (req: AuthedRequest, res, next) => {
  try {
    const rawCoupon = typeof req.body?.couponCode === "string" ? req.body.couponCode.trim().toUpperCase() : "";
    let finalPriceInr = PRIME_ANNUAL_PRICE;
    let discountInr = 0;
    let appliedCouponId: string | null = null;
    let appliedCouponCode: string | null = null;

    if (rawCoupon) {
      const coupon = await prisma.coupon.findUnique({ where: { code: rawCoupon } });
      const check = await evaluateCouponEligibility(prisma, {
        coupon,
        userId: req.user!.id,
        scope: "BUYER_PRIME",
        eligiblePaise: toPaise(PRIME_ANNUAL_PRICE),
      });
      if (!check.ok) {
        return res.status(check.status).json({ error: check.error });
      }
      discountInr = fromPaise(check.discountPaise);
      finalPriceInr = Math.max(1, fromPaise(toPaise(PRIME_ANNUAL_PRICE) - check.discountPaise));
      appliedCouponId = coupon!.id;
      appliedCouponCode = coupon!.code;
    }

    const paymentOrder = await createPaymentOrder(
      finalPriceInr,
      `prime_${req.user!.id}_${Date.now()}`
    );
    await prisma.webhookEventLog.create({
      data: {
        provider: "RAZORPAY_PRIME_INTENT",
        eventId: paymentOrder.orderId,
        eventType: "BUYER_PRIME_MEMBERSHIP",
        signatureValid: true,
        idempotencyKey: `prime_intent:${paymentOrder.orderId}`,
        payloadHash: paymentOrder.orderId,
        status: "PENDING",
        payload: {
          buyerId: req.user!.id,
          tier: "PRIME",
          basePriceInr: PRIME_ANNUAL_PRICE,
          discountInr,
          amountRupees: finalPriceInr,
          couponId: appliedCouponId,
          couponCode: appliedCouponCode,
        },
      },
    });
    res.json({
      tier: "PRIME",
      basePriceInr: PRIME_ANNUAL_PRICE,
      discountInr,
      amountRupees: finalPriceInr,
      appliedCouponCode,
      payment: paymentOrder,
    });
  } catch (err) {
    next(err);
  }
});

const verifySchema = z.object({
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});

router.post("/verify-payment", async (req: AuthedRequest, res, next) => {
  try {
    const data = verifySchema.parse(req.body);
    const valid = verifyPaymentSignature(data.razorpayOrderId, data.razorpayPaymentId, data.razorpaySignature);
    if (!valid) {
      return res.status(400).json({ error: "Payment signature verification failed" });
    }
    const intent = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `prime_intent:${data.razorpayOrderId}` },
    });
    if (!intent) {
      return res.status(400).json({ error: "Unknown Prime membership payment order" });
    }
    const intentData = (intent.payload as {
      buyerId?: string;
      tier?: string;
      couponId?: string | null;
      discountInr?: number;
    } | null) || {};
    if (intentData.buyerId !== req.user!.id || intentData.tier !== "PRIME") {
      return res.status(403).json({ error: "Payment order does not match authenticated buyer" });
    }
    if (intent.status === "PROCESSED") {
      return res.status(409).json({ error: "Membership payment order already processed" });
    }
    const paymentReplay = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `prime_payment:${data.razorpayPaymentId}` },
    });
    if (paymentReplay) {
      return res.status(409).json({ error: "Payment ID has already been applied" });
    }

    const startDate = new Date();
    const endDate = new Date(startDate.getFullYear() + 1, startDate.getMonth(), startDate.getDate());
    const [membership] = await prisma.$transaction(async (tx) => {
      const mem = await tx.buyerMembership.upsert({
        where: { buyerId: req.user!.id },
        update: { tier: "PRIME", startDate, endDate, paymentStatus: "ACTIVE" },
        create: { buyerId: req.user!.id, tier: "PRIME", startDate, endDate, paymentStatus: "ACTIVE" },
      });
      await tx.webhookEventLog.update({
        where: { id: intent.id },
        data: { status: "PROCESSED" },
      });
      await tx.webhookEventLog.create({
        data: {
          provider: "RAZORPAY_PRIME_PAYMENT",
          eventId: data.razorpayPaymentId,
          eventType: "BUYER_PRIME_PAID",
          signatureValid: true,
          idempotencyKey: `prime_payment:${data.razorpayPaymentId}`,
          payloadHash: data.razorpayOrderId,
          status: "PROCESSED",
          payload: { buyerId: req.user!.id },
        },
      });
      if (intentData.couponId) {
        await tx.coupon.updateMany({
          where: { id: intentData.couponId },
          data: { usedCount: { increment: 1 } },
        });
        await tx.couponRedemption.create({
          data: {
            couponId: intentData.couponId,
            userId: req.user!.id,
            discountInr: intentData.discountInr || 0,
          },
        });
      }
      return [mem];
    });
    res.json(membership);
  } catch (err) {
    next(err);
  }
});

const upgradeSchema = z.object({ tier: z.enum(["FREE", "PRIME"]) });

router.post("/upgrade", async (req: AuthedRequest, res, next) => {
  try {
    const { tier } = upgradeSchema.parse(req.body);
    const isMockMode =
      process.env.NODE_ENV !== "production" &&
      (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";

    if (tier === "PRIME" && !isMockMode) {
      return res.status(402).json({
        error: "Prime upgrade requires verified payment via /api/buyer-membership/checkout and /verify-payment",
        code: "PAYMENT_REQUIRED",
      });
    }

    const startDate = new Date();
    const endDate = tier === "PRIME" ? new Date(startDate.getFullYear() + 1, startDate.getMonth(), startDate.getDate()) : null;

    const membership = await prisma.buyerMembership.upsert({
      where: { buyerId: req.user!.id },
      update: { tier, startDate, endDate, paymentStatus: "ACTIVE" },
      create: { buyerId: req.user!.id, tier, startDate, endDate, paymentStatus: "ACTIVE" },
    });

    res.json(membership);
  } catch (err) {
    next(err);
  }
});

export default router;
