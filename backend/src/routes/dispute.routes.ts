import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { executeOrderRefund } from "../utils/refundHelper";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";
import { getTaxPolicy, recordRefundLedger } from "../services/ledger.service";
import { escrowMilestoneEngine } from "../utils/escrowMilestoneEngine";
import { percentOfPaise, toPaise } from "../utils/money";

// Formal dispute resolution / buyer protection (gap-analysis item #5).
// See DisputeCase's schema comment for how this differs from
// ReturnRequest (self-serve, no adjudication) and Report (flags a
// listing, not tied to an order).
const router = Router();

router.use(requireAuth);

// SLA window for a first admin response — see DisputeCase.slaDueAt's
// schema comment on why this is a single constant rather than a policy
// table (there's only ever been the one tier so far).
const DISPUTE_SLA_HOURS = 72;

const disputeInclude = {
  evidence: { orderBy: { createdAt: "asc" as const } },
  order: { select: { id: true, totalAmount: true, razorpayPaymentId: true, createdAt: true } },
  seller: { select: { companyName: true, userId: true } },
  buyer: { select: { name: true, email: true } },
};

async function loadDispute(id: string) {
  return prisma.disputeCase.findUnique({ where: { id }, include: disputeInclude });
}

function partyOf(dispute: NonNullable<Awaited<ReturnType<typeof loadDispute>>>, userId: string) {
  return { isBuyer: dispute.buyerId === userId, isSeller: dispute.seller.userId === userId };
}

// --- Open a dispute ---

const openSchema = z.object({
  orderId: z.string(),
  reason: z.string().min(10).max(1000),
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const { orderId, reason } = openSchema.parse(req.body);
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return res.status(404).json({ error: "Order not found" });

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: order.sellerId } });
    const isBuyer = order.buyerId === req.user!.id;
    const isSeller = sellerProfile?.userId === req.user!.id;
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not your order" });

    // One live dispute per order at a time — a second one while the first
    // is still open would just fork the same disagreement into two
    // threads an admin has to reconcile. Nothing stops opening a NEW one
    // after the first RESOLVED, if something else goes wrong later.
    const existing = await prisma.disputeCase.findFirst({
      where: { orderId, status: { not: "RESOLVED" } },
    });
    if (existing) return res.status(409).json({ error: "There's already an open dispute on this order", disputeId: existing.id });

    const now = new Date();
    const dispute = await prisma.disputeCase.create({
      data: {
        orderId,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        openedBy: isBuyer ? "BUYER" : "SELLER",
        openedByUserId: req.user!.id,
        reason,
        slaDueAt: new Date(now.getTime() + DISPUTE_SLA_HOURS * 60 * 60 * 1000),
      },
      include: disputeInclude,
    });

    await escrowMilestoneEngine.freezeForDispute(orderId, undefined, dispute.id).catch(() => undefined);

    // Notify the OTHER party (not whoever just opened it) and admins.
    // There's no "notify all admins" helper elsewhere in this codebase
    // (admin.routes.ts's own dashboards are pull, not push), so this only
    // notifies the counterpart — admins see new disputes via the queue
    // (GET /disputes) itself, same as every other admin moderation queue
    // here (Report, seller verification, etc.).
    const notifyUserId = isBuyer ? sellerProfile!.userId : order.buyerId;
    notify({
      userId: notifyUserId,
      type: "ORDER_STATUS",
      message: `A dispute was opened on order #${orderId.slice(-8)}.`,
      link: isBuyer ? "/dashboard/seller" : "/dashboard/buyer",
    });

    res.status(201).json(dispute);
  } catch (err) {
    next(err);
  }
});

// --- Evidence ---

const evidenceSchema = z.object({
  url: z.string().refine((v) => isSafeMediaOrUploadUrl(v), "Invalid or unsafe evidence URL"),
  kind: z.enum(["image", "video"]),
  note: z.string().max(500).optional(),
});

