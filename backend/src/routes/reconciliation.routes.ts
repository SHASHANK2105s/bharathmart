import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  recordImmutableLedgerEntry,
  runFinancialReconciliation,
} from "../services/ledger.service";
import { fromPaise, toPaise } from "../utils/money";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPER_ADMIN"));

router.get("/summary", async (_req, res, next) => {
  try {
    const [byStatus, ledgerAgg, webhookStats, pendingPayoutApprovals] = await Promise.all([
      prisma.reconciliationRecord.groupBy({ by: ["status"], _count: true }),
      prisma.financialLedgerEntry.groupBy({
        by: ["entryType", "direction"],
        _sum: { amountPaise: true },
        _count: true,
      }),
      prisma.webhookEventLog.groupBy({ by: ["status"], _count: true }),
      prisma.approvalRequest.count({ where: { actionType: "PAYOUT", status: "PENDING" } }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of byStatus) statusCounts[row.status] = row._count;

    res.json({
      statusCounts,
      ledgerTotals: ledgerAgg.map((l) => ({
        entryType: l.entryType,
        direction: l.direction,
        amountInr: fromPaise(l._sum.amountPaise || 0),
        amountPaise: l._sum.amountPaise || 0,
        count: l._count,
      })),
      webhookStats: webhookStats.reduce<Record<string, number>>((acc, w) => {
        acc[w.status] = w._count;
        return acc;
      }, {}),
      pendingPayoutApprovals,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/run", async (req: AuthedRequest, res, next) => {
  try {
    const result = await runFinancialReconciliation();
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: "FinancialReconciliation",
      status: "SUCCESS",
      details: result,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get("/records", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const provider = typeof req.query.provider === "string" && req.query.provider !== "ALL" ? req.query.provider : undefined;
    const records = await prisma.reconciliationRecord.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(provider ? { provider } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(
      records.map((r) => ({
        ...r,
        expectedInr: fromPaise(r.expectedPaise),
        actualInr: fromPaise(r.actualPaise),
        discrepancyInr: fromPaise(r.discrepancyPaise),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.patch("/records/:id/investigate", async (req: AuthedRequest, res, next) => {
  try {
    const { note } = z.object({ note: z.string().trim().min(3).max(500) }).parse(req.body);
    const updated = await prisma.reconciliationRecord.update({
      where: { id: req.params.id },
      data: { status: "INVESTIGATING", resolutionNote: note },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/records/:id/resolve", async (req: AuthedRequest, res, next) => {
  try {
    const { resolutionNote, createAdjustment, adjustmentInr, direction } = z
      .object({
        resolutionNote: z.string().trim().min(3).max(1000),
        createAdjustment: z.boolean().default(false),
        adjustmentInr: z.number().positive().optional(),
        direction: z.enum(["CREDIT", "DEBIT"]).default("CREDIT"),
      })
      .parse(req.body);

    const record = await prisma.reconciliationRecord.findUnique({ where: { id: req.params.id } });
    if (!record) return res.status(404).json({ error: "Reconciliation record not found" });

    if (createAdjustment && adjustmentInr) {
      await recordImmutableLedgerEntry(prisma, {
        entryGroupId: `grp_adj_${record.id}`,
        orderId: record.orderId || undefined,
        paymentId: record.paymentId || undefined,
        entryType: "ADJUSTMENT",
        direction,
        amountPaise: toPaise(adjustmentInr),
        idempotencyKey: `ledger_adj_${record.id}_${crypto.randomUUID().slice(0, 8)}`,
        referenceType: "ReconciliationRecord",
        referenceId: record.id,
        description: `Reconciliation adjustment: ${resolutionNote}`,
        actorId: req.user?.id,
      });
    }

    const updated = await prisma.reconciliationRecord.update({
      where: { id: record.id },
      data: {
        status: "RESOLVED",
        resolutionNote,
        resolvedById: req.user?.id,
        resolvedAt: new Date(),
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "WARNING",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `ReconciliationRecord:${record.id}`,
      status: "SUCCESS",
      details: { resolutionNote, createAdjustment, adjustmentInr },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/ledger", async (req, res, next) => {
  try {
    const orderId = typeof req.query.orderId === "string" && req.query.orderId ? req.query.orderId : undefined;
    const entryType = typeof req.query.entryType === "string" && req.query.entryType !== "ALL" ? req.query.entryType : undefined;
    const entries = await prisma.financialLedgerEntry.findMany({
      where: {
        ...(orderId ? { orderId } : {}),
        ...(entryType ? { entryType } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(
      entries.map((e) => ({
        ...e,
        amountInr: fromPaise(e.amountPaise),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/ledger/adjustment", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        orderId: z.string().optional(),
        sellerId: z.string().optional(),
        direction: z.enum(["CREDIT", "DEBIT"]),
        amountInr: z.number().positive(),
        description: z.string().trim().min(5).max(500),
        parentEntryId: z.string().optional(),
      })
      .parse(req.body);

    const entry = await recordImmutableLedgerEntry(prisma, {
      entryGroupId: `grp_manual_${Date.now()}`,
      orderId: body.orderId,
      sellerId: body.sellerId,
      entryType: "ADJUSTMENT",
      direction: body.direction,
      amountPaise: toPaise(body.amountInr),
      idempotencyKey: `ledger_manual_${crypto.randomUUID()}`,
      description: body.description,
      isReversal: Boolean(body.parentEntryId),
      parentEntryId: body.parentEntryId,
      actorId: req.user?.id,
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "WARNING",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `FinancialLedgerEntry:${entry?.id}`,
      status: "SUCCESS",
      details: body,
    });

    res.status(201).json(entry);
  } catch (err) {
    next(err);
  }
});

router.get("/webhooks", async (_req, res, next) => {
  try {
    const logs = await prisma.webhookEventLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(logs);
  } catch (err) {
    next(err);
  }
});

router.post("/payouts/:orderId/request-approval", async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.orderId },
      include: { seller: { select: { companyName: true } } },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });

    const existing = await prisma.approvalRequest.findFirst({
      where: { actionType: "PAYOUT", entityType: "Order", entityId: order.id, status: "PENDING" },
    });
    if (existing) return res.json(existing);

    const initiator = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
    const reqApproval = await prisma.approvalRequest.create({
      data: {
        actionType: "PAYOUT",
        entityType: "Order",
        entityId: order.id,
        title: `Payout Approval: Order #${order.id.slice(-8)} (${order.seller.companyName})`,
        description: `Approve seller payout of ₹${order.sellerPayoutAmount ?? 0} for order #${order.id.slice(-8)}.`,
        amountInr: order.sellerPayoutAmount ?? 0,
        initiatorId: req.user!.id,
        initiatorEmail: initiator?.email || null,
        status: "PENDING",
      },
    });
    res.status(201).json(reqApproval);
  } catch (err) {
    next(err);
  }
});

router.get("/export", async (_req, res, next) => {
  try {
    const records = await prisma.reconciliationRecord.findMany({
      orderBy: { createdAt: "desc" },
      take: 1000,
    });
    const header = "ID,OrderID,PaymentID,Provider,ExternalRef,ExpectedINR,ActualINR,DiscrepancyINR,Status,CreatedAt\n";
    const body = records
      .map(
        (r) =>
          `"${r.id}","${r.orderId || ""}","${r.paymentId || ""}","${r.provider}","${r.externalRef || ""}",${fromPaise(r.expectedPaise)},${fromPaise(r.actualPaise)},${fromPaise(r.discrepancyPaise)},"${r.status}","${r.createdAt.toISOString()}"`,
      )
      .join("\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="BharathMart_Reconciliation_Report.csv"');
    res.send(header + body);
  } catch (err) {
    next(err);
  }
});

export default router;
