import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { PLANS, PLAN_ORDER } from "../utils/plans";
import { getLeadUsageSummary } from "../utils/leadCredits";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";
import { evaluateCouponEligibility } from "../utils/couponEngine";
import { fromPaise, toPaise } from "../utils/money";

const router = Router();

// Static plan catalog (features/pricing) — public, used to render the pricing table.
router.get("/plans", (_req, res) => {
  res.json(PLAN_ORDER.map((tier) => ({ tier, ...PLANS[tier] })));
});

router.get("/me", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const subscription = await prisma.subscription.upsert({
      where: { sellerId: sellerProfile.id },
      update: {},
      create: { sellerId: sellerProfile.id, plan: sellerProfile.membershipTier },
    });
    res.json(subscription);
  } catch (err) {
    next(err);
  }
});

// Powers the usage bar in SubscriptionTab — how many of this month's
// plan-included lead credits this seller has used (see utils/leadCredits.ts).
router.get("/lead-usage", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const usage = await getLeadUsageSummary(sellerProfile.id, sellerProfile.membershipTier);
    res.json(usage);
  } catch (err) {
    next(err);
  }
});

const upgradeSchema = z.object({
  plan: z.enum(["FREE", "SILVER", "GOLD", "PLATINUM"]),
  couponCode: z.string().trim().min(2).max(30).optional(),
});

// Create a Razorpay checkout order for paid plan upgrades (supports IndiaMART-style promo & bonus BuyLead coupons)
router.post("/checkout", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { plan, couponCode } = upgradeSchema.parse(req.body);
    if (plan === "FREE") {
      return res.status(400).json({ error: "Free tier does not require checkout" });
    }
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const planInfo = PLANS[plan];
    let finalPriceInr = planInfo.priceInr;
    let discountInr = 0;
    let appliedCouponId: string | null = null;
    let appliedCouponCode: string | null = null;
    let bonusLeadCredits = 0;

    if (couponCode) {
      const coupon = await prisma.coupon.findUnique({ where: { code: couponCode.toUpperCase() } });
      const check = await evaluateCouponEligibility(prisma, {
        coupon,
        userId: req.user!.id,
        scope: "SUBSCRIPTION",
        eligiblePaise: toPaise(planInfo.priceInr),
      });
      if (!check.ok) {
        return res.status(check.status).json({ error: check.error });
      }
      discountInr = fromPaise(check.discountPaise);
      finalPriceInr = Math.max(1, fromPaise(toPaise(planInfo.priceInr) - check.discountPaise));
      appliedCouponId = coupon!.id;
      appliedCouponCode = coupon!.code;
      bonusLeadCredits = coupon!.bonusLeadCredits || 0;
    }

    const paymentOrder = await createPaymentOrder(
      finalPriceInr,
      `sub_${sellerProfile.id}_${Date.now()}`
    );

    await prisma.webhookEventLog.create({
      data: {
        provider: "RAZORPAY_PLAN_INTENT",
        eventId: paymentOrder.orderId,
        eventType: "SELLER_SUBSCRIPTION",
        signatureValid: true,
        idempotencyKey: `sub_intent:${paymentOrder.orderId}`,
        payloadHash: paymentOrder.orderId,
        status: "PENDING",
        payload: {
          sellerId: sellerProfile.id,
          userId: req.user!.id,
          plan,
          basePriceInr: planInfo.priceInr,
          discountInr,
          amountRupees: finalPriceInr,
          couponId: appliedCouponId,
          couponCode: appliedCouponCode,
          bonusLeadCredits,
        },
      },
    });

    res.json({
      plan,
      basePriceInr: planInfo.priceInr,
      discountInr,
      amountRupees: finalPriceInr,
      appliedCouponCode,
      bonusLeadCredits,
      payment: paymentOrder,
    });
  } catch (err) {
    next(err);
  }
});

const verifySchema = z.object({
  plan: z.enum(["SILVER", "GOLD", "PLATINUM"]),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});

