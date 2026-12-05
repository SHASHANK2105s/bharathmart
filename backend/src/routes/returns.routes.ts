import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { computeProRataItemRefundInr } from "../utils/money";
import { executeOrderRefund } from "../utils/refundHelper";

const router = Router();

// Amazon-style self-serve returns, at the OrderItem grain (see
// ReturnRequest's comment in schema.prisma for why: one order can hold
// several items from the same seller, each independently returnable).
//
// Lifecycle: REQUESTED -> APPROVED -> PICKED_UP -> REFUNDED, or
// REQUESTED -> REJECTED. Order.status keeps getting a best-effort coarse
// mirror of whichever return is most "advanced" on that order, purely so
// the existing order-level UI (Track Order, order list badges, which
// predate per-item returns) still shows something sensible — the
// ReturnRequest rows themselves are the source of truth for anything
// return-specific, and that's what the buyer/seller return UI reads.
const RETURN_STATUS_TO_ORDER_STATUS: Record<string, string> = {
  REQUESTED: "RETURN_REQUESTED",
  APPROVED: "RETURN_REQUESTED",
  PICKED_UP: "RETURNED",
  REFUNDED: "REFUNDED",
  // REJECTED has no direct match — handled separately below by reverting
  // to DELIVERED, since a rejected return means nothing actually changed.
};

const returnItemInclude = {
  orderItem: { include: { product: true } },
  order: {
    select: {
      id: true,
      sellerId: true,
      seller: { select: { id: true, companyName: true } },
      status: true,
      razorpayPaymentId: true,
      totalAmount: true,
      discountAmount: true,
      items: { select: { price: true, quantity: true } },
    },
  },
} as const;

// Buyer submits a return request against one line of a delivered order.
const createReturnSchema = z.object({
  orderItemId: z.string(),
  quantity: z.number().int().positive(),
  reason: z.string().min(3).max(500),
});

router.post("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { orderItemId, quantity, reason } = createReturnSchema.parse(req.body);
    const orderItem = await prisma.orderItem.findUnique({
      where: { id: orderItemId },
      include: { order: true, returnRequests: true },
    });
    if (!orderItem || orderItem.order.buyerId !== req.user!.id) {
      return res.status(403).json({ error: "Not your order" });
    }
    if (orderItem.order.status !== "DELIVERED") {
      return res.status(400).json({ error: "Only delivered orders can be returned" });
    }
    // Quantity already tied up in an active (non-rejected) return request
    // for this same line doesn't count against the limit again.
    const alreadyRequested = orderItem.returnRequests
      .filter((r) => r.status !== "REJECTED")
      .reduce((sum, r) => sum + r.quantity, 0);
    if (quantity > orderItem.quantity - alreadyRequested) {
      return res.status(400).json({
        error: `Only ${orderItem.quantity - alreadyRequested} unit(s) of this item are eligible for return.`,
      });
    }

    const returnRequest = await prisma.returnRequest.create({
      data: { orderId: orderItem.orderId, orderItemId, buyerId: req.user!.id, quantity, reason },
      include: returnItemInclude,
    });

    await prisma.order.update({
      where: { id: orderItem.orderId },
      data: { status: "RETURN_REQUESTED", returnReason: reason, returnRequestedAt: new Date() },
    });

    const seller = await prisma.sellerProfile.findUnique({ where: { id: orderItem.order.sellerId } });
    if (seller) {
      notify({
        userId: seller.userId,
        type: "ORDER_STATUS",
        message: `A return was requested for an item on order #${orderItem.orderId.slice(-8)}.`,
        link: `/dashboard/seller`,
      });
    }

    res.status(201).json(returnRequest);
  } catch (err) {
    next(err);
  }
});

router.get("/mine", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const returns = await prisma.returnRequest.findMany({
      where: { buyerId: req.user!.id },
      include: returnItemInclude,
      orderBy: { requestedAt: "desc" },
    });
    res.json(returns);
  } catch (err) {
    next(err);
  }
});

// Seller (or an admin acting on their behalf) sees every return request
// against their own orders.
router.get("/seller", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    let sellerId: string | undefined;
    if (req.user!.role === "SELLER") {
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
      sellerId = sellerProfile.id;
    }
    const returns = await prisma.returnRequest.findMany({
      where: sellerId ? { order: { sellerId } } : undefined,
      include: { ...returnItemInclude, buyer: { select: { name: true, email: true } } },
      orderBy: { requestedAt: "desc" },
    });
    res.json(returns);
  } catch (err) {
    next(err);
  }
});

