import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { PLANS, PLAN_ORDER } from "../utils/plans";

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

const upgradeSchema = z.object({ plan: z.enum(["FREE", "SILVER", "GOLD", "PLATINUM"]) });

// Mock checkout: no real payment gateway wired up yet (see README) — this immediately
// activates the chosen plan for one year. Swap in Razorpay/Stripe before production.
router.post("/upgrade", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { plan } = upgradeSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setFullYear(endDate.getFullYear() + 1);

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
