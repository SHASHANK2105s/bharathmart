import { prisma } from "../lib/prisma";
import { raiseOperationalAlert } from "./observability.service";
import { getLatestIntegrationStatus } from "./integrationHealth.service";

const ROLE_ALERT_CATEGORIES: Record<string, string[]> = {
  DEVOPS_ENGINEER: ["DATABASE", "AI_SERVICE", "JOB_FAILURE", "INTEGRATION", "RELEASE"],
  SECURITY_OFFICER: ["SECURITY"],
  COMPLIANCE_OFFICER: ["COMPLIANCE", "GRIEVANCE", "SELLER_KYC"],
  CATALOGUE_MANAGER: ["PRODUCT_APPROVAL", "INVENTORY"],
  MARKETING_MANAGER: ["RFQ", "INTEGRATION"],
  CUSTOMER_SUCCESS_MANAGER: ["SELLER_KYC", "DISPUTE", "RFQ", "SUPPORT_SLA"],
  LOGISTICS_MANAGER: ["SHIPMENT", "ORDER"],
  WAREHOUSE_MANAGER: ["INVENTORY", "SHIPMENT"],
  PROCUREMENT_MANAGER: ["PROCUREMENT", "RFQ", "ORDER"],
  INTEGRATION_MANAGER: ["INTEGRATION", "DATABASE", "AI_SERVICE"],
  FINANCE_ADMIN: ["PAYMENT", "REFUND", "SETTLEMENT", "RECONCILIATION"],
  FINANCE_OFFICER: ["PAYMENT", "REFUND", "SETTLEMENT", "RECONCILIATION"],
  SUPPORT_AGENT: ["DISPUTE", "SUPPORT_SLA", "REFUND", "ORDER"],
};

let lastSyncAt = 0;

