import { prisma } from "../lib/prisma";
import { raiseOperationalAlert } from "./observability.service";
import { getLatestIntegrationStatus } from "./integrationHealth.service";

export async function syncLiveExceptionsToCommandCenter() {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [
    failedOrders,
    failedPayments,
    delayedShipments,
    overdueDisputes,
    unansweredRfqs,
    failedRefundReturns,
  ] = await Promise.all([
    prisma.order.findMany({
      where: {
        OR: [{ paymentStatus: { contains: "failed" } }, { paymentStatus: "refund_failed" }],
      },
      select: { id: true, totalAmount: true, paymentStatus: true, createdAt: true },
      take: 25,
    }),
    prisma.payment.findMany({
      where: { status: "FAILED" },
      select: { id: true, orderId: true, amount: true, provider: true, failureReason: true },
      take: 25,
    }),
    prisma.order.findMany({
      where: {
        status: { in: ["PLACED", "CONFIRMED", "SHIPPED", "OUT_FOR_DELIVERY"] },
        estimatedDeliveryAt: { lt: now },
      },
      select: { id: true, status: true, estimatedDeliveryAt: true, sellerId: true },
      take: 25,
    }),
    prisma.disputeCase.findMany({
      where: { status: { not: "RESOLVED" }, slaDueAt: { lt: now } },
      select: { id: true, orderId: true, slaDueAt: true },
      take: 25,
    }),
    prisma.buyRequirement.findMany({
      where: { status: "OPEN", createdAt: { lt: oneDayAgo } },
      select: { id: true, description: true, createdAt: true },
      take: 20,
    }),
    prisma.returnRequest.findMany({
      where: { status: "PICKED_UP" },
      select: { id: true, orderId: true, pickedUpAt: true },
      take: 20,
    }),
  ]);

  for (const o of failedOrders) {
    await raiseOperationalAlert({
      alertKey: `ORD_FAIL_${o.id}`,
      category: o.paymentStatus === "refund_failed" ? "REFUND" : "ORDER",
      severity: "HIGH",
      title: `Order #${o.id.slice(-8)} requires payment/refund recovery`,
      description: `Order total ₹${o.totalAmount} has paymentStatus=${o.paymentStatus}.`,
      entityType: "Order",
      entityId: o.id,
      drillDownPath: `/admin?tab=orders`,
    });
  }

  for (const p of failedPayments) {
    await raiseOperationalAlert({
      alertKey: `PAY_FAIL_${p.id}`,
      category: "PAYMENT",
      severity: "HIGH",
      title: `Payment Failure (${p.provider}) on Order #${p.orderId.slice(-8)}`,
      description: p.failureReason || `Amount ₹${p.amount} failed at gateway.`,
      entityType: "Payment",
      entityId: p.id,
      drillDownPath: `/admin?tab=reconciliation`,
    });
  }

  for (const d of delayedShipments) {
    await raiseOperationalAlert({
      alertKey: `SHIP_DELAY_${d.id}`,
      category: "SHIPMENT",
      severity: "MEDIUM",
      title: `Delayed Shipment: Order #${d.id.slice(-8)} (${d.status})`,
      description: `Estimated delivery (${d.estimatedDeliveryAt?.toISOString().slice(0, 10)}) has passed.`,
      entityType: "Order",
      entityId: d.id,
      drillDownPath: `/admin?tab=orders`,
    });
  }

  for (const disp of overdueDisputes) {
    await raiseOperationalAlert({
      alertKey: `DISP_SLA_${disp.id}`,
      category: "DISPUTE",
      severity: "CRITICAL",
      title: `Dispute SLA Breached on Order #${disp.orderId.slice(-8)}`,
      description: `Dispute ${disp.id} passed SLA deadline ${disp.slaDueAt?.toISOString()}.`,
      entityType: "DisputeCase",
      entityId: disp.id,
      drillDownPath: `/admin?tab=disputes`,
    });
  }

  for (const rfq of unansweredRfqs) {
    await raiseOperationalAlert({
      alertKey: `RFQ_UNANSWERED_${rfq.id}`,
      category: "RFQ",
      severity: "LOW",
      title: `Unanswered RFQ (>24h): ${rfq.description.slice(0, 60)}`,
      description: `BuyRequirement ${rfq.id} is still OPEN after 24 hours.`,
      entityType: "BuyRequirement",
      entityId: rfq.id,
      drillDownPath: `/admin?tab=governance`,
    });
  }

  for (const ret of failedRefundReturns) {
    await raiseOperationalAlert({
      alertKey: `RET_REFUND_PENDING_${ret.id}`,
      category: "REFUND",
      severity: "MEDIUM",
      title: `Picked-up Return #${ret.id.slice(-8)} awaiting refund`,
      description: `Return on order #${ret.orderId.slice(-8)} has been picked up and awaits refund completion.`,
      entityType: "ReturnRequest",
      entityId: ret.id,
      drillDownPath: `/admin?tab=returns`,
    });
  }
}

