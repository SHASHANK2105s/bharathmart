import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { notify } from "../lib/notify";
import { isSafeMediaOrUploadUrl, isSafeRemoteUrl } from "../utils/urlValidator";
import { signAccessToken } from "../utils/jwt";
import { roundInr } from "../utils/money";
import { resolveSellerAccess } from "../utils/sellerAccess";

const router = Router();

const safeOptionalUrl = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .refine((v) => !v || isSafeMediaOrUploadUrl(v), {
    message: "Must be a valid http(s) URL or uploaded asset path",
  });

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((v) => isSafeRemoteUrl(v, { allowHttp: process.env.NODE_ENV !== "production" }).safe, {
    message: "URL must be a safe public http(s) endpoint",
  });

// ============================================================================
// 1. AMAZON ACCOUNT HEALTH RATING (AHR) & POLICY VIOLATION APPEALS
// ============================================================================

const VIOLATION_CATEGORIES = [
  "INTELLECTUAL_PROPERTY",
  "AUTHENTICITY",
  "RESTRICTED_PRODUCT",
  "LATE_SHIPMENT",
  "ORDER_DEFECT",
  "PRICING_ABUSE",
] as const;

const SEVERITY_LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

async function computeSellerAhrSnapshot(sellerId: string) {
  const [orders, disputeCount, returnCount, violations] = await Promise.all([
    prisma.order.findMany({
      where: { sellerId },
      select: { id: true, status: true, createdAt: true, shippedAt: true },
    }),
    prisma.disputeCase.count({ where: { order: { sellerId } } }),
    prisma.returnRequest.count({ where: { orderItem: { order: { sellerId } } } }),
    prisma.sellerPolicyViolation.findMany({
      where: { sellerId },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const totalOrders = orders.length;
  const cancelledOrders = orders.filter((o) => o.status === "CANCELLED").length;
  const lateThresholdMs = 48 * 3600 * 1000;
  const nowMs = Date.now();
  const lateShipments = orders.filter((o) => {
    if (o.status === "CANCELLED") return false;
    if (o.shippedAt) return o.shippedAt.getTime() - o.createdAt.getTime() > lateThresholdMs;
    if (o.status === "PLACED" || o.status === "CONFIRMED") {
      return nowMs - o.createdAt.getTime() > lateThresholdMs;
    }
    return false;
  }).length;

  const defects = disputeCount + returnCount;
  const orderDefectRatePct = totalOrders > 0 ? Number(((defects / totalOrders) * 100).toFixed(2)) : 0;
  const lateShipmentRatePct = totalOrders > 0 ? Number(((lateShipments / totalOrders) * 100).toFixed(2)) : 0;
  const cancellationRatePct = totalOrders > 0 ? Number(((cancelledOrders / totalOrders) * 100).toFixed(2)) : 0;

  const openViolations = violations.filter((v) => !["REINSTATED"].includes(v.status));
  const penaltyPoints = openViolations.reduce((sum, v) => sum + Math.max(0, v.pointsDeducted || 0), 0);
  const perfPenalty =
    (orderDefectRatePct > 1 ? Math.round((orderDefectRatePct - 1) * 15) : 0) +
    (lateShipmentRatePct > 4 ? Math.round((lateShipmentRatePct - 4) * 10) : 0) +
    (cancellationRatePct > 2.5 ? Math.round((cancellationRatePct - 2.5) * 10) : 0);

  const ahrScore = Math.max(0, Math.min(1000, 1000 - penaltyPoints - perfPenalty));
  const ratingBand: "HEALTHY" | "AT_RISK" | "CRITICAL" =
    ahrScore >= 800 ? "HEALTHY" : ahrScore >= 500 ? "AT_RISK" : "CRITICAL";

  return {
    ahrScore,
    ratingBand,
    metrics: {
      totalOrders,
      orderDefectRatePct,
      orderDefectTargetPct: 1,
      lateShipmentRatePct,
      lateShipmentTargetPct: 4,
      cancellationRatePct,
      cancellationTargetPct: 2.5,
      openViolationsCount: openViolations.length,
      appealsPendingCount: violations.filter((v) => v.status === "APPEAL_SUBMITTED" || v.status === "UNDER_REVIEW").length,
      reinstatedCount: violations.filter((v) => v.status === "REINSTATED").length,
    },
    violations,
  };
}

router.get("/account-health/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });
    if (!access.isOwner && !access.permissions.orders && !access.permissions.catalog && !access.permissions.analytics) {
      return res.status(403).json({ error: "Insufficient seller team permissions for Account Health" });
    }

    const snapshot = await computeSellerAhrSnapshot(access.seller.id);
    res.json({
      sellerId: access.seller.id,
      companyName: access.seller.companyName,
      ...snapshot,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/account-health/violations/:id/appeal", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.team && !access.permissions.catalog)) {
      return res.status(403).json({ error: "Seller authorization required to submit a Plan of Action" });
    }

    const body = z
      .object({
        rootCause: z.string().trim().min(10).max(2000),
        correctiveActions: z.string().trim().min(10).max(2000),
        preventiveSteps: z.string().trim().min(10).max(2000),
        evidenceUrl: safeOptionalUrl,
      })
      .parse(req.body);

    const existing = await prisma.sellerPolicyViolation.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== access.seller.id) {
      return res.status(404).json({ error: "Policy violation not found for your store" });
    }
    if (existing.status === "REINSTATED") {
      return res.status(400).json({ error: "This policy issue has already been reinstated" });
    }

    const updated = await prisma.sellerPolicyViolation.update({
      where: { id: existing.id },
      data: {
        status: "APPEAL_SUBMITTED",
        appealRootCause: body.rootCause,
        appealCorrectiveActions: body.correctiveActions,
        appealPreventiveSteps: body.preventiveSteps,
        appealEvidenceUrl: body.evidenceUrl || null,
        appealSubmittedAt: new Date(),
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `SellerPolicyViolation:${updated.id}`,
      status: "SUCCESS",
      details: { event: "SELLER_POA_APPEAL_SUBMITTED", sellerId: access.seller.id },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get(
  "/admin/account-health",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const statusFilter = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
      const [violations, allOpenViolations, sellers] = await Promise.all([
        prisma.sellerPolicyViolation.findMany({
          where: statusFilter ? { status: statusFilter } : undefined,
          orderBy: { createdAt: "desc" },
          take: 150,
        }),
        prisma.sellerPolicyViolation.findMany({
          where: { status: { not: "REINSTATED" } },
          select: { sellerId: true, pointsDeducted: true, status: true },
        }),
        prisma.sellerProfile.findMany({
          select: { id: true, companyName: true, accountType: true, status: true, verificationStatus: true, city: true },
          take: 100,
          orderBy: { createdAt: "desc" },
        }),
      ]);

      const sellerMap = new Map<string, any>(sellers.map((s) => [s.id, s]));
      const missingIds = [...new Set(violations.map((v) => v.sellerId).filter((id) => !sellerMap.has(id)))];
      if (missingIds.length > 0) {
        const extra = await prisma.sellerProfile.findMany({
          where: { id: { in: missingIds } },
          select: { id: true, companyName: true, accountType: true, status: true, verificationStatus: true, city: true },
        });
        for (const s of extra) sellerMap.set(s.id, s);
      }

      const openViolationsBySeller = new Map<string, number>();
      const pointsBySeller = new Map<string, number>();
      for (const v of allOpenViolations) {
        openViolationsBySeller.set(v.sellerId, (openViolationsBySeller.get(v.sellerId) || 0) + 1);
        pointsBySeller.set(v.sellerId, (pointsBySeller.get(v.sellerId) || 0) + Math.max(0, v.pointsDeducted || 0));
      }

      res.json({
        summary: {
          totalViolations: violations.length,
          openCount: violations.filter((v) => v.status === "OPEN").length,
          appealsPendingCount: violations.filter((v) => v.status === "APPEAL_SUBMITTED" || v.status === "UNDER_REVIEW").length,
          reinstatedCount: violations.filter((v) => v.status === "REINSTATED").length,
        },
        violations: violations.map((v) => ({
          ...v,
          seller: sellerMap.get(v.sellerId) || null,
        })),
        sellersOverview: sellers.map((s) => {
          const pts = pointsBySeller.get(s.id) || 0;
          const ahrScore = Math.max(0, 1000 - pts);
          return {
            ...s,
            openViolationsCount: openViolationsBySeller.get(s.id) || 0,
            ahrScore,
            ratingBand: ahrScore >= 800 ? "HEALTHY" : ahrScore >= 500 ? "AT_RISK" : "CRITICAL",
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/admin/account-health/violations",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const data = z
        .object({
          sellerId: z.string().trim().min(1),
          productId: z.string().trim().optional(),
          category: z.enum(VIOLATION_CATEGORIES),
          severity: z.enum(SEVERITY_LEVELS).default("MEDIUM"),
          pointsDeducted: z.number().int().min(5).max(500).default(40),
          title: z.string().trim().min(3).max(200),
          description: z.string().trim().min(5).max(2000),
          evidenceUrl: safeOptionalUrl,
        })
        .parse(req.body);

      const seller = await prisma.sellerProfile.findUnique({ where: { id: data.sellerId } });
      if (!seller) return res.status(404).json({ error: "Seller not found" });

      const created = await prisma.sellerPolicyViolation.create({
        data: {
          sellerId: seller.id,
          productId: data.productId || null,
          category: data.category,
          severity: data.severity,
          pointsDeducted: data.pointsDeducted,
          title: data.title,
          description: data.description,
          evidenceUrl: data.evidenceUrl || null,
          status: "OPEN",
        },
      });

      await notify({
        userId: seller.userId,
        type: "TRUST_BADGE_STATUS",
        message: `Account Health policy notice: ${data.title} (-${data.pointsDeducted} AHR points). Submit a Plan of Action appeal in your Account Health panel.`,
        link: "/dashboard/seller?tab=accountHealth",
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: data.severity === "CRITICAL" ? "CRITICAL" : "WARNING",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: `SellerPolicyViolation:${created.id}`,
        status: "SUCCESS",
        details: { event: "POLICY_VIOLATION_ISSUED", sellerId: seller.id, category: data.category, pointsDeducted: data.pointsDeducted },
      });

      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/account-health/violations/:id/review",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = z
        .object({
          decision: z.enum(["UNDER_REVIEW", "REINSTATED", "UPHELD"]),
          reviewNote: z.string().trim().min(3).max(1500),
        })
        .parse(req.body);

      const existing = await prisma.sellerPolicyViolation.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: "Policy violation not found" });

      const updated = await prisma.sellerPolicyViolation.update({
        where: { id: existing.id },
        data: {
          status: body.decision,
          reviewNote: body.reviewNote,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
        },
      });

      const seller = await prisma.sellerProfile.findUnique({ where: { id: existing.sellerId }, select: { userId: true } });
      if (seller) {
        await notify({
          userId: seller.userId,
          type: "TRUST_BADGE_STATUS",
          message: `Account Health appeal ${body.decision.toLowerCase()} on "${existing.title}": ${body.reviewNote}`,
          link: "/dashboard/seller?tab=accountHealth",
        });
      }

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: `SellerPolicyViolation:${updated.id}`,
        status: "SUCCESS",
        details: { event: "POLICY_APPEAL_REVIEWED", decision: body.decision },
      });

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 2. INDIAMART TRADEKHATA DIGITAL PARTY LEDGER (RECEIVABLES & PAYABLES)
// ============================================================================

router.get("/trade-khata", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });
    if (!access.isOwner && !access.permissions.financials && !access.permissions.orders) {
      return res.status(403).json({ error: "Financials permission required for TradeKhata" });
    }

    const entries = await prisma.tradeKhataEntry.findMany({
      where: { sellerId: access.seller.id },
      orderBy: { createdAt: "desc" },
      take: 300,
    });

    const nowMs = Date.now();
    const partyMap = new Map<
      string,
      {
        partyName: string;
        partyPhone: string | null;
        partyGstin: string | null;
        totalGave: number;
        totalReceived: number;
        netBalance: number;
        overdueInr: number;
        lastEntryAt: string;
      }
    >();

    let totalCreditGiven = 0;
    let totalReceived = 0;
    for (const e of entries) {
      const key = e.partyName.trim().toLowerCase();
      const current = partyMap.get(key) || {
        partyName: e.partyName,
        partyPhone: e.partyPhone || null,
        partyGstin: e.partyGstin || null,
        totalGave: 0,
        totalReceived: 0,
        netBalance: 0,
        overdueInr: 0,
        lastEntryAt: e.createdAt.toISOString(),
      };
      if (!current.partyPhone && e.partyPhone) current.partyPhone = e.partyPhone;
      if (!current.partyGstin && e.partyGstin) current.partyGstin = e.partyGstin;

      if (e.entryType === "GAVE_CREDIT") {
        current.totalGave = roundInr(current.totalGave + e.amountInr);
        totalCreditGiven = roundInr(totalCreditGiven + e.amountInr);
        if (e.dueDate && e.dueDate.getTime() < nowMs) {
          current.overdueInr = roundInr(current.overdueInr + e.amountInr);
        }
      } else {
        current.totalReceived = roundInr(current.totalReceived + e.amountInr);
        totalReceived = roundInr(totalReceived + e.amountInr);
      }
      current.netBalance = roundInr(current.totalGave - current.totalReceived);
      partyMap.set(key, current);
    }

    const parties = [...partyMap.values()].sort((a, b) => Math.abs(b.netBalance) - Math.abs(a.netBalance));
    const totalReceivableInr = roundInr(parties.filter((p) => p.netBalance > 0).reduce((s, p) => s + p.netBalance, 0));
    const totalAdvancePayableInr = roundInr(parties.filter((p) => p.netBalance < 0).reduce((s, p) => s + Math.abs(p.netBalance), 0));
    const overduePartiesCount = parties.filter((p) => p.netBalance > 0 && p.overdueInr > 0).length;

    res.json({
      summary: {
        totalCreditGiven,
        totalReceived,
        totalReceivableInr,
        totalAdvancePayableInr,
        overduePartiesCount,
        partyCount: parties.length,
      },
      parties,
      entries,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/trade-khata/entries", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });
    if (!access.isOwner && !access.permissions.financials && !access.permissions.orders) {
      return res.status(403).json({ error: "Financials permission required to post TradeKhata entries" });
    }

    const data = z
      .object({
        partyName: z.string().trim().min(2).max(160),
        partyPhone: z.string().trim().max(20).optional(),
        partyGstin: z.string().trim().max(20).optional(),
        entryType: z.enum(["GAVE_CREDIT", "RECEIVED_PAYMENT"]),
        amountInr: z.number().positive().max(1000000000),
        invoiceNumber: z.string().trim().max(80).optional(),
        dueDate: z.string().optional(),
        paymentMode: z.enum(["UPI", "NEFT", "CASH", "CHEQUE", "CARD"]).default("UPI"),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const parsedDue = data.dueDate ? new Date(data.dueDate) : null;
    if (parsedDue && Number.isNaN(parsedDue.getTime())) {
      return res.status(400).json({ error: "Invalid dueDate format" });
    }

    const entry = await prisma.tradeKhataEntry.create({
      data: {
        sellerId: access.seller.id,
        partyName: data.partyName,
        partyPhone: data.partyPhone || null,
        partyGstin: data.partyGstin ? data.partyGstin.toUpperCase() : null,
        entryType: data.entryType,
        amountInr: roundInr(data.amountInr),
        invoiceNumber: data.invoiceNumber || null,
        dueDate: parsedDue,
        paymentMode: data.paymentMode,
        notes: data.notes || null,
      },
    });

    res.status(201).json(entry);
  } catch (err) {
    next(err);
  }
});

router.post("/trade-khata/remind", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });
    if (!access.isOwner && !access.permissions.financials && !access.permissions.orders) {
      return res.status(403).json({ error: "Financials permission required" });
    }

    const { partyName } = z.object({ partyName: z.string().trim().min(2) }).parse(req.body);
    const entries = await prisma.tradeKhataEntry.findMany({
      where: {
        sellerId: access.seller.id,
        partyName: { equals: partyName, mode: "insensitive" },
      },
    });
    if (entries.length === 0) return res.status(404).json({ error: "Party ledger entries not found" });

    const gave = entries.filter((e) => e.entryType === "GAVE_CREDIT").reduce((s, e) => s + e.amountInr, 0);
    const rec = entries.filter((e) => e.entryType === "RECEIVED_PAYMENT").reduce((s, e) => s + e.amountInr, 0);
    const balance = roundInr(gave - rec);
    const phone = entries.find((e) => e.partyPhone)?.partyPhone || null;

    await prisma.tradeKhataEntry.updateMany({
      where: {
        sellerId: access.seller.id,
        partyName: { equals: partyName, mode: "insensitive" },
        entryType: "GAVE_CREDIT",
      },
      data: { reminderSentAt: new Date() },
    });

    const reminderText = `Hello ${partyName}, gentle payment reminder from ${access.seller.companyName} via BharathMart TradeKhata. Outstanding receivable balance: Rs. ${balance.toLocaleString("en-IN")}. Please share UTR once remitted.`;
    const digits = phone ? phone.replace(/\D/g, "") : "";
    const whatsappUrl =
      digits.length >= 10
        ? `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(reminderText)}`
        : null;

    res.json({ partyName, netBalanceInr: balance, reminderText, whatsappUrl, recordedAt: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

router.delete("/trade-khata/entries/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || (!access.isOwner && !access.permissions.financials)) {
      return res.status(403).json({ error: "Owner or finance permission required to delete ledger entries" });
    }
    const existing = await prisma.tradeKhataEntry.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== access.seller.id) {
      return res.status(404).json({ error: "TradeKhata entry not found" });
    }
    await prisma.tradeKhataEntry.delete({ where: { id: existing.id } });
    res.json({ deleted: true, id: existing.id });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 3. INDIAMART TELESALES, DEDICATED ACCOUNT MANAGER, RENEWALS & NACH MANDATE
// ============================================================================

router.get("/seller/account-manager", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller account required" });

    const [assignment, subscription] = await Promise.all([
      prisma.sellerAccountAssignment.findUnique({ where: { sellerId: access.seller.id } }),
      prisma.subscription.findUnique({ where: { sellerId: access.seller.id } }),
    ]);

    res.json({
      sellerId: access.seller.id,
      companyName: access.seller.companyName,
      membershipTier: access.seller.membershipTier,
      subscription: subscription || null,
      assignment: assignment || {
        sellerId: access.seller.id,
        accountManagerName: "BharathMart Seller Growth Desk",
        accountManagerPhone: "+91 1800-890-2400",
        accountManagerEmail: "seller-success@bharathmart.local",
        telesalesStage: "ONBOARDED",
        nachMandateStatus: "NOT_ENROLLED",
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/seller/nach-mandate", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access || !access.isOwner) {
      return res.status(403).json({ error: "Only the store owner can manage NACH bank mandates" });
    }

    const body = z
      .object({
        action: z.enum(["ENROLL", "PAUSE"]),
        bankAccountLast4: z.string().trim().regex(/^\d{4}$/).optional(),
        ifscCode: z.string().trim().min(4).max(15).optional(),
        maxAmountInr: z.number().positive().max(1000000).optional(),
      })
      .parse(req.body);

    const existing = await prisma.sellerAccountAssignment.findUnique({ where: { sellerId: access.seller.id } });
    const nextStatus = body.action === "ENROLL" ? "PENDING_BANK" : "PAUSED";
    const bankRef =
      body.action === "ENROLL" && body.bankAccountLast4
        ? `NACH-${body.ifscCode?.toUpperCase() || "IFSC"}-XX${body.bankAccountLast4}`
        : existing?.nachBankRef || null;

    const record = await prisma.sellerAccountAssignment.upsert({
      where: { sellerId: access.seller.id },
      update: {
        nachMandateStatus: nextStatus,
        ...(bankRef ? { nachBankRef: bankRef } : {}),
        ...(body.maxAmountInr ? { nachMaxAmountInr: roundInr(body.maxAmountInr) } : {}),
      },
      create: {
        sellerId: access.seller.id,
        accountManagerName: "BharathMart Seller Growth Desk",
        accountManagerEmail: "seller-success@bharathmart.local",
        telesalesStage: "ONBOARDED",
        nachMandateStatus: nextStatus,
        nachBankRef: bankRef,
        nachMaxAmountInr: body.maxAmountInr ? roundInr(body.maxAmountInr) : 50000,
      },
    });

    res.json(record);
  } catch (err) {
    next(err);
  }
});

router.get(
  "/admin/telesales",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "CUSTOMER_SUCCESS_MANAGER", "MARKETING_MANAGER", "FINANCE_ADMIN", "FINANCE_OFFICER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const stageFilter = typeof req.query.stage === "string" && req.query.stage !== "ALL" ? req.query.stage : undefined;
      const [sellers, assignments, subscriptions] = await Promise.all([
        prisma.sellerProfile.findMany({
          include: { user: { select: { id: true, name: true, email: true, phone: true } } },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.sellerAccountAssignment.findMany(),
        prisma.subscription.findMany(),
      ]);

      const assignMap = new Map(assignments.map((a) => [a.sellerId, a]));
      const subMap = new Map(subscriptions.map((s) => [s.sellerId, s]));

      const rows = sellers
        .map((s) => {
          const assignment = assignMap.get(s.id) || null;
          const sub = subMap.get(s.id) || null;
          const stage = assignment?.telesalesStage || "ONBOARDED";
          return {
            sellerId: s.id,
            companyName: s.companyName,
            city: s.city,
            accountType: s.accountType,
            membershipTier: s.membershipTier,
            verificationStatus: s.verificationStatus,
            owner: s.user,
            subscriptionEndsAt: sub?.endDate || assignment?.renewalDueDate || null,
            assignment: assignment || {
              sellerId: s.id,
              accountManagerName: "Unassigned",
              accountManagerPhone: null,
              accountManagerEmail: null,
              telesalesStage: "ONBOARDED",
              recommendedPlan: s.membershipTier === "FREE" ? "SILVER" : "GOLD",
              nachMandateStatus: "NOT_ENROLLED",
              nachBankRef: null,
              nachMaxAmountInr: null,
              lastCallNotes: null,
              nextFollowUpAt: null,
            },
            _stage: stage,
          };
        })
        .filter((r) => !stageFilter || r._stage === stageFilter);

      res.json({
        summary: {
          totalSellers: sellers.length,
          assignedCount: assignments.length,
          renewalDueCount: assignments.filter((a) => a.telesalesStage === "RENEWAL_DUE" || a.telesalesStage === "CHURN_RISK").length,
          activeNachCount: assignments.filter((a) => a.nachMandateStatus === "ACTIVE").length,
          pendingNachCount: assignments.filter((a) => a.nachMandateStatus === "PENDING_BANK").length,
        },
        sellers: rows,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/admin/telesales/:sellerId",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "CUSTOMER_SUCCESS_MANAGER", "MARKETING_MANAGER", "FINANCE_ADMIN", "FINANCE_OFFICER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const seller = await prisma.sellerProfile.findUnique({ where: { id: req.params.sellerId } });
      if (!seller) return res.status(404).json({ error: "Seller not found" });

      const data = z
        .object({
          accountManagerName: z.string().trim().min(2).max(120),
          accountManagerPhone: z.string().trim().max(25).optional(),
          accountManagerEmail: z.string().trim().email().optional(),
          telesalesStage: z.enum(["ONBOARDED", "TRIAL_NURTURE", "RENEWAL_DUE", "UPSELL_PITCHED", "RENEWED", "CHURN_RISK"]),
          recommendedPlan: z.enum(["SILVER", "GOLD", "PLATINUM"]).optional(),
          renewalDueDate: z.string().optional(),
          nextFollowUpAt: z.string().optional(),
          lastCallNotes: z.string().trim().max(1000).optional(),
          nachMandateStatus: z.enum(["NOT_ENROLLED", "PENDING_BANK", "ACTIVE", "PAUSED", "FAILED"]).optional(),
        })
        .parse(req.body);

      const canApproveNach = ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"].includes(req.user!.role);
      if ((data.nachMandateStatus === "ACTIVE" || data.nachMandateStatus === "FAILED") && !canApproveNach) {
        return res.status(403).json({ error: "Only Finance or Admin can activate or fail NACH bank mandates" });
      }

      const record = await prisma.sellerAccountAssignment.upsert({
        where: { sellerId: seller.id },
        update: {
          accountManagerId: req.user!.id,
          accountManagerName: data.accountManagerName,
          accountManagerPhone: data.accountManagerPhone || null,
          accountManagerEmail: data.accountManagerEmail || null,
          telesalesStage: data.telesalesStage,
          recommendedPlan: data.recommendedPlan || undefined,
          renewalDueDate: data.renewalDueDate ? new Date(data.renewalDueDate) : undefined,
          nextFollowUpAt: data.nextFollowUpAt ? new Date(data.nextFollowUpAt) : undefined,
          lastCallAt: new Date(),
          lastCallNotes: data.lastCallNotes || undefined,
          ...(data.nachMandateStatus ? { nachMandateStatus: data.nachMandateStatus } : {}),
        },
        create: {
          sellerId: seller.id,
          accountManagerId: req.user!.id,
          accountManagerName: data.accountManagerName,
          accountManagerPhone: data.accountManagerPhone || null,
          accountManagerEmail: data.accountManagerEmail || null,
          telesalesStage: data.telesalesStage,
          recommendedPlan: data.recommendedPlan || "GOLD",
          renewalDueDate: data.renewalDueDate ? new Date(data.renewalDueDate) : null,
          nextFollowUpAt: data.nextFollowUpAt ? new Date(data.nextFollowUpAt) : null,
          lastCallAt: new Date(),
          lastCallNotes: data.lastCallNotes || null,
          nachMandateStatus: data.nachMandateStatus || "NOT_ENROLLED",
        },
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: `SellerAccountAssignment:${seller.id}`,
        status: "SUCCESS",
        details: {
          event: "TELESALES_ASSIGNMENT_UPDATED",
          telesalesStage: data.telesalesStage,
          nachMandateStatus: record.nachMandateStatus,
        },
      });

      res.json(record);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 4. AMAZON SP-API SOLUTION PROVIDER & DEVELOPER PORTAL
// ============================================================================

const SP_API_ENDPOINTS = [
  { scope: "products:read", method: "GET", path: "/api/v1/seller/products", description: "Read seller catalog SKUs, pricing, and inventory levels" },
  { scope: "products:write", method: "POST", path: "/api/v1/seller/products", description: "Push new SKUs, stock, and price updates from ERP" },
  { scope: "orders:read", method: "GET", path: "/api/v1/seller/orders", description: "Poll buyer & B2B orders and tax invoice metadata" },
  { scope: "orders:ship", method: "PATCH", path: "/api/v1/seller/orders/:id/ship", description: "Confirm dispatch tracking & courier manifests" },
  { scope: "returns:read", method: "GET", path: "/api/v1/seller/returns", description: "Synchronize RMA return requests & refund statuses" },
  { scope: "webhooks:manage", method: "POST", path: "/api/v1/seller/webhooks", description: "Subscribe ERP endpoints to real-time order & BuyLead events" },
];

function generateClientCredentials() {
  const clientId = `bm_app_${crypto.randomBytes(8).toString("hex")}`;
  const rawSecret = `bm_sec_${crypto.randomBytes(24).toString("hex")}`;
  const clientSecretHash = crypto.createHash("sha256").update(rawSecret).digest("hex");
  const clientSecretPrefix = rawSecret.slice(0, 14);
  return { clientId, rawSecret, clientSecretHash, clientSecretPrefix };
}

router.get("/developer-apps/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const [myApps, publishedApps] = await Promise.all([
      prisma.developerApp.findMany({
        where: { ownerUserId: req.user!.id },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          ownerUserId: true,
          organizationName: true,
          appName: true,
          appType: true,
          description: true,
          callbackUrl: true,
          webhookUrl: true,
          scopes: true,
          clientId: true,
          clientSecretPrefix: true,
          environment: true,
          reviewStatus: true,
          reviewNote: true,
          reviewedAt: true,
          sandboxCallsCount: true,
          lastSandboxPingAt: true,
          createdAt: true,
        },
      }),
      prisma.developerApp.findMany({
        where: { reviewStatus: "APPROVED", appType: { in: ["PUBLIC_APPSTORE", "HYBRID_CONNECTOR"] } },
        orderBy: { updatedAt: "desc" },
        take: 25,
        select: {
          id: true,
          organizationName: true,
          appName: true,
          appType: true,
          description: true,
          scopes: true,
          environment: true,
          createdAt: true,
        },
      }),
    ]);

    res.json({ myApps, publishedApps, spApiEndpoints: SP_API_ENDPOINTS });
  } catch (err) {
    next(err);
  }
});

router.post("/developer-apps", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const allowedRoles = ["SELLER", "AGENT", "SUPPLIER", "DISTRIBUTOR", "ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "DEVOPS_ENGINEER"];
    const hasTeamAccess = allowedRoles.includes(req.user!.role) || Boolean(await resolveSellerAccess(req.user!.id));
    if (!hasTeamAccess) {
      return res.status(403).json({ error: "Seller, partner, or engineering role required to register SP-API apps" });
    }
    const data = z
      .object({
        organizationName: z.string().trim().min(2).max(140),
        appName: z.string().trim().min(2).max(120),
        appType: z.enum(["PRIVATE_SELLER_ERP", "PUBLIC_APPSTORE", "HYBRID_CONNECTOR"]).default("PRIVATE_SELLER_ERP"),
        description: z.string().trim().min(10).max(1500),
        callbackUrl: httpUrlSchema,
        webhookUrl: z
          .string()
          .trim()
          .optional()
          .refine((v) => !v || isSafeRemoteUrl(v, { allowHttp: process.env.NODE_ENV !== "production" }).safe, {
            message: "Webhook URL must be a safe public http(s) URL",
          }),
        scopes: z.array(z.string().trim().min(2)).min(1).max(20),
        environment: z.enum(["SANDBOX", "PRODUCTION"]).default("SANDBOX"),
      })
      .parse(req.body);

    const { clientId, rawSecret, clientSecretHash, clientSecretPrefix } = generateClientCredentials();

    const app = await prisma.developerApp.create({
      data: {
        ownerUserId: req.user!.id,
        organizationName: data.organizationName,
        appName: data.appName,
        appType: data.appType,
        description: data.description,
        callbackUrl: data.callbackUrl,
        webhookUrl: data.webhookUrl || null,
        scopes: data.scopes,
        clientId,
        clientSecretHash,
        clientSecretPrefix,
        environment: data.environment,
        reviewStatus: "DRAFT",
      },
    });

    res.status(201).json({
      app: {
        id: app.id,
        organizationName: app.organizationName,
        appName: app.appName,
        appType: app.appType,
        description: app.description,
        callbackUrl: app.callbackUrl,
        webhookUrl: app.webhookUrl,
        scopes: app.scopes,
        clientId: app.clientId,
        clientSecretPrefix: app.clientSecretPrefix,
        environment: app.environment,
        reviewStatus: app.reviewStatus,
        createdAt: app.createdAt,
      },
      clientSecret: rawSecret,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/developer-apps/:id/submit", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.developerApp.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.ownerUserId !== req.user!.id) {
      return res.status(404).json({ error: "Developer app not found" });
    }
    const updated = await prisma.developerApp.update({
      where: { id: existing.id },
      data: { reviewStatus: "PENDING_REVIEW", reviewNote: null },
      select: { id: true, appName: true, reviewStatus: true, updatedAt: true },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/developer-apps/:id/rotate-secret", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.developerApp.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.ownerUserId !== req.user!.id) {
      return res.status(404).json({ error: "Developer app not found" });
    }
    const rawSecret = `bm_sec_${crypto.randomBytes(24).toString("hex")}`;
    const clientSecretHash = crypto.createHash("sha256").update(rawSecret).digest("hex");
    const clientSecretPrefix = rawSecret.slice(0, 14);

    await prisma.developerApp.update({
      where: { id: existing.id },
      data: { clientSecretHash, clientSecretPrefix },
    });

    res.json({ id: existing.id, clientId: existing.clientId, clientSecretPrefix, clientSecret: rawSecret });
  } catch (err) {
    next(err);
  }
});

router.post("/developer-apps/:id/sandbox-test", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.developerApp.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.ownerUserId !== req.user!.id) {
      return res.status(404).json({ error: "Developer app not found" });
    }

    const updated = await prisma.developerApp.update({
      where: { id: existing.id },
      data: {
        sandboxCallsCount: { increment: 1 },
        lastSandboxPingAt: new Date(),
      },
    });

    const activeSampleCount = await prisma.product.count({ where: { status: "ACTIVE" } });
    res.json({
      ok: true,
      clientId: existing.clientId,
      environment: existing.environment,
      sandboxCallsCount: updated.sandboxCallsCount,
      checkedScopes: existing.scopes,
      matchedEndpoints: SP_API_ENDPOINTS.filter((ep) => existing.scopes.includes(ep.scope)),
      sampleResponse: {
        apiVersion: "2026-12-sp",
        catalogActiveCount: activeSampleCount,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

// OAuth 2.0 client_credentials token exchange for registered SP-API DeveloperApps
router.post("/developer-apps/oauth/token", async (req, res, next) => {
  try {
    const { client_id, client_secret } = z
      .object({
        grant_type: z.literal("client_credentials").default("client_credentials"),
        client_id: z.string().trim().min(6),
        client_secret: z.string().trim().min(10),
      })
      .parse(req.body);

    const app = await prisma.developerApp.findUnique({ where: { clientId: client_id } });
    if (!app || app.reviewStatus === "REJECTED" || app.reviewStatus === "SUSPENDED") {
      return res.status(403).json({ error: "Invalid or suspended developer client credentials" });
    }
    if (app.environment === "PRODUCTION" && app.reviewStatus !== "APPROVED") {
      return res.status(403).json({ error: "Developer app requires ADMIN/Integration approval before issuing PRODUCTION OAuth tokens" });
    }
    const providedHash = crypto.createHash("sha256").update(client_secret).digest("hex");
    const a = Buffer.from(providedHash);
    const b = Buffer.from(app.clientSecretHash);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: "Invalid client_secret" });
    }

    const owner = await prisma.user.findUnique({ where: { id: app.ownerUserId }, select: { id: true, role: true, isBanned: true, deletedAt: true } });
    if (!owner || owner.isBanned || owner.deletedAt) return res.status(401).json({ error: "App owner account missing or suspended" });

    const accessToken = signAccessToken({ sub: owner.id, role: owner.role as any });
    return res.json({
      token_type: "Bearer",
      access_token: accessToken,
      expires_in: 900,
      client_id: app.clientId,
      environment: app.environment,
      scopes: app.scopes,
    });
  } catch (err) {
    next(err);
  }
});

router.delete("/developer-apps/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.developerApp.findUnique({ where: { id: req.params.id } });
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "DEVOPS_ENGINEER"].includes(req.user!.role);
    if (!existing || (existing.ownerUserId !== req.user!.id && !isAdmin)) {
      return res.status(404).json({ error: "Developer app not found" });
    }
    await prisma.developerApp.delete({ where: { id: existing.id } });
    res.json({ deleted: true, id: existing.id });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/admin/developer-apps",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "DEVOPS_ENGINEER"),
  async (_req: AuthedRequest, res, next) => {
    try {
      const apps = await prisma.developerApp.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          ownerUserId: true,
          organizationName: true,
          appName: true,
          appType: true,
          description: true,
          callbackUrl: true,
          webhookUrl: true,
          scopes: true,
          clientId: true,
          clientSecretPrefix: true,
          environment: true,
          reviewStatus: true,
          reviewNote: true,
          reviewedAt: true,
          sandboxCallsCount: true,
          createdAt: true,
        },
      });
      res.json({ apps });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/developer-apps/:id/review",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "DEVOPS_ENGINEER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = z
        .object({
          reviewStatus: z.enum(["APPROVED", "REJECTED", "SUSPENDED"]),
          reviewNote: z.string().trim().min(3).max(1000),
          promoteProduction: z.boolean().optional(),
        })
        .parse(req.body);

      const existing = await prisma.developerApp.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: "Developer app not found" });

      const updated = await prisma.developerApp.update({
        where: { id: existing.id },
        data: {
          reviewStatus: body.reviewStatus,
          reviewNote: body.reviewNote,
          reviewedById: req.user!.id,
          reviewedAt: new Date(),
          ...(body.reviewStatus === "APPROVED" && body.promoteProduction ? { environment: "PRODUCTION" } : {}),
        },
        select: {
          id: true,
          appName: true,
          reviewStatus: true,
          environment: true,
          reviewNote: true,
          reviewedAt: true,
        },
      });

      await notify({
        userId: existing.ownerUserId,
        type: "TRUST_BADGE_STATUS",
        message: `Developer App "${existing.appName}" marked ${body.reviewStatus}: ${body.reviewNote}`,
        link: "/developer-portal",
      });

      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: `DeveloperApp:${updated.id}`,
        status: "SUCCESS",
        details: { event: "DEVELOPER_APP_REVIEWED", reviewStatus: body.reviewStatus },
      });

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