export async function syncLiveExceptionsToCommandCenter(force = false) {
  if (!force && Date.now() - lastSyncAt < 30_000) {
    return;
  }
  lastSyncAt = Date.now();
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  const [
    failedOrders,
    failedPayments,
    delayedShipments,
    overdueDisputes,
    unansweredRfqs,
    failedRefundReturns,
    openSecurityIncidents,
    overdueGrievances,
    dueTaxTasks,
    pendingReleases,
    pendingStockAdjustments,
    openShipmentExceptions,
    pendingB2bPos,
    reconMismatches,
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
    prisma.securityIncident.findMany({
      where: { status: { in: ["OPEN", "TRIAGED", "INVESTIGATING"] }, severity: { in: ["HIGH", "CRITICAL"] } },
      select: { id: true, incidentNumber: true, title: true, severity: true },
      take: 15,
    }),
    prisma.grievanceRecord.findMany({
      where: { status: { not: "RESOLVED" }, slaDueAt: { lt: in3Days } },
      select: { id: true, grievanceNumber: true, subject: true, slaDueAt: true },
      take: 15,
    }),
    prisma.taxComplianceTask.findMany({
      where: { status: { in: ["UPCOMING", "IN_PROGRESS", "OVERDUE"] }, dueDate: { lt: in3Days } },
      select: { id: true, filingType: true, periodLabel: true, dueDate: true },
      take: 15,
    }),
    prisma.releaseRecord.findMany({
      where: { status: "PENDING_APPROVAL" },
      select: { id: true, versionTag: true, environment: true },
      take: 10,
    }),
    prisma.stockAdjustmentRequest.findMany({
      where: { status: { in: ["PENDING", "PENDING_APPROVAL"] } },
      select: { id: true, deltaQty: true, reason: true },
      take: 15,
    }),
    prisma.shipmentExceptionCase.findMany({
      where: { status: { in: ["OPEN", "INVESTIGATING"] } },
      select: { id: true, caseNumber: true, exceptionType: true, orderId: true },
      take: 15,
    }),
    prisma.buyerPurchaseOrder.findMany({
      where: { status: "PENDING_APPROVAL" },
      select: { id: true, poNumber: true, totalAmountInr: true },
      take: 15,
    }),
    prisma.reconciliationRecord.findMany({
      where: { status: "MISMATCH" },
      select: { id: true, orderId: true, discrepancyPaise: true },
      take: 15,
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
      recommendedAction: "Inspect gateway webhook status and retry reconciliation or contact buyer.",
      assignedToName: "Finance Officer",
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
      recommendedAction: "Review Payment error details in Reconciliation & Ledger.",
      assignedToName: "Finance Officer",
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
      drillDownPath: `/admin?tab=logisticsV6`,
      recommendedAction: "Sync Shiprocket tracking or escalate courier exception case.",
      assignedToName: "Logistics Manager",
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
      recommendedAction: "Assign Support Agent immediately and adjudicate escrow evidence.",
      assignedToName: "Support Agent",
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
      recommendedAction: "Match eligible verified suppliers or engage Customer Success.",
      assignedToName: "Customer Success Manager",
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
      recommendedAction: "Verify return condition and process refund via Returns & Refunds.",
      assignedToName: "Finance Officer",
    });
  }

  for (const inc of openSecurityIncidents) {
    await raiseOperationalAlert({
      alertKey: `SEC_INC_${inc.id}`,
      category: "SECURITY",
      severity: inc.severity === "CRITICAL" ? "CRITICAL" : "HIGH",
      title: `Active Security Incident ${inc.incidentNumber}: ${inc.title}`,
      description: `Security incident requires triage, containment, and post-incident report.`,
      entityType: "SecurityIncident",
      entityId: inc.id,
      drillDownPath: `/admin?tab=securityRiskV6`,
      recommendedAction: "Assign Security Officer, preserve evidence, and contain affected accounts.",
      assignedToName: "Security Officer",
    });
  }

  for (const grv of overdueGrievances) {
    await raiseOperationalAlert({
      alertKey: `COMP_GRV_${grv.id}`,
      category: "COMPLIANCE",
      severity: "HIGH",
      title: `Compliance Grievance SLA Approaching/Breached: ${grv.grievanceNumber}`,
      description: `${grv.subject} (due ${grv.slaDueAt.toISOString().slice(0, 10)})`,
      entityType: "GrievanceRecord",
      entityId: grv.id,
      drillDownPath: `/admin?tab=complianceV6`,
      recommendedAction: "Assign Compliance Officer and resolve within statutory E-Commerce Rules SLA.",
      assignedToName: "Compliance Officer",
    });
  }

  for (const tax of dueTaxTasks) {
    await raiseOperationalAlert({
      alertKey: `COMP_TAX_${tax.id}`,
      category: "COMPLIANCE",
      severity: "MEDIUM",
      title: `Tax Filing Deadline: ${tax.filingType} (${tax.periodLabel})`,
      description: `Due ${tax.dueDate.toISOString().slice(0, 10)} — coordinate with qualified Indian CA.`,
      entityType: "TaxComplianceTask",
      entityId: tax.id,
      drillDownPath: `/admin?tab=complianceV6`,
      recommendedAction: "Export GST/TCS summary and confirm CA filing reference.",
      assignedToName: "Compliance Officer",
    });
  }

  for (const rel of pendingReleases) {
    await raiseOperationalAlert({
      alertKey: `DEV_REL_${rel.id}`,
      category: "RELEASE",
      severity: rel.environment === "PRODUCTION" ? "HIGH" : "LOW",
      title: `Release ${rel.versionTag} awaiting ${rel.environment} approval`,
      description: `Verify build/test checks and obtain Super Admin approval before deployment.`,
      entityType: "ReleaseRecord",
      entityId: rel.id,
      drillDownPath: `/admin?tab=devopsV6`,
      recommendedAction: "Review release notes, test verification, and rollback readiness.",
      assignedToName: "DevOps Engineer",
    });
  }

  for (const adj of pendingStockAdjustments) {
    await raiseOperationalAlert({
      alertKey: `WH_ADJ_${adj.id}`,
      category: "INVENTORY",
      severity: "MEDIUM",
      title: `Warehouse Stock Adjustment (${adj.deltaQty > 0 ? `+${adj.deltaQty}` : adj.deltaQty}) awaiting approval`,
      description: adj.reason,
      entityType: "StockAdjustmentRequest",
      entityId: adj.id,
      drillDownPath: `/admin?tab=logisticsV6`,
      recommendedAction: "Review shrinkage/count evidence and approve or reject adjustment.",
      assignedToName: "Warehouse Manager",
    });
  }

  for (const ex of openShipmentExceptions) {
    await raiseOperationalAlert({
      alertKey: `SHP_EXC_${ex.id}`,
      category: "SHIPMENT",
      severity: "HIGH",
      title: `Shipment Exception ${ex.caseNumber}: ${ex.exceptionType}`,
      description: `Order #${ex.orderId.slice(-8)} requires courier investigation.`,
      entityType: "ShipmentExceptionCase",
      entityId: ex.id,
      drillDownPath: `/admin?tab=logisticsV6`,
      recommendedAction: "Coordinate courier claim or replacement dispatch.",
      assignedToName: "Logistics Manager",
    });
  }

  for (const po of pendingB2bPos) {
    await raiseOperationalAlert({
      alertKey: `PROC_PO_${po.id}`,
      category: "PROCUREMENT",
      severity: "MEDIUM",
      title: `B2B Purchase Order ${po.poNumber} (₹${po.totalAmountInr}) awaiting approval`,
      description: `Company PO exceeds auto-approval limit or awaits approver sign-off.`,
      entityType: "BuyerPurchaseOrder",
      entityId: po.id,
      drillDownPath: `/admin?tab=procurementV6`,
      recommendedAction: "Verify department budget and buyer approver chain.",
      assignedToName: "Procurement Manager",
    });
  }

  for (const rec of reconMismatches) {
    await raiseOperationalAlert({
      alertKey: `RECON_MIS_${rec.id}`,
      category: "RECONCILIATION",
      severity: "CRITICAL",
      title: `Financial Reconciliation Mismatch on Order #${(rec.orderId || rec.id).slice(-8)}`,
      description: `Discrepancy of ${(rec.discrepancyPaise / 100).toFixed(2)} INR detected.`,
      entityType: "ReconciliationRecord",
      entityId: rec.id,
      drillDownPath: `/admin?tab=reconciliation`,
      recommendedAction: "Compare gateway capture vs ledger entry and resolve discrepancy.",
      assignedToName: "Finance Officer",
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
  viewerRole?: string;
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

  const dbStart = performance.now();
  let dbHealthy = true;
  let dbLatencyMs = 0;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Number((performance.now() - dbStart).toFixed(2));
  } catch {
    dbHealthy = false;
  }

  const roleCategories =
    filters?.viewerRole && filters.viewerRole !== "ADMIN" && filters.viewerRole !== "SUPER_ADMIN"
      ? ROLE_ALERT_CATEGORIES[filters.viewerRole]
      : undefined;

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
    activeReleasesCount,
    openSecurityIncidentsCount,
    complianceDeadlinesCount,
    warehouseExceptionsCount,
    purchaseApprovalBacklogCount,
    financialDiscrepanciesCount,
    supportSlaBreachesCount,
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
    prisma.releaseRecord.count({ where: { status: { in: ["PENDING_APPROVAL", "APPROVED", "DEPLOYED"] } } }),
    prisma.securityIncident.count({ where: { status: { notIn: ["RESOLVED", "POSTMORTEM_COMPLETE"] } } }),
    prisma.grievanceRecord.count({ where: { status: { not: "RESOLVED" } } }),
    prisma.stockAdjustmentRequest.count({ where: { status: { in: ["PENDING", "PENDING_APPROVAL"] } } }),
    prisma.buyerPurchaseOrder.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.reconciliationRecord.count({ where: { status: "MISMATCH" } }),
    prisma.supportTicket.count({ where: { status: { notIn: ["RESOLVED", "CLOSED"] }, slaDueAt: { lt: now } } }),
    getLatestIntegrationStatus().catch(() => []),
    prisma.opsAlert.findMany({
      where: {
        ...(roleCategories && !filters?.category ? { category: { in: roleCategories } } : {}),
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
    roleView: filters?.viewerRole || "ADMIN",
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
      activeReleasesCount,
      openSecurityIncidentsCount,
      complianceDeadlinesCount,
      warehouseExceptionsCount,
      purchaseApprovalBacklogCount,
      financialDiscrepanciesCount,
      supportSlaBreachesCount,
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
