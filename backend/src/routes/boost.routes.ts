import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { BOOST_DAY_PRESETS, BOOST_MAX_DAYS, BOOST_MIN_DAYS, BOOST_PRICE_PER_DAY_INR, boostAmountForDays } from "../utils/boostPricing";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";

const router = Router();

// Static pricing catalog — public, used to render the boost-purchase UI.
router.get("/pricing", (_req, res) => {
  res.json({ pricePerDayInr: BOOST_PRICE_PER_DAY_INR, presets: BOOST_DAY_PRESETS, minDays: BOOST_MIN_DAYS, maxDays: BOOST_MAX_DAYS });
});

// This seller's boosts across all their products, newest first — powers
// the Boost tab's "your active/past boosts" list.
router.get("/mine", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const boosts = await prisma.productBoost.findMany({
      where: { sellerId: sellerProfile.id },
      include: { product: { select: { id: true, name: true, images: true, status: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(boosts);
  } catch (err) {
    next(err);
  }
});

const checkoutSchema = z.object({
  productId: z.string(),
  days: z.number().int().min(BOOST_MIN_DAYS).max(BOOST_MAX_DAYS),
});

// Creates the boost (PENDING) + kicks off payment — same
// createPaymentOrder/paymentStatus idiom as POST /orders/checkout, minus
// any seller-payout transfer (a boost is platform ad spend, so the whole
// amount stays with the platform). Mock provider settles immediately, same
// as COD/mock order checkout; real Razorpay requires the client to open
// the widget and then call /:id/verify-payment below.
router.post("/checkout", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { productId, days } = checkoutSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product || product.sellerId !== sellerProfile.id) {
      return res.status(404).json({ error: "Product not found" });
    }
    if (product.status !== "ACTIVE") {
      return res.status(400).json({ error: "Only an ACTIVE (approved, live) listing can be boosted." });
    }

    const amountInr = boostAmountForDays(days);
    const paymentOrder = await createPaymentOrder(amountInr, `boost_${sellerProfile.id}_${Date.now()}`);
    const initialPaymentStatus = paymentOrder.provider === "razorpay" ? `razorpay_created:${paymentOrder.orderId}` : `mock_paid:${paymentOrder.orderId}`;

    const boost = await prisma.productBoost.create({
      data: {
        productId,
        sellerId: sellerProfile.id,
        days,
        amountInr,
        paymentStatus: initialPaymentStatus,
        razorpayOrderId: paymentOrder.provider === "razorpay" ? paymentOrder.orderId : null,
        // Mock (and any other instant-settling provider) activates right
        // away, same as mock/COD order checkout — nothing left to wait on.
        ...(paymentOrder.provider === "mock"
          ? { status: "ACTIVE" as const, startAt: new Date(), endAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000) }
          : {}),
      },
      include: { product: { select: { id: true, name: true, images: true, status: true } } },
    });

    if (paymentOrder.provider === "mock") {
      return res.status(201).json({ boost, payment: { provider: "mock", requiresAction: false } });
    }

    res.status(201).json({
      boost,
      payment: {
        provider: "razorpay",
        requiresAction: true,
        keyId: paymentOrder.keyId,
        razorpayOrderId: paymentOrder.orderId,
        amount: paymentOrder.amount,
        currency: paymentOrder.currency,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/verify-payment", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({ razorpayPaymentId: z.string(), razorpaySignature: z.string() });
    const { razorpayPaymentId, razorpaySignature } = schema.parse(req.body);

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const boost = await prisma.productBoost.findUnique({ where: { id: req.params.id } });
    if (!boost || !sellerProfile || boost.sellerId !== sellerProfile.id) {
      return res.status(404).json({ error: "Boost not found" });
    }
    if (!boost.razorpayOrderId) {
      return res.status(400).json({ error: "This boost wasn't created with Razorpay" });
    }
    // Idempotent: a race with the webhook shouldn't double-activate or error.
    if (boost.status === "ACTIVE" || boost.paymentStatus.startsWith("razorpay_paid:")) {
      return res.json({ boost });
    }

    const valid = verifyPaymentSignature(boost.razorpayOrderId, razorpayPaymentId, razorpaySignature);
    if (!valid) {
      return res.status(400).json({ error: "Payment verification failed — signature mismatch." });
    }

    const activated = await activateBoost(boost.id, razorpayPaymentId);
    res.json({ boost: activated });
  } catch (err) {
    next(err);
  }
});

// Shared by the client-side verify call above and the Razorpay webhook
// (see order.routes.ts's razorpayWebhookHandler, extended to recognize
// boost payments) — marks a boost paid + starts its active window,
// exactly once per boost regardless of which path gets there first.
export async function activateBoost(boostId: string, razorpayPaymentId: string) {
  const boost = await prisma.productBoost.findUnique({ where: { id: boostId } });
  if (!boost) return null;
  if (boost.status === "ACTIVE") return boost; // already handled by the other path
  const startAt = new Date();
  return prisma.productBoost.update({
    where: { id: boostId },
    data: {
      status: "ACTIVE",
      startAt,
      endAt: new Date(startAt.getTime() + boost.days * 24 * 60 * 60 * 1000),
      paymentStatus: `razorpay_paid:${razorpayPaymentId}`,
      razorpayPaymentId,
    },
  });
}

// Looked up by razorpayOrderId from the shared webhook when no matching
// Order is found — lets one webhook endpoint settle both order payments
// and boost payments without Razorpay needing to know the difference.
export async function findBoostByRazorpayOrderId(razorpayOrderId: string) {
  return prisma.productBoost.findUnique({ where: { razorpayOrderId } });
}

// Marks a boost's payment as failed/abandoned — mirrors how a failed
// Razorpay order payment cancels the Order in order.routes.ts.
export async function cancelBoostPayment(boostId: string) {
  await prisma.productBoost.updateMany({
    where: { id: boostId, status: "PENDING" },
    data: { status: "CANCELLED", paymentStatus: "razorpay_failed" },
  });
}

export default router;