router.post("/:id/evidence", async (req: AuthedRequest, res, next) => {
  try {
    const dispute = await loadDispute(req.params.id);
    if (!dispute) return res.status(404).json({ error: "Dispute not found" });

    const { isBuyer, isSeller } = partyOf(dispute, req.user!.id);
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not part of this dispute" });
    if (dispute.status === "RESOLVED") return res.status(400).json({ error: "This dispute is already resolved" });

    const data = evidenceSchema.parse(req.body);
    const [evidence] = await prisma.$transaction([
      prisma.disputeEvidence.create({
        data: { disputeId: dispute.id, uploadedByUserId: req.user!.id, ...data },
      }),
      // First evidence on an OPEN case advances it — spec's
      // OPEN -> EVIDENCE_SUBMITTED -> UNDER_REVIEW -> RESOLVED lifecycle.
      // Later evidence (either side adding more) doesn't move it
      // backwards or sideways once an admin has already started
      // UNDER_REVIEW.
      ...(dispute.status === "OPEN"
        ? [prisma.disputeCase.update({ where: { id: dispute.id }, data: { status: "EVIDENCE_SUBMITTED" } })]
        : []),
    ]);

    res.status(201).json(evidence);
  } catch (err) {
    next(err);
  }
});

// --- Buyer/seller views ---

router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const disputes = await prisma.disputeCase.findMany({
      where: { OR: [{ buyerId: req.user!.id }, ...(sellerProfile ? [{ sellerId: sellerProfile.id }] : [])] },
      include: disputeInclude,
      orderBy: { createdAt: "desc" },
    });
    res.json(disputes);
  } catch (err) {
    next(err);
  }
});

router.get("/order/:orderId", async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.orderId } });
    if (!order) return res.status(404).json({ error: "Order not found" });
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: order.sellerId } });
    const allowed = order.buyerId === req.user!.id || sellerProfile?.userId === req.user!.id;
    if (!allowed) return res.status(403).json({ error: "Not your order" });

    const disputes = await prisma.disputeCase.findMany({
      where: { orderId: req.params.orderId },
      include: disputeInclude,
      orderBy: { createdAt: "desc" },
    });
    res.json(disputes);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const dispute = await loadDispute(req.params.id);
    if (!dispute) return res.status(404).json({ error: "Dispute not found" });
    const { isBuyer, isSeller } = partyOf(dispute, req.user!.id);
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN" || req.user!.role === "FINANCE_OFFICER" || req.user!.role === "SUPPORT_AGENT" || req.user!.role === "SUPER_ADMIN";
    if (!isBuyer && !isSeller && !isAdmin) return res.status(403).json({ error: "Not part of this dispute" });
    res.json(dispute);
  } catch (err) {
    next(err);
  }
});

// --- Admin triage ---

