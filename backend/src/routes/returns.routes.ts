import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { computeProRataItemRefundInr, fromPaise, percentOfPaise, splitGstInclusivePaise, toPaise } from "../utils/money";
import { executeOrderRefund } from "../utils/refundHelper";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";
import { recordRefundLedger } from "../services/ledger.service";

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
  REPLACED: "DELIVERED",
  EXCHANGED: "DELIVERED",
  // REJECTED has no direct match — handled separately below by reverting
  // to DELIVERED, since a rejected return means nothing actually changed.
};

const RETURN_WINDOW_DAYS = Math.max(1, Number(process.env.RETURN_WINDOW_DAYS || 14));

const returnItemInclude = {
  orderItem: { include: { product: true } },
  order: {
    select: {
      id: true,
      buyerId: true,
      sellerId: true,
      addressId: true,
      seller: { select: { id: true, companyName: true, state: true, gstNo: true } },
      address: { select: { state: true } },
      status: true,
      razorpayPaymentId: true,
      totalAmount: true,
      discountAmount: true,
      items: { select: { price: true, quantity: true } },
    },
  },
} as const;

// Buyer submits a return/exchange/replacement/claim request against one line of a delivered order.
const createReturnSchema = z.object({
  orderItemId: z.string(),
  quantity: z.number().int().positive(),
  reason: z.string().min(3).max(500),
  claimType: z.enum(["RETURN", "PARTIAL_RETURN", "DAMAGED_ITEM", "MISSING_ITEM", "WRONG_ITEM", "EXCHANGE", "REPLACEMENT"]).optional(),
  resolutionType: z.enum(["REFUND", "REPLACEMENT", "EXCHANGE"]).optional(),
  exchangeVariantId: z.string().optional(),
  evidenceUrls: z.array(z.string().refine((u) => isSafeMediaOrUploadUrl(u), "Invalid or unsafe evidence URL")).max(5).optional(),
});

router.post("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { orderItemId, quantity, reason, claimType, resolutionType, exchangeVariantId, evidenceUrls } = createReturnSchema.parse(req.body);

    const txOut = await prisma.$transaction(async (tx) => {
      // Lock OrderItem row to eliminate concurrent over-claim TOCTOU race
      await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${orderItemId} FOR UPDATE`;
      const orderItem = await tx.orderItem.findUnique({
        where: { id: orderItemId },
        include: { order: true, returnRequests: true },
      });
      if (!orderItem || orderItem.order.buyerId !== req.user!.id) {
        return { errorStatus: 403 as const, error: "Not your order" };
      }
      if (
        orderItem.order.status !== "DELIVERED" &&
        orderItem.order.status !== "RETURN_REQUESTED" &&
        orderItem.order.status !== "RETURNED" &&
        !(orderItem.order.status === "REFUNDED" && orderItem.order.deliveredAt != null)
      ) {
        return { errorStatus: 400 as const, error: "Only delivered orders can be returned" };
      }
      if (orderItem.order.deliveredAt) {
        const elapsedDays = (Date.now() - orderItem.order.deliveredAt.getTime()) / (24 * 3600 * 1000);
        if (elapsedDays > RETURN_WINDOW_DAYS) {
          return { errorStatus: 400 as const, error: `Return window of ${RETURN_WINDOW_DAYS} days from delivery has expired. Please use Warranty Claims if applicable.` };
        }
      }

      const alreadyRequested = orderItem.returnRequests
        .filter((r) => r.status !== "REJECTED")
        .reduce((sum, r) => sum + r.quantity, 0);
      if (quantity > orderItem.quantity - alreadyRequested) {
        return {
          errorStatus: 400 as const,
          error: `Only ${orderItem.quantity - alreadyRequested} unit(s) of this item are eligible for return.`,
        };
      }

      const derivedClaimType = claimType || (quantity < orderItem.quantity ? "PARTIAL_RETURN" : "RETURN");
      const rmaNumber = `RMA-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

      const returnRequest = await tx.returnRequest.create({
        data: {
          orderId: orderItem.orderId,
          orderItemId,
          buyerId: req.user!.id,
          quantity,
          reason,
          rmaNumber,
          claimType: derivedClaimType,
          resolutionType: resolutionType || (derivedClaimType === "REPLACEMENT" || derivedClaimType === "EXCHANGE" ? derivedClaimType : "REFUND"),
          exchangeVariantId: exchangeVariantId ?? null,
          evidenceUrls: evidenceUrls || [],
          returnShippingPayer: ["DAMAGED_ITEM", "MISSING_ITEM", "WRONG_ITEM"].includes(derivedClaimType) ? "SELLER" : "BUYER",
        },
        include: returnItemInclude,
      });

      await tx.order.update({
        where: { id: orderItem.orderId },
        data: { status: "RETURN_REQUESTED", returnReason: reason, returnRequestedAt: new Date() },
      });

      return { errorStatus: null, returnRequest, orderItem };
    });

    if (txOut.errorStatus) {
      return res.status(txOut.errorStatus).json({ error: txOut.error });
    }

    const seller = await prisma.sellerProfile.findUnique({ where: { id: txOut.orderItem.order.sellerId } });
    if (seller) {
      notify({
        userId: seller.userId,
        type: "ORDER_STATUS",
        message: `RMA ${txOut.returnRequest.rmaNumber} requested for order #${txOut.orderItem.orderId.slice(-8)}.`,
        link: `/dashboard/seller`,
      });
    }

    res.status(201).json(txOut.returnRequest);
  } catch (err) {
    next(err);
  }
});

