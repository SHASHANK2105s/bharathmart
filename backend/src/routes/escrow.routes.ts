import { Router } from "express";
import { z } from "zod";
import { requireAuth, AuthedRequest } from "../middleware/auth";
import { escrowMilestoneEngine } from "../utils/escrowMilestoneEngine";
import { prisma } from "../lib/prisma";

const router = Router();

// GET /api/escrow/order/:orderId
router.get("/order/:orderId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { orderId } = req.params;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { seller: true },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found." });
    }

    const userId = req.user!.id;
    const role = req.user!.role;
    const isBuyer = order.buyerId === userId;
    const isSeller = order.seller.userId === userId;
    const isAdmin = ["ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "FINANCE_OFFICER"].includes(role);

    if (!isBuyer && !isSeller && !isAdmin) {
      return res.status(403).json({ error: "Unauthorized access to this order's escrow account." });
    }

    const escrow = await escrowMilestoneEngine.getOrCreateOrderEscrow(orderId);
    res.json(escrow);
  } catch (err) {
    next(err);
  }
});

const submitProofSchema = z.object({
  milestoneId: z.string().min(1),
  documentUrl: z.string().optional(),
  trackingNumber: z.string().optional(),
  notes: z.string().max(1000).optional(),
});

// POST /api/escrow/order/:orderId/proof
router.post("/order/:orderId/proof", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { orderId } = req.params;
    const body = submitProofSchema.parse(req.body);
    const result = await escrowMilestoneEngine.submitMilestoneProof(
      orderId,
      body.milestoneId,
      req.user!.id,
      {
        documentUrl: body.documentUrl,
        trackingNumber: body.trackingNumber,
        notes: body.notes,
      }
    );
    res.json(result);
  } catch (err: any) {
    if (err.message?.includes("Only the assigned supplier")) {
      return res.status(403).json({ error: err.message });
    }
    next(err);
  }
});

const releaseSchema = z.object({
  milestoneId: z.string().min(1),
});

// POST /api/escrow/order/:orderId/release
router.post("/order/:orderId/release", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { orderId } = req.params;
    const body = releaseSchema.parse(req.body);
    const isAdmin = ["ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "FINANCE_OFFICER"].includes(req.user!.role);
    const result = await escrowMilestoneEngine.releaseMilestone(
      orderId,
      body.milestoneId,
      req.user!.id,
      isAdmin
    );
    res.json(result);
  } catch (err: any) {
    if (err.message?.includes("Only the purchasing buyer")) {
      return res.status(403).json({ error: err.message });
    }
    next(err);
  }
});

export default router;


