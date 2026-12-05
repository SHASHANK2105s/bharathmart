import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();
router.use(requireAuth, requireRole("SELLER"));

async function syncSellerTasksFromLiveState(sellerId: string) {
  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    pendingOrders,
    unansweredInquiries,
    pendingQuotes,
    overdueLeads,
    lowStockProducts,
    rejectedProducts,
    pendingCerts,
    pendingReturns,
    paymentIssues,
    settlementIssues,
    expiringSub,
  ] = await Promise.all([
    prisma.order.findMany({
      where: { sellerId, status: "PLACED" },
      select: { id: true, totalAmount: true, createdAt: true },
      take: 25,
    }),
    prisma.inquiry.findMany({
      where: { sellerId, status: "NEW" },
      select: { id: true, message: true, createdAt: true },
      take: 25,
    }),
    prisma.quotation.findMany({
      where: { sellerId, status: "PENDING" },
      select: { id: true, validUntil: true, unitPrice: true, moq: true },
      take: 20,
    }),
    prisma.sellerLeadStatus.findMany({
      where: { sellerId, reminderAt: { lte: in7Days } },
      select: { id: true, buyRequirementId: true, reminderAt: true, notes: true },
      take: 20,
    }),
    prisma.product.findMany({
      where: { sellerId, status: "ACTIVE", stock: { not: null, lte: 5 } },
      select: { id: true, name: true, stock: true, lowStockThreshold: true },
      take: 25,
    }),
    prisma.product.findMany({
      where: { sellerId, status: "REJECTED" },
      select: { id: true, name: true },
      take: 20,
    }),
    prisma.sellerCertification.findMany({
      where: { sellerId, status: { in: ["PENDING", "REJECTED"] } },
      select: { id: true, name: true, status: true },
      take: 10,
    }),
    prisma.returnRequest.findMany({
      where: { order: { sellerId }, status: { in: ["REQUESTED", "APPROVED", "PICKED_UP"] } },
      select: { id: true, orderId: true, status: true, reason: true },
      take: 20,
    }),
    prisma.order.findMany({
      where: { sellerId, paymentStatus: { in: ["upi_pending_verification", "refund_failed"] } },
      select: { id: true, paymentStatus: true, totalAmount: true },
      take: 15,
    }),
    prisma.order.findMany({
      where: { sellerId, status: "DELIVERED", razorpayTransferId: null, sellerPayoutAmount: { gt: 0 } },
      select: { id: true, sellerPayoutAmount: true },
      take: 15,
    }),
    prisma.subscription.findFirst({
      where: { sellerId, paymentStatus: "ACTIVE", endDate: { lte: in7Days } },
      orderBy: { endDate: "asc" },
    }),
  ]);

  const candidates: Array<{
    dedupKey: string;
    taskType: string;
    priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    title: string;
    description: string;
    entityType: string;
    entityId: string;
    actionPath: string;
    dueAt?: Date;
  }> = [];

  for (const o of pendingOrders) {
    candidates.push({
      dedupKey: `st_order_${o.id}`,
      taskType: "PENDING_ORDER",
      priority: "URGENT",
      title: `Confirm & dispatch Order #${o.id.slice(-8)} (₹${o.totalAmount})`,
      description: "Buyer order is in PLACED status awaiting confirmation and shipment.",
      entityType: "Order",
      entityId: o.id,
      actionPath: "/dashboard/seller?tab=orders",
      dueAt: new Date(o.createdAt.getTime() + 24 * 3600_000),
    });
  }

  for (const inq of unansweredInquiries) {
    candidates.push({
      dedupKey: `st_inq_${inq.id}`,
      taskType: "UNANSWERED_INQUIRY",
      priority: "HIGH",
      title: `Reply to buyer enquiry #${inq.id.slice(-6)}`,
      description: inq.message.slice(0, 140),
      entityType: "Inquiry",
      entityId: inq.id,
      actionPath: "/dashboard/seller?tab=leads",
      dueAt: new Date(inq.createdAt.getTime() + 12 * 3600_000),
    });
  }

  for (const q of pendingQuotes) {
    candidates.push({
      dedupKey: `st_quote_${q.id}`,
      taskType: "PENDING_QUOTATION",
      priority: "MEDIUM",
      title: `Follow up on pending quotation (₹${q.unitPrice}/unit · MOQ ${q.moq})`,
      description: q.validUntil ? `Valid until ${q.validUntil.toISOString().slice(0, 10)}` : "Awaiting buyer response.",
      entityType: "Quotation",
      entityId: q.id,
      actionPath: "/dashboard/seller?tab=leads",
      dueAt: q.validUntil ?? undefined,
    });
  }

  for (const l of overdueLeads) {
    candidates.push({
      dedupKey: `st_lead_${l.id}`,
      taskType: "FOLLOW_UP_REMINDER",
      priority: "HIGH",
      title: `Lead follow-up reminder`,
      description: l.notes || `Scheduled follow-up for RFQ ${l.buyRequirementId}.`,
      entityType: "SellerLeadStatus",
      entityId: l.id,
      actionPath: "/dashboard/seller?tab=leads",
      dueAt: l.reminderAt ?? undefined,
    });
  }

  for (const p of lowStockProducts) {
    candidates.push({
      dedupKey: `st_low_${p.id}`,
      taskType: "LOW_STOCK",
      priority: (p.stock ?? 0) === 0 ? "URGENT" : "HIGH",
      title: `${(p.stock ?? 0) === 0 ? "Out of stock" : "Low stock"}: ${p.name} (${p.stock} left)`,
      description: `Threshold is ${p.lowStockThreshold ?? 5} units. Restock to avoid lost Buy Box sales.`,
      entityType: "Product",
      entityId: p.id,
      actionPath: "/dashboard/seller?tab=inventory",
    });
  }

  for (const rp of rejectedProducts) {
    candidates.push({
      dedupKey: `st_rej_${rp.id}`,
      taskType: "REJECTED_LISTING",
      priority: "MEDIUM",
      title: `Fix rejected listing: ${rp.name}`,
      description: "Review moderation feedback and resubmit product listing.",
      entityType: "Product",
      entityId: rp.id,
      actionPath: "/dashboard/seller?tab=products",
    });
  }

  for (const c of pendingCerts) {
    candidates.push({
      dedupKey: `st_cert_${c.id}`,
      taskType: "EXPIRING_DOC",
      priority: "MEDIUM",
      title: `Certification requires attention (${c.status}): ${c.name}`,
      description: "Upload or renew certification document for buyer trust verification.",
      entityType: "SellerCertification",
      entityId: c.id,
      actionPath: "/dashboard/seller?tab=profile",
    });
  }

  for (const r of pendingReturns) {
    candidates.push({
      dedupKey: `st_ret_${r.id}`,
      taskType: "PENDING_RETURN",
      priority: "HIGH",
      title: `Action return (${r.status}) on Order #${r.orderId.slice(-8)}`,
      description: r.reason,
      entityType: "ReturnRequest",
      entityId: r.id,
      actionPath: "/dashboard/seller?tab=returns",
    });
  }

  for (const pi of paymentIssues) {
    candidates.push({
      dedupKey: `st_pay_${pi.id}`,
      taskType: "PAYMENT_ISSUE",
      priority: "HIGH",
      title: `Payment verification/issue (${pi.paymentStatus}) on Order #${pi.id.slice(-8)}`,
      description: `Order amount ₹${pi.totalAmount}.`,
      entityType: "Order",
      entityId: pi.id,
      actionPath: "/dashboard/seller?tab=orders",
    });
  }

  for (const si of settlementIssues) {
    candidates.push({
      dedupKey: `st_settle_${si.id}`,
      taskType: "SETTLEMENT_ISSUE",
      priority: "MEDIUM",
      title: `Pending settlement release for delivered Order #${si.id.slice(-8)}`,
      description: `Net seller payout ₹${si.sellerPayoutAmount} awaiting settlement batch.`,
      entityType: "Order",
      entityId: si.id,
      actionPath: "/dashboard/seller?tab=financials",
    });
  }

  if (expiringSub) {
    candidates.push({
      dedupKey: `st_sub_${expiringSub.id}`,
      taskType: "SUBSCRIPTION_EXPIRY",
      priority: "HIGH",
      title: `Plan "${expiringSub.plan}" expiring on ${expiringSub.endDate?.toISOString().slice(0, 10)}`,
      description: "Renew subscription to preserve lead credits and visibility.",
      entityType: "Subscription",
      entityId: expiringSub.id,
      actionPath: "/dashboard/seller?tab=subscription",
      dueAt: expiringSub.endDate ?? undefined,
    });
  }

  for (const c of candidates) {
    await prisma.sellerTask.upsert({
      where: { dedupKey: c.dedupKey },
      update: {
        title: c.title,
        description: c.description,
        priority: c.priority,
        dueAt: c.dueAt ?? undefined,
      },
      create: {
        sellerId,
        ...c,
        status: "OPEN",
      },
    });
  }
}