router.get("/mine", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const returns = await prisma.returnRequest.findMany({
      where: { buyerId: req.user!.id },
      include: returnItemInclude,
      orderBy: { requestedAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    });
    res.json(returns);
  } catch (err) {
    next(err);
  }
});

// Seller (or an admin acting on their behalf) sees every return request
// against their own orders.
router.get("/seller", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "LOGISTICS_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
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
      skip: (page - 1) * limit,
      take: limit,
    });
    res.json(returns);
  } catch (err) {
    next(err);
  }
});

async function loadOwnedReturn(req: AuthedRequest, id: string) {
  const returnRequest = await prisma.returnRequest.findUnique({ where: { id }, include: returnItemInclude });
  if (!returnRequest) return { returnRequest: null, allowed: false };
  if (
    req.user!.role === "ADMIN" ||
    req.user!.role === "FINANCE_ADMIN" ||
    req.user!.role === "FINANCE_OFFICER" ||
    req.user!.role === "LOGISTICS_MANAGER" ||
    req.user!.role === "SUPER_ADMIN"
  ) {
    return { returnRequest, allowed: true };
  }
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

router.patch("/:id/approve", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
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

router.patch("/:id/reject", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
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
router.patch("/:id/picked-up", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "LOGISTICS_MANAGER"), async (req: AuthedRequest, res, next) => {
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

router.patch("/:id/inspect", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "LOGISTICS_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        inspectionStatus: z.enum(["PENDING", "PASSED", "FAILED", "PARTIAL_PASS"]),
        inspectionNote: z.string().trim().max(500).optional(),
        returnShippingPayer: z.enum(["BUYER", "SELLER", "PLATFORM"]).optional(),
        returnShippingCostInr: z.number().nonnegative().optional(),
        pickupAwb: z.string().trim().max(100).optional(),
        pickupCourier: z.string().trim().max(100).optional(),
        pickupTrackingStatus: z.string().trim().max(100).optional(),
      })
      .parse(req.body);

    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });

    const updated = await prisma.returnRequest.update({
      where: { id: returnRequest.id },
      data: {
        inspectionStatus: body.inspectionStatus,
        ...(body.inspectionNote !== undefined ? { inspectionNote: body.inspectionNote } : {}),
        ...(body.returnShippingPayer ? { returnShippingPayer: body.returnShippingPayer } : {}),
        ...(body.returnShippingCostInr !== undefined ? { returnShippingCostInr: body.returnShippingCostInr } : {}),
        ...(body.pickupAwb !== undefined ? { pickupAwb: body.pickupAwb } : {}),
        ...(body.pickupCourier !== undefined ? { pickupCourier: body.pickupCourier } : {}),
        ...(body.pickupTrackingStatus !== undefined ? { pickupTrackingStatus: body.pickupTrackingStatus } : {}),
      },
      include: returnItemInclude,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/refund", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });
    if (returnRequest.status !== "PICKED_UP") {
      return res.status(400).json({ error: "Item must be picked up before it can be refunded" });
    }

    // Atomic state transition lock prevents concurrent double-refund TOCTOU races
    const claimed = await prisma.returnRequest.updateMany({
      where: { id: req.params.id, status: "PICKED_UP" },
      data: { status: "REFUNDED", refundedAt: new Date(), approvedById: req.user!.id },
    });
    if (claimed.count === 0) {
      return res.status(409).json({ error: "Return already claimed/refunded by another request." });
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

    const shippingDeductionInr = returnRequest.returnShippingPayer === "BUYER" ? Math.max(0, returnRequest.returnShippingCostInr || 0) : 0;
    const rawRefund = computeProRataItemRefundInr({
      itemUnitPriceInr: returnRequest.orderItem.price,
      returnQty: returnRequest.quantity,
      orderSubtotalInr,
      orderDiscountInr: returnRequest.order.discountAmount ?? 0,
      maxRefundableRemainingInr: maxRemainingInr,
    });
    const refundAmount = Math.max(0, Number((rawRefund - shippingDeductionInr).toFixed(2)));

    let refundRes: { ok: boolean; paymentStatus: string; error?: string };
    try {
      refundRes = await executeOrderRefund({
        orderId: returnRequest.orderId,
        refundAmount,
        note: `RMA ${returnRequest.rmaNumber || returnRequest.id.slice(-8)} refund`,
      });
    } catch (gatewayErr) {
      await prisma.returnRequest.update({ where: { id: req.params.id }, data: { status: "PICKED_UP", refundedAt: null } });
      throw gatewayErr;
    }

    if (!refundRes.ok) {
      await prisma.returnRequest.update({ where: { id: req.params.id }, data: { status: "PICKED_UP", refundedAt: null } });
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
    const gstRatePct = returnRequest.orderItem.gstRatePercent ?? returnRequest.orderItem.product.gstRatePercent ?? 18;
    const refundPaise = toPaise(refundAmount);
    const { taxablePaise, gstPaise } = splitGstInclusivePaise(refundPaise, gstRatePct);
    const sameState =
      Boolean(returnRequest.order.seller?.state && returnRequest.order.address?.state) &&
      returnRequest.order.seller!.state!.trim().toLowerCase() === returnRequest.order.address!.state!.trim().toLowerCase();
    const cgstPaise = sameState ? Math.round(gstPaise / 2) : 0;
    const sgstPaise = sameState ? gstPaise - cgstPaise : 0;
    const igstPaise = sameState ? 0 : gstPaise;
    const tcsReversalPaise = percentOfPaise(taxablePaise, 0.5);

    const creditNote = await prisma.gstCreditDebitNote.create({
      data: {
        noteNumber: `CN-${Date.now().toString(36).toUpperCase()}-${returnRequest.id.slice(-4).toUpperCase()}`,
        noteType: "CREDIT_NOTE",
        orderId: returnRequest.orderId,
        returnRequestId: returnRequest.id,
        sellerId: returnRequest.order.sellerId,
        buyerId: returnRequest.buyerId,
        reason: `RMA ${returnRequest.rmaNumber || returnRequest.id.slice(-8)}: ${returnRequest.reason}`,
        taxableAmountPaise: taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        tcsReversalPaise,
        totalAmountPaise: refundPaise,
        placeOfSupplyState: returnRequest.order.address?.state ?? null,
        sellerGstin: returnRequest.order.seller?.gstNo ?? null,
        issuedById: req.user!.id,
      },
    });

    // Restore returned stock to seller inventory (offer, variant, or base product) if inspection passed
    if (returnRequest.inspectionStatus !== "FAILED") {
      if (returnRequest.orderItem.offerId) {
        await prisma.productOffer
          .update({
            where: { id: returnRequest.orderItem.offerId },
            data: { stock: { increment: returnRequest.quantity } },
          })
          .catch(() => undefined);
      } else if (returnRequest.orderItem.variantId) {
        await prisma.productVariant
          .update({ where: { id: returnRequest.orderItem.variantId }, data: { stock: { increment: returnRequest.quantity } } })
          .catch(() => undefined);
      } else {
        await prisma.product
          .updateMany({
            where: { id: returnRequest.orderItem.productId, stock: { not: null } },
            data: { stock: { increment: returnRequest.quantity } },
          })
          .catch(() => undefined);
      }
    }

    await recordRefundLedger({
      orderId: returnRequest.orderId,
      buyerId: returnRequest.buyerId,
      sellerId: returnRequest.order.sellerId,
      refundPaise,
      tcsReversalPaise,
      idempotencyRef: `ret_${returnRequest.id}`,
      actorId: req.user!.id,
      description: `Refund & GST Credit Note ${creditNote.noteNumber} for RMA ${returnRequest.rmaNumber || returnRequest.id.slice(-8)}`,
    }).catch(() => undefined);

    const updated = await prisma.returnRequest.update({
      where: { id: req.params.id },
      data: { refundAmount, creditNoteId: creditNote.id },
      include: returnItemInclude,
    });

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
      message: `Your refund of ₹${fromPaise(refundPaise).toLocaleString("en-IN")} (Credit Note ${creditNote.noteNumber}) has been processed.`,
      link: `/dashboard/buyer`,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Create a 0-INR Replacement or Exchange Order (prevents duplicate replacement shipments)
router.post("/:id/replace", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const { returnRequest, allowed } = await loadOwnedReturn(req, req.params.id);
    if (!returnRequest || !allowed) return res.status(403).json({ error: "Not your order" });
    if (returnRequest.replacementOrderId) {
      return res.status(409).json({ error: "Replacement order already issued for this RMA", replacementOrderId: returnRequest.replacementOrderId });
    }
    if (returnRequest.status !== "APPROVED" && returnRequest.status !== "PICKED_UP") {
      return res.status(400).json({ error: "Return must be APPROVED or PICKED_UP to issue replacement/exchange" });
    }

    const replacementOrder = await prisma.$transaction(async (tx) => {
      const targetStatus = returnRequest.exchangeVariantId || returnRequest.resolutionType === "EXCHANGE" ? "EXCHANGED" : "REPLACED";
      const lock = await tx.returnRequest.updateMany({
        where: { id: returnRequest.id, replacementOrderId: null },
        data: { status: targetStatus as any },
      });
      if (lock.count === 0) {
        throw new Error("DUPLICATE_REPLACEMENT");
      }

      const order = await tx.order.create({
        data: {
          buyerId: returnRequest.buyerId,
          sellerId: returnRequest.order.sellerId,
          addressId: returnRequest.order.addressId,
          status: "PLACED",
          totalAmount: 0,
          paymentStatus: "replacement_zero_charge",
          items: {
            create: {
              productId: returnRequest.orderItem.productId,
              variantId: returnRequest.exchangeVariantId || returnRequest.orderItem.variantId,
              quantity: returnRequest.quantity,
              price: 0,
            },
          },
        },
      });

      await tx.returnRequest.update({
        where: { id: returnRequest.id },
        data: { replacementOrderId: order.id },
      });
      return order;
    });

    notify({
      userId: returnRequest.buyerId,
      type: "ORDER_STATUS",
      message: `Replacement order #${replacementOrder.id.slice(-8)} created for RMA ${returnRequest.rmaNumber || returnRequest.id.slice(-8)}.`,
      link: `/dashboard/buyer`,
    });
    res.status(201).json({ ok: true, replacementOrderId: replacementOrder.id });
  } catch (err: any) {
    if (err?.message === "DUPLICATE_REPLACEMENT") {
      return res.status(409).json({ error: "Replacement already issued." });
    }
    next(err);
  }
});

// ============================================================================
// WARRANTY REGISTRATION & CLAIMS (MODULE 3)
// ============================================================================

router.get("/warranty/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.user!.role === "SELLER") {
      const sp = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sp) return res.json({ registrations: [], claims: [] });
      const [registrations, claims] = await Promise.all([
        prisma.warrantyRegistration.findMany({ where: { sellerId: sp.id }, orderBy: { createdAt: "desc" }, take: 50 }),
        prisma.warrantyClaim.findMany({ where: { sellerId: sp.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      ]);
      return res.json({ registrations, claims });
    }
    const [registrations, claims] = await Promise.all([
      prisma.warrantyRegistration.findMany({ where: { buyerId: req.user!.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.warrantyClaim.findMany({ where: { buyerId: req.user!.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    res.json({ registrations, claims });
  } catch (err) {
    next(err);
  }
});

router.post("/warranty/register", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        orderItemId: z.string().min(1),
        serialNumber: z.string().trim().max(120).optional(),
        warrantyMonths: z.number().int().min(1).max(120).default(12),
      })
      .parse(req.body);

    const item = await prisma.orderItem.findUnique({ where: { id: body.orderItemId }, include: { order: true } });
    if (!item || item.order.buyerId !== req.user!.id) {
      return res.status(403).json({ error: "Not your order item" });
    }
    if (item.order.status !== "DELIVERED" && !item.order.deliveredAt) {
      return res.status(400).json({ error: "Warranty can only be registered for delivered items" });
    }

    const startsAt = item.order.deliveredAt || new Date();
    const expiresAt = new Date(startsAt.getTime() + body.warrantyMonths * 30 * 24 * 3600 * 1000);
    const reg = await prisma.warrantyRegistration.upsert({
      where: { orderItemId: item.id },
      update: { serialNumber: body.serialNumber ?? undefined, warrantyMonths: body.warrantyMonths, expiresAt },
      create: {
        orderId: item.orderId,
        orderItemId: item.id,
        productId: item.productId,
        buyerId: req.user!.id,
        sellerId: item.order.sellerId,
        serialNumber: body.serialNumber ?? null,
        warrantyMonths: body.warrantyMonths,
        startsAt,
        expiresAt,
      },
    });
    res.status(201).json(reg);
  } catch (err) {
    next(err);
  }
});

router.post("/warranty/claims", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        orderItemId: z.string().min(1),
        claimType: z.enum(["WARRANTY_REPAIR", "WARRANTY_REPLACEMENT", "DAMAGED_TRANSIT", "MISSING_PARTS"]).default("WARRANTY_REPAIR"),
        issueDescription: z.string().trim().min(5).max(1500),
        evidenceUrls: z.array(z.string().refine((u) => isSafeMediaOrUploadUrl(u), "Invalid evidence URL")).max(5).default([]),
      })
      .parse(req.body);

    const item = await prisma.orderItem.findUnique({ where: { id: body.orderItemId }, include: { order: true } });
    if (!item || item.order.buyerId !== req.user!.id) {
      return res.status(403).json({ error: "Not your order item" });
    }
    const reg = await prisma.warrantyRegistration.findUnique({ where: { orderItemId: item.id } });
    if (reg && reg.expiresAt < new Date() && body.claimType.startsWith("WARRANTY_")) {
      return res.status(400).json({ error: "Warranty coverage period has expired" });
    }

    const claim = await prisma.warrantyClaim.create({
      data: {
        claimNumber: `WCLM-${Date.now().toString(36).toUpperCase()}`,
        registrationId: reg?.id ?? null,
        orderId: item.orderId,
        orderItemId: item.id,
        buyerId: req.user!.id,
        sellerId: item.order.sellerId,
        claimType: body.claimType,
        issueDescription: body.issueDescription,
        evidenceUrls: body.evidenceUrls,
      },
    });
    res.status(201).json(claim);
  } catch (err) {
    next(err);
  }
});

router.patch("/warranty/claims/:id", requireAuth, requireRole("SELLER", "ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["UNDER_INSPECTION", "APPROVED", "REPAIR_IN_PROGRESS", "REPLACED", "RESOLVED", "REJECTED"]),
        sellerNote: z.string().trim().max(1000).optional(),
        repairPartnerNote: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);

    const claim = await prisma.warrantyClaim.findUnique({ where: { id: req.params.id } });
    if (!claim) return res.status(404).json({ error: "Warranty claim not found" });
    if (req.user!.role === "SELLER") {
      const sp = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sp || sp.id !== claim.sellerId) return res.status(403).json({ error: "Not your claim" });
    }

    const updated = await prisma.warrantyClaim.update({
      where: { id: claim.id },
      data: {
        status: body.status,
        ...(body.sellerNote !== undefined ? { sellerNote: body.sellerNote } : {}),
        ...(body.repairPartnerNote !== undefined ? { repairPartnerNote: body.repairPartnerNote } : {}),
        ...(body.status === "RESOLVED" || body.status === "REPLACED" ? { resolvedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