router.get("/", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT"), async (req: AuthedRequest, res, next) => {
  try {
    const statusFilter = typeof req.query.status === "string" ? req.query.status : undefined;
    const disputes = await prisma.disputeCase.findMany({
      where: statusFilter ? { status: statusFilter as any } : undefined,
      include: disputeInclude,
      orderBy: [{ status: "asc" }, { slaDueAt: "asc" }],
    });
    res.json(disputes);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/review", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT"), async (req: AuthedRequest, res, next) => {
  try {
    const dispute = await prisma.disputeCase.findUnique({ where: { id: req.params.id } });
    if (!dispute) return res.status(404).json({ error: "Dispute not found" });
    if (dispute.status === "RESOLVED") return res.status(400).json({ error: "This dispute is already resolved" });
    const updated = await prisma.disputeCase.update({ where: { id: dispute.id }, data: { status: "UNDER_REVIEW" } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const resolveSchema = z.object({
  resolution: z.enum(["REFUND_BUYER", "REPLACEMENT", "NO_ACTION"]),
  resolutionNote: z.string().max(1000).optional(),
  // Defaults to the order's full totalAmount when resolution is
  // REFUND_BUYER and this is omitted — an admin only needs to set it for
  // a partial refund.
  refundAmount: z.number().positive().optional(),
});

router.patch("/:id/resolve", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const dispute = await loadDispute(req.params.id);
    if (!dispute) return res.status(404).json({ error: "Dispute not found" });
    if (dispute.status === "RESOLVED") return res.status(400).json({ error: "This dispute is already resolved" });

    const { resolution, resolutionNote, refundAmount: requestedAmount } = resolveSchema.parse(req.body);

    const claimed = await prisma.disputeCase.updateMany({
      where: { id: dispute.id, status: { not: "RESOLVED" } },
      data: { status: "RESOLVED", resolution, resolutionNote, resolvedAt: new Date() },
    });
    if (claimed.count === 0) {
      return res.status(409).json({ error: "Dispute already resolved concurrently" });
    }

    let refundAmount: number | undefined;
    let paymentStatus: string | undefined;
    if (resolution === "REFUND_BUYER") {
      const prevRefunds = await prisma.returnRequest.aggregate({
        where: { orderId: dispute.orderId, status: "REFUNDED" },
        _sum: { refundAmount: true },
      });
      const remainingRefundable = Math.max(0, dispute.order.totalAmount - (prevRefunds._sum.refundAmount ?? 0));
      refundAmount = requestedAmount ?? remainingRefundable;
      if (refundAmount > remainingRefundable + 0.01) {
        await prisma.disputeCase.update({ where: { id: dispute.id }, data: { status: "UNDER_REVIEW", resolvedAt: null } });
        return res.status(400).json({ error: `Requested refund ₹${refundAmount} exceeds remaining refundable balance ₹${remainingRefundable}` });
      }
      const refundRes = await executeOrderRefund({
        orderId: dispute.orderId,
        refundAmount,
        note: `Dispute #${dispute.id.slice(-8)} resolution refund`,
      });
      if (!refundRes.ok) {
        await prisma.disputeCase.update({ where: { id: dispute.id }, data: { status: "UNDER_REVIEW", resolvedAt: null } });
        await prisma.order.update({
          where: { id: dispute.orderId },
          data: { paymentStatus: refundRes.paymentStatus },
        });
        return res.status(502).json({
          error: refundRes.error || "Gateway refund failed; dispute remains open and escalated to Operations.",
          paymentStatus: refundRes.paymentStatus,
        });
      }
      paymentStatus = refundRes.paymentStatus;
      const refundPaise = toPaise(refundAmount);
      const taxPolicy =
        typeof getTaxPolicy === "function"
          ? await getTaxPolicy()
          : { tcsRatePct: 0.5, defaultGstRatePct: 18 };
      const taxableRefundPaise = Math.round(refundPaise / (1 + taxPolicy.defaultGstRatePct / 100));
      await recordRefundLedger({
        orderId: dispute.orderId,
        buyerId: dispute.buyerId,
        sellerId: dispute.sellerId,
        refundPaise,
        tcsReversalPaise: percentOfPaise(taxableRefundPaise, taxPolicy.tcsRatePct),
        idempotencyRef: `disp_${dispute.id}`,
        actorId: req.user!.id,
        description: `Dispute #${dispute.id.slice(-8)} refund`,
      }).catch(() => undefined);
    }

    const [updated] = await prisma.$transaction([
      prisma.disputeCase.update({
        where: { id: dispute.id },
        data: { status: "RESOLVED", resolution, resolutionNote, refundAmount, resolvedAt: new Date() },
        include: disputeInclude,
      }),
      ...(paymentStatus
        ? [prisma.order.update({ where: { id: dispute.orderId }, data: { status: "REFUNDED", refundedAt: new Date(), paymentStatus } })]
        : []),
    ]);

    const resolutionMessage: Record<string, string> = {
      REFUND_BUYER: `resolved with a refund of ₹${(refundAmount ?? 0).toLocaleString("en-IN")}`,
      REPLACEMENT: "resolved in favor of a replacement",
      NO_ACTION: "resolved with no action taken",
    };
    // Both parties get told the outcome — this isn't "notify the other
    // side of your move" like Phase 2's negotiation, it's an admin ruling
    // both sides need to see.
    for (const userId of [dispute.buyerId, dispute.seller.userId]) {
      notify({
        userId,
        type: "ORDER_STATUS",
        message: `Dispute on order #${dispute.orderId.slice(-8)} was ${resolutionMessage[resolution]}.`,
        link: userId === dispute.buyerId ? "/dashboard/buyer" : "/dashboard/seller",
      });
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