router.get("/today", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    await syncSellerTasksFromLiveState(seller.id);

    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const taskType = typeof req.query.taskType === "string" && req.query.taskType !== "ALL" ? req.query.taskType : undefined;

    const tasks = await prisma.sellerTask.findMany({
      where: {
        sellerId: seller.id,
        ...(status ? { status } : {}),
        ...(taskType ? { taskType } : {}),
      },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
      take: 150,
    });

    const openTasks = tasks.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS");
    const countsByType: Record<string, number> = {};
    for (const t of openTasks) countsByType[t.taskType] = (countsByType[t.taskType] || 0) + 1;

    res.json({
      summary: {
        totalOpen: openTasks.length,
        urgentCount: openTasks.filter((t) => t.priority === "URGENT").length,
        highCount: openTasks.filter((t) => t.priority === "HIGH").length,
        completedCount: tasks.filter((t) => t.status === "DONE").length,
        countsByType,
      },
      tasks,
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const existing = await prisma.sellerTask.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== seller.id) return res.status(404).json({ error: "Task not found" });

    const body = z
      .object({
        status: z.enum(["OPEN", "IN_PROGRESS", "DONE", "DISMISSED"]).optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        dueAt: z.string().nullable().optional(),
      })
      .parse(req.body);

    const updated = await prisma.sellerTask.update({
      where: { id: existing.id },
      data: {
        ...(body.status ? { status: body.status, completedAt: body.status === "DONE" ? new Date() : null } : {}),
        ...(body.priority ? { priority: body.priority } : {}),
        ...(body.dueAt !== undefined ? { dueAt: body.dueAt ? new Date(body.dueAt) : null } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/bulk", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const { taskIds, status } = z
      .object({
        taskIds: z.array(z.string().min(1)).min(1).max(100),
        status: z.enum(["OPEN", "IN_PROGRESS", "DONE", "DISMISSED"]),
      })
      .parse(req.body);

    const updated = await prisma.sellerTask.updateMany({
      where: { id: { in: taskIds }, sellerId: seller.id },
      data: { status, completedAt: status === "DONE" ? new Date() : null },
    });
    res.json({ ok: true, count: updated.count });
  } catch (err) {
    next(err);
  }
});

export default router;
