import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";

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
    const paymentOrder = await createPaymentOrder(
      PRIME_ANNUAL_PRICE,
      `prime_${req.user!.id}_${Date.now()}`
    );
    res.json({ tier: "PRIME", amountRupees: PRIME_ANNUAL_PRICE, payment: paymentOrder });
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
    const startDate = new Date();
    const endDate = new Date(startDate.getFullYear() + 1, startDate.getMonth(), startDate.getDate());
    const membership = await prisma.buyerMembership.upsert({
      where: { buyerId: req.user!.id },
      update: { tier: "PRIME", startDate, endDate, paymentStatus: "ACTIVE" },
      create: { buyerId: req.user!.id, tier: "PRIME", startDate, endDate, paymentStatus: "ACTIVE" },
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
