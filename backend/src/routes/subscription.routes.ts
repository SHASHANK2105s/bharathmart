import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { PLANS, PLAN_ORDER } from "../utils/plans";
import { getLeadUsageSummary } from "../utils/leadCredits";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";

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

const upgradeSchema = z.object({ plan: z.enum(["FREE", "SILVER", "GOLD", "PLATINUM"]) });

// Create a Razorpay checkout order for paid plan upgrades
router.post("/checkout", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { plan } = upgradeSchema.parse(req.body);
    if (plan === "FREE") {
      return res.status(400).json({ error: "Free tier does not require checkout" });
    }
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const planInfo = PLANS[plan];
    const paymentOrder = await createPaymentOrder(
      planInfo.priceInr,
      `sub_${sellerProfile.id}_${Date.now()}`
    );

    res.json({
      plan,
      amountRupees: planInfo.priceInr,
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

    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setFullYear(endDate.getFullYear() + 1);

    const [subscription] = await prisma.$transaction([
      prisma.subscription.upsert({
        where: { sellerId: sellerProfile.id },
        update: { plan: data.plan, startDate, endDate, paymentStatus: `paid:${data.razorpayPaymentId}` },
        create: { sellerId: sellerProfile.id, plan: data.plan, startDate, endDate, paymentStatus: `paid:${data.razorpayPaymentId}` },
      }),
      prisma.sellerProfile.update({ where: { id: sellerProfile.id }, data: { membershipTier: data.plan } }),
    ]);

    res.json(subscription);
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