export async function getCommandCenterSnapshot(filters?: {
  from?: Date;
  to?: Date;
  severity?: string;
  category?: string;
  status?: string;
  assignedToId?: string;
  q?: string;
}) {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const dateFilter =
    filters?.from || filters?.to
      ? {
          createdAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {};

  // Live DB Ping
  const dbStart = performance.now();
  let dbHealthy = true;
  let dbLatencyMs = 0;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Number((performance.now() - dbStart).toFixed(2));
  } catch {
    dbHealthy = false;
  }

  const [
    totalOrders,
    ordersAwaitingProcessing,
    failedOrders,
    paymentFailures,
    pendingRefunds,
    pendingSettlements,
    delayedShipments,
    openDisputes,
    pendingSellerVerification,
    pendingProductApprovals,
    unansweredRfqs,
    failedBackgroundJobs,
    notificationFailures,
    criticalSecurityAlerts,
    integrations,
    alerts,
  ] = await Promise.all([
    prisma.order.count({ where: dateFilter }),
    prisma.order.count({ where: { ...dateFilter, status: { in: ["PLACED", "CONFIRMED"] } } }),
    prisma.order.count({
      where: {
        ...dateFilter,
        OR: [{ paymentStatus: { contains: "failed" } }, { paymentStatus: "refund_failed" }],
      },
    }),
    prisma.payment.count({ where: { ...dateFilter, status: "FAILED" } }),
    prisma.returnRequest.count({ where: { status: { in: ["APPROVED", "PICKED_UP"] } } }),
    prisma.order.count({
      where: {
        status: { notIn: ["CANCELLED", "REFUNDED"] },
        sellerPayoutAmount: { not: null },
        razorpayTransferId: null,
        OR: [
          { razorpayPaymentId: { not: null } },
          { paymentStatus: { startsWith: "cashfree_paid" } },
          { paymentStatus: "upi_verified" },
          { codCollected: true },
        ],
      },
    }),
    prisma.order.count({
      where: {
        status: { in: ["PLACED", "CONFIRMED", "SHIPPED", "OUT_FOR_DELIVERY"] },
        estimatedDeliveryAt: { lt: now },
      },
    }),
    prisma.disputeCase.count({ where: { status: { not: "RESOLVED" } } }),
    prisma.sellerProfile.count({
      where: { OR: [{ verificationStatus: "PENDING" }, { status: "PENDING" }] },
    }),
    prisma.product.count({ where: { status: "PENDING" } }),
    prisma.buyRequirement.count({ where: { status: "OPEN", createdAt: { lt: oneDayAgo } } }),
    prisma.deadLetterJob.count({ where: { replayedAt: null } }),
    prisma.backgroundJob.count({
      where: {
        jobType: { in: ["ORDER_NOTIFICATION", "EMAIL_DELIVERY", "SMS_DELIVERY", "PUSH_NOTIFICATION"] },
        status: { in: ["FAILED", "DEAD_LETTER"] },
      },
    }),
    prisma.securityEventLog.count({
      where: { status: { in: ["OPEN", "INVESTIGATING"] }, severity: { in: ["HIGH", "CRITICAL"] } },
    }),
    getLatestIntegrationStatus().catch(() => []),
    prisma.opsAlert.findMany({
      where: {
        ...(filters?.severity && filters.severity !== "ALL" ? { severity: filters.severity } : {}),
        ...(filters?.category && filters.category !== "ALL" ? { category: filters.category } : {}),
        ...(filters?.status && filters.status !== "ALL" ? { status: filters.status } : {}),
        ...(filters?.assignedToId ? { assignedToId: filters.assignedToId } : {}),
        ...(filters?.from || filters?.to ? dateFilter : {}),
        ...(filters?.q
          ? {
              OR: [
                { title: { contains: filters.q, mode: "insensitive" } },
                { description: { contains: filters.q, mode: "insensitive" } },
                { entityId: { contains: filters.q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        activities: { orderBy: { createdAt: "desc" }, take: 10 },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 150,
    }),
  ]);

  const integrationOutages = integrations.filter((i) => i.status === "DOWN").length;
  const aiServices = integrations.filter((i) => i.category === "AI" || i.category === "SEARCH");
  const aiUpCount = aiServices.filter((i) => i.status === "HEALTHY").length;

  return {
    generatedAt: now.toISOString(),
    metrics: {
      totalOrders,
      ordersAwaitingProcessing,
      failedOrders,
      paymentFailures,
      pendingRefunds,
      pendingSettlements,
      delayedShipments,
      openDisputes,
      pendingSellerVerification,
      pendingProductApprovals,
      unansweredRfqs,
      failedBackgroundJobs,
      integrationOutages,
      databaseHealth: { status: dbHealthy ? "HEALTHY" : "DOWN", latencyMs: dbLatencyMs },
      aiServiceHealth: {
        total: aiServices.length,
        healthy: aiUpCount,
        status: aiUpCount === aiServices.length && aiServices.length > 0 ? "HEALTHY" : aiUpCount > 0 ? "DEGRADED" : "FALLBACK_ACTIVE",
      },
      notificationDeliveryFailures: notificationFailures,
      criticalSecurityAlerts,
    },
    exceptionQueue: alerts,
  };
}