router.post("/verify-payment", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = verifySchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const valid = verifyPaymentSignature(data.razorpayOrderId, data.razorpayPaymentId, data.razorpaySignature);
    if (!valid) {
      return res.status(400).json({ error: "Payment signature verification failed" });
    }

    const intent = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `sub_intent:${data.razorpayOrderId}` },
    });
    if (!intent) {
      return res.status(400).json({ error: "Unknown subscription payment order" });
    }
    const intentData = (intent.payload as {
      sellerId?: string;
      plan?: string;
      couponId?: string | null;
      couponCode?: string | null;
      discountInr?: number;
      bonusLeadCredits?: number;
    } | null) || {};
    if (intentData.sellerId !== sellerProfile.id || intentData.plan !== data.plan) {
      return res.status(403).json({ error: "Payment order does not match this seller or plan" });
    }
    if (intent.status === "PROCESSED") {
      return res.status(409).json({ error: "Subscription payment order already processed" });
    }
    const paymentReplay = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `sub_payment:${data.razorpayPaymentId}` },
    });
    if (paymentReplay) {
      return res.status(409).json({ error: "Payment ID has already been applied" });
    }

    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setFullYear(endDate.getFullYear() + 1);

    const [subscription] = await prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.upsert({
        where: { sellerId: sellerProfile.id },
        update: { plan: data.plan, startDate, endDate, paymentStatus: `paid:${data.razorpayPaymentId}` },
        create: { sellerId: sellerProfile.id, plan: data.plan, startDate, endDate, paymentStatus: `paid:${data.razorpayPaymentId}` },
      });
      await tx.sellerProfile.update({ where: { id: sellerProfile.id }, data: { membershipTier: data.plan } });
      await tx.webhookEventLog.update({
        where: { id: intent.id },
        data: { status: "PROCESSED" },
      });
      await tx.webhookEventLog.create({
        data: {
          provider: "RAZORPAY_PLAN_PAYMENT",
          eventId: data.razorpayPaymentId,
          eventType: "SELLER_SUBSCRIPTION_PAID",
          signatureValid: true,
          idempotencyKey: `sub_payment:${data.razorpayPaymentId}`,
          payloadHash: data.razorpayOrderId,
          status: "PROCESSED",
          payload: {
            sellerId: sellerProfile.id,
            plan: data.plan,
            couponCode: intentData.couponCode ?? null,
            bonusLeadCredits: intentData.bonusLeadCredits ?? 0,
          },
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
            subscriptionId: sub.id,
            discountInr: intentData.discountInr || 0,
          },
        });
      }
      return [sub];
    });

    res.json({
      ...subscription,
      appliedCouponCode: intentData.couponCode ?? null,
      bonusLeadCreditsAwarded: intentData.bonusLeadCredits ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/upgrade", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { plan } = upgradeSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const isMockMode =
      process.env.NODE_ENV !== "production" &&
      (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";

    if (plan !== "FREE" && !isMockMode) {
      return res.status(402).json({
        error: "Paid subscription upgrade requires verified payment via /api/subscriptions/checkout and /verify-payment",
        code: "PAYMENT_REQUIRED",
      });
    }

    const startDate = new Date();
    const endDate = plan === "FREE" ? null : new Date(startDate.getFullYear() + 1, startDate.getMonth(), startDate.getDate());

    const [subscription] = await prisma.$transaction([
      prisma.subscription.upsert({
        where: { sellerId: sellerProfile.id },
        update: { plan, startDate, endDate, paymentStatus: "ACTIVE" },
        create: { sellerId: sellerProfile.id, plan, startDate, endDate, paymentStatus: "ACTIVE" },
      }),
      prisma.sellerProfile.update({ where: { id: sellerProfile.id }, data: { membershipTier: plan } }),
    ]);

    res.json(subscription);
  } catch (err) {
    next(err);
  }
});

export default router;