async function loadOwnedReturn(req: AuthedRequest, id: string) {
  const returnRequest = await prisma.returnRequest.findUnique({ where: { id }, include: returnItemInclude });
  if (!returnRequest) return { returnRequest: null, allowed: false };
  if (req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN" || req.user!.role === "SUPER_ADMIN") return { returnRequest, allowed: true };
  const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
  return { returnRequest, allowed: !!sellerProfile && sellerProfile.id === returnRequest.order.sellerId };
}

// After deciding a return, recompute the coarse order-level status from
// whatever's still outstanding on the order — e.g. rejecting one item's
// return on a multi-item order shouldn't wipe out another item's
// still-active RETURN_REQUESTED/RETURNED state.
async function reconcileOrderStatus(orderId: string) {
  const siblingReturns = await prisma.returnRequest.findMany({ where: { orderId } });
  const active = siblingReturns.filter((r) => r.status !== "REJECTED");
  if (active.length === 0) {
    // Every return on this order was rejected (or there never was one) —
    // the order itself was never actually returned, so it reverts to its
    // pre-return fulfillment state.
    await prisma.order.update({ where: { id: orderId }, data: { status: "DELIVERED" } });
    return;
  }
  // Rank by lifecycle progress so the order reflects whichever return has
  // gone the furthest.
  const rank = ["REQUESTED", "APPROVED", "PICKED_UP", "REFUNDED"];
  const furthest = active.reduce((best, r) => (rank.indexOf(r.status) > rank.indexOf(best.status) ? r : best));
  await prisma.order.update({
    where: { id: orderId },
    data: {
      status: RETURN_STATUS_TO_ORDER_STATUS[furthest.status] as never,
      ...(furthest.status === "PICKED_UP" ? { returnedAt: furthest.pickedUpAt } : {}),
      ...(furthest.status === "REFUNDED" ? { refundedAt: furthest.refundedAt } : {}),
    },
  });
}

const noteSchema = z.object({ note: z.string().max(500).optional() });

router.patch("/:id/approve", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { note } = noteSchema.parse(req.body);
    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });
    if (returnRequest.status !== "REQUESTED") {
      return res.status(400).json({ error: "Only a pending return request can be approved" });
    }
    const updated = await prisma.returnRequest.update({
      where: { id: req.params.id },
      data: { status: "APPROVED", sellerNote: note, decidedAt: new Date() },
      include: returnItemInclude,
    });
    notify({
      userId: returnRequest.buyerId,
      type: "ORDER_STATUS",
      message: `Your return for order #${returnRequest.orderId.slice(-8)} was approved — arrange pickup with the courier.`,
      link: `/dashboard/buyer`,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const rejectSchema = z.object({ note: z.string().min(3).max(500) });

router.patch("/:id/reject", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { note } = rejectSchema.parse(req.body);
    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });
    if (returnRequest.status !== "REQUESTED") {
      return res.status(400).json({ error: "Only a pending return request can be rejected" });
    }
    const updated = await prisma.returnRequest.update({
      where: { id: req.params.id },
      data: { status: "REJECTED", sellerNote: note, decidedAt: new Date() },
      include: returnItemInclude,
    });
    await reconcileOrderStatus(returnRequest.orderId);
    notify({
      userId: returnRequest.buyerId,
      type: "ORDER_STATUS",
      message: `Your return for order #${returnRequest.orderId.slice(-8)} was rejected: ${note}`,
      link: `/dashboard/buyer`,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Seller confirms the courier has collected the returned item(s).
router.patch("/:id/picked-up", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });
    if (returnRequest.status !== "APPROVED") {
      return res.status(400).json({ error: "Only an approved return can be marked picked up" });
    }
    const updated = await prisma.returnRequest.update({
      where: { id: req.params.id },
      data: { status: "PICKED_UP", pickedUpAt: new Date() },
      include: returnItemInclude,
    });
    await prisma.order.update({ where: { id: returnRequest.orderId }, data: { status: "RETURNED", returnedAt: new Date() } });
    notify({
      userId: returnRequest.buyerId,
      type: "ORDER_STATUS",
      message: `Your returned item for order #${returnRequest.orderId.slice(-8)} was picked up — refund coming shortly.`,
      link: `/dashboard/buyer`,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/refund", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });
    if (returnRequest.status !== "PICKED_UP") {
      return res.status(400).json({ error: "Item must be picked up before it can be refunded" });
    }
    const orderSubtotalInr = returnRequest.order.items.reduce(
      (sum, item) => sum + item.price * item.quantity,
      0
    );
    const previouslyRefundedAgg = await prisma.returnRequest.aggregate({
      where: { orderId: returnRequest.orderId, status: "REFUNDED", id: { not: returnRequest.id } },
      _sum: { refundAmount: true },
    });
    const previouslyRefunded = previouslyRefundedAgg._sum.refundAmount ?? 0;
    const maxRemainingInr = Math.max(0, returnRequest.order.totalAmount - previouslyRefunded);

    const refundAmount = computeProRataItemRefundInr({
      itemUnitPriceInr: returnRequest.orderItem.price,
      returnQty: returnRequest.quantity,
      orderSubtotalInr,
      orderDiscountInr: returnRequest.order.discountAmount ?? 0,
      maxRefundableRemainingInr: maxRemainingInr,
    });
    const refundRes = await executeOrderRefund({
      orderId: returnRequest.orderId,
      refundAmount,
      note: `Return #${returnRequest.id.slice(-8)} refund`,
    });
    if (!refundRes.ok) {
      await prisma.order.update({
        where: { id: returnRequest.orderId },
        data: { paymentStatus: refundRes.paymentStatus },
      });
      return res.status(502).json({
        error: refundRes.error || "Payment gateway refund failed; escalated to Operations Command Center.",
        paymentStatus: refundRes.paymentStatus,
      });
    }
    const paymentStatus = refundRes.paymentStatus;
    const updated = await prisma.returnRequest.update({
      where: { id: req.params.id },
      data: { status: "REFUNDED", refundAmount, refundedAt: new Date() },
      include: returnItemInclude,
    });
    // Only mark the entire Order as REFUNDED when total refunded equals order totalAmount (full refund);
    // partial single-item refunds keep coarse status aligned via reconcileOrderStatus.
    if (previouslyRefunded + refundAmount >= returnRequest.order.totalAmount - 0.01) {
      await prisma.order.update({
        where: { id: returnRequest.orderId },
        data: { status: "REFUNDED", refundedAt: new Date(), paymentStatus },
      });
    } else {
      await prisma.order.update({
        where: { id: returnRequest.orderId },
        data: { paymentStatus: `${paymentStatus}_partial` },
      });
      await reconcileOrderStatus(returnRequest.orderId);
    }
    notify({
      userId: returnRequest.buyerId,
      type: "ORDER_STATUS",
      message: `Your refund of ₹${refundAmount.toLocaleString("en-IN")} for order #${returnRequest.orderId.slice(-8)} has been processed.`,
      link: `/dashboard/buyer`,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
