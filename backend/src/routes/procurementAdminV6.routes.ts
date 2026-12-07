import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { requirePermission } from "../utils/rbac";

const router = Router();
router.use(requireAuth, requireRole("PROCUREMENT_MANAGER", "ADMIN", "SUPER_ADMIN"));

router.get("/overview", requirePermission("procurement.companies.view"), async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const [
      companies,
      requisitions,
      purchaseOrders,
      contracts,
      quotations,
      schedules,
    ] = await Promise.all([
      prisma.buyerProfile.findMany({
        where: q
          ? {
              OR: [
                { businessName: { contains: q, mode: "insensitive" } },
                { gstNo: { contains: q, mode: "insensitive" } },
                { city: { contains: q, mode: "insensitive" } },
              ],
            }
          : undefined,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true } },
          departments: true,
          members: { include: { user: { select: { id: true, name: true, email: true } }, department: { select: { name: true } } } },
          _count: { select: { purchaseRequisitions: true, buyerPurchaseOrders: true, procurementLists: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.purchaseRequisition.findMany({
        include: {
          buyerProfile: { select: { id: true, businessName: true } },
          department: { select: { id: true, name: true, perOrderLimitInr: true } },
          items: { include: { product: { select: { id: true, name: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.buyerPurchaseOrder.findMany({
        include: {
          buyerProfile: { select: { id: true, businessName: true } },
          seller: { select: { id: true, companyName: true } },
          department: { select: { id: true, name: true } },
          approvalSteps: { orderBy: { level: "asc" } },
          items: true,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.negotiatedContractPrice.findMany({
        include: {
          buyerProfile: { select: { businessName: true } },
          seller: { select: { companyName: true } },
          product: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.quotation.findMany({
        include: {
          seller: { select: { id: true, companyName: true, rating: true } },
          inquiry: { select: { id: true, buyer: { select: { name: true } }, product: { select: { name: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.recurringProcurementSchedule.findMany({
        include: { buyerProfile: { select: { businessName: true } } },
        orderBy: { nextRunAt: "asc" },
        take: 30,
      }),
    ]);

    const totalPoSpendInr = purchaseOrders
      .filter((po) => po.status !== "REJECTED" && po.status !== "CANCELLED")
      .reduce((s, po) => s + po.totalAmountInr, 0);

    res.json({
      companies,
      requisitions,
      purchaseOrders,
      contracts,
      quotations,
      recurringSchedules: schedules,
      analytics: {
        totalCompanies: companies.length,
        verifiedCompanies: companies.filter((c) => c.verificationStatus === "VERIFIED").length,
        pendingRequisitions: requisitions.filter((r) => r.status === "PENDING_APPROVAL").length,
        pendingPurchaseOrders: purchaseOrders.filter((p) => p.status === "PENDING_APPROVAL").length,
        totalPoSpendInr: Math.round(totalPoSpendInr * 100) / 100,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/companies/:buyerProfileId/verify", requirePermission("procurement.companies.verify"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        verificationStatus: z.enum(["VERIFIED", "REJECTED", "PENDING"]),
        gstVerificationStatus: z.enum(["VERIFIED", "INVALID", "NOT_SUBMITTED"]).optional(),
        note: z.string().trim().max(400).optional(),
      })
      .parse(req.body);

    const updated = await prisma.buyerProfile.update({
      where: { id: req.params.buyerProfileId },
      data: {
        verificationStatus: body.verificationStatus,
        ...(body.gstVerificationStatus ? { gstVerificationStatus: body.gstVerificationStatus } : {}),
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `BuyerProfile:${updated.id}`,
      status: "SUCCESS",
      details: body,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
