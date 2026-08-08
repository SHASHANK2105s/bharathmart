import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { sendEmail } from "../utils/emailAdapter";

const router = Router();

// Mock payment gateway — same pattern as Phase 3's paymentAdapter.js. Swap in
// Razorpay/Stripe here before going live; every other route stays the same.
async function mockCharge(amount: number): Promise<{ ok: true; reference: string }> {
  return { ok: true, reference: `mock_${Date.now()}_${Math.round(amount)}` };
}

const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

interface CheckoutProduct {
  id: string;
  sellerId: string;
  priceMin: number | null;
  priceMax: number | null;
}

// Buyers only ever cart products from one seller at a time — orders are
// scoped to a single seller, mirroring how the mobile app's cart works.
router.post("/checkout", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { items } = checkoutSchema.parse(req.body);
    const products: CheckoutProduct[] = await prisma.product.findMany({
      where: { id: { in: items.map((i) => i.productId) } },
    });
    if (products.length !== items.length) {
      return res.status(400).json({ error: "One or more products not found" });
    }
    const sellerIds = new Set(products.map((p: CheckoutProduct) => p.sellerId));
    if (sellerIds.size > 1) {
      return res.status(400).json({ error: "All items in one checkout must be from the same seller" });
    }

    const priceOf = (p: CheckoutProduct) => p.priceMin ?? p.priceMax ?? 0;
    const total = items.reduce((sum, item) => {
      const product = products.find((p: CheckoutProduct) => p.id === item.productId)!;
      return sum + priceOf(product) * item.quantity;
    }, 0);

    const charge = await mockCharge(total);

    const order = await prisma.order.create({
      data: {
        buyerId: req.user!.id,
        sellerId: [...sellerIds][0],
        totalAmount: total,
        status: "PLACED",
        paymentStatus: charge.ok ? `mock_paid:${charge.reference}` : "mock_failed",
        items: {
          create: items.map((item) => {
            const product = products.find((p: CheckoutProduct) => p.id === item.productId)!;
            return { productId: item.productId, quantity: item.quantity, price: priceOf(product) };
          }),
        },
      },
      include: { items: true, buyer: true, seller: true },
    });

    // Fire-and-forget order-confirmation email; a delivery failure here
    // shouldn't fail the checkout itself (same pattern as the profileView
    // fire-and-forget log in seller.routes.ts).
    sendEmail({
      to: order.buyer.email,
      subject: `BharathMart order confirmed — #${order.id.slice(-8)}`,
      text: `Hi ${order.buyer.name}, your order with ${order.seller.companyName} for ₹${total} has been placed. The seller has been notified and will ship your order.`,
    }).catch(() => undefined);

    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const orders = await prisma.order.findMany({
      where: { buyerId: req.user!.id },
      include: { items: { include: { product: true } }, seller: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

router.get("/seller/me", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const orders = await prisma.order.findMany({
      where: { sellerId: sellerProfile.id },
      include: { items: { include: { product: true } }, buyer: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

// Fulfillment lifecycle only moves forward (PLACED -> CONFIRMED -> SHIPPED ->
// DELIVERED), or can be cancelled from any non-terminal state — mirrors a
// typical logistics flow and stops a seller from e.g. un-shipping an order.
const FORWARD_TRANSITIONS: Record<string, string[]> = {
  PLACED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

const orderStatusSchema = z.object({ status: z.enum(["CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"]) });
const timestampField: Record<string, "confirmedAt" | "shippedAt" | "deliveredAt" | "cancelledAt"> = {
  CONFIRMED: "confirmedAt",
  SHIPPED: "shippedAt",
  DELIVERED: "deliveredAt",
  CANCELLED: "cancelledAt",
};

router.patch("/:id/status", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { status } = orderStatusSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order || order.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your order" });
    }
    if (!FORWARD_TRANSITIONS[order.status]?.includes(status)) {
      return res.status(400).json({ error: `Cannot move an order from ${order.status} to ${status}` });
    }
    const updated = await prisma.order.update({
      where: { id: req.params.id },
      data: { status, [timestampField[status]]: new Date() },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
