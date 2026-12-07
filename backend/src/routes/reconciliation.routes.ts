import crypto from "crypto";
import PDFDocument from "pdfkit";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  recordImmutableLedgerEntry,
  runFinancialReconciliation,
} from "../services/ledger.service";
import { fromPaise, percentOfPaise, splitGstInclusivePaise, toPaise } from "../utils/money";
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

// ============================================================================
// V7 MODULE 5: ACCOUNTING PERIOD MANAGEMENT & GST CREDIT / DEBIT NOTES
// ============================================================================

router.get("/periods", async (_req, res, next) => {
  try {
    const periods = await prisma.accountingPeriod.findMany({ orderBy: { startsAt: "desc" }, take: 36 });
    res.json(periods);
  } catch (err) {
    next(err);
  }
});

router.post("/periods", async (req, res, next) => {
  try {
    const body = z
      .object({
        periodKey: z.string().trim().min(4).max(20),
        periodType: z.enum(["MONTHLY", "QUARTERLY", "ANNUAL"]).default("MONTHLY"),
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
      })
      .parse(req.body);

    const period = await prisma.accountingPeriod.create({
      data: {
        periodKey: body.periodKey,
        periodType: body.periodType,
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
      },
    });
    res.status(201).json(period);
  } catch (err) {
    next(err);
  }
});

router.post("/periods/:id/close", async (req: AuthedRequest, res, next) => {
  try {
    const period = await prisma.accountingPeriod.findUnique({ where: { id: req.params.id } });
    if (!period) return res.status(404).json({ error: "Accounting period not found" });
    const lock = Boolean(req.body?.lock);
    const nextStatus = lock ? "LOCKED" : "SOFT_CLOSED";

    const [ledgerAgg, creditNotesAgg, orderCount] = await Promise.all([
      prisma.financialLedgerEntry.groupBy({
        by: ["entryType", "direction"],
        where: { createdAt: { gte: period.startsAt, lte: period.endsAt } },
        _sum: { amountPaise: true },
      }),
      prisma.gstCreditDebitNote.aggregate({
        where: { issuedAt: { gte: period.startsAt, lte: period.endsAt } },
        _sum: { totalAmountPaise: true },
        _count: true,
      }),
      prisma.order.count({ where: { createdAt: { gte: period.startsAt, lte: period.endsAt }, status: { notIn: ["CANCELLED"] } } }),
    ]);

    const closingSummaryJson = {
      closedAt: new Date().toISOString(),
      orderCount,
      creditDebitNotesCount: creditNotesAgg._count,
      creditDebitNotesInr: fromPaise(creditNotesAgg._sum.totalAmountPaise || 0),
      ledgerBreakdown: ledgerAgg.map((l) => ({
        entryType: l.entryType,
        direction: l.direction,
        amountInr: fromPaise(l._sum.amountPaise || 0),
      })),
    };

    const updated = await prisma.accountingPeriod.update({
      where: { id: period.id },
      data: {
        status: nextStatus,
        closedById: req.user!.id,
        closedAt: new Date(),
        closingSummaryJson: closingSummaryJson as any,
      },
    });

    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "WARNING",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `AccountingPeriod:${period.periodKey}`,
      status: "SUCCESS",
      details: { status: nextStatus },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/notes", async (_req, res, next) => {
  try {
    const notes = await prisma.gstCreditDebitNote.findMany({ orderBy: { issuedAt: "desc" }, take: 100 });
    res.json(notes.map((n) => ({ ...n, totalInr: fromPaise(n.totalAmountPaise), taxableInr: fromPaise(n.taxableAmountPaise) })));
  } catch (err) {
    next(err);
  }
});

router.post("/notes", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        noteType: z.enum(["CREDIT_NOTE", "DEBIT_NOTE"]),
        orderId: z.string().min(1),
        amountInr: z.number().positive(),
        gstRatePercent: z.number().min(0).max(28).default(18),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(req.body);

    const order = await prisma.order.findUnique({
      where: { id: body.orderId },
      include: { seller: { select: { state: true, gstNo: true } }, address: { select: { state: true } } },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });

    const totalPaise = toPaise(body.amountInr);
    const { taxablePaise, gstPaise } = splitGstInclusivePaise(totalPaise, body.gstRatePercent);
    const sameState =
      Boolean(order.seller?.state && order.address?.state) &&
      order.seller!.state!.trim().toLowerCase() === order.address!.state!.trim().toLowerCase();
    const cgstPaise = sameState ? Math.round(gstPaise / 2) : 0;
    const sgstPaise = sameState ? gstPaise - cgstPaise : 0;
    const igstPaise = sameState ? 0 : gstPaise;
    const tcsReversalPaise = body.noteType === "CREDIT_NOTE" ? percentOfPaise(taxablePaise, 0.5) : 0;

    const note = await prisma.gstCreditDebitNote.create({
      data: {
        noteNumber: `${body.noteType === "CREDIT_NOTE" ? "CN" : "DN"}-${Date.now().toString(36).toUpperCase()}`,
        noteType: body.noteType,
        orderId: order.id,
        sellerId: order.sellerId,
        buyerId: order.buyerId,
        reason: body.reason,
        taxableAmountPaise: taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        tcsReversalPaise,
        totalAmountPaise: totalPaise,
        placeOfSupplyState: order.address?.state ?? null,
        sellerGstin: order.seller?.gstNo ?? null,
        issuedById: req.user!.id,
      },
    });
    res.status(201).json(note);
  } catch (err) {
    next(err);
  }
});

router.get("/notes/:id/pdf", async (req, res, next) => {
  try {
    const note = await prisma.gstCreditDebitNote.findUnique({ where: { id: req.params.id } });
    if (!note) return res.status(404).json({ error: "GST note not found" });

    const doc = new PDFDocument({ margin: 40, size: "A4" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${note.noteNumber}.pdf"`);
    doc.pipe(res);
    doc.fontSize(16).text(`BharathMart — Tax ${note.noteType === "CREDIT_NOTE" ? "Credit" : "Debit"} Note`);
    doc.moveDown(0.5);
    doc.fontSize(10).text(`Note Number: ${note.noteNumber}`);
    doc.text(`Issued At: ${note.issuedAt.toISOString()}`);
    doc.text(`Order Reference: ${note.orderId}`);
    doc.text(`Seller GSTIN: ${note.sellerGstin || "Unregistered / Pending"}`);
    doc.text(`Place of Supply: ${note.placeOfSupplyState || "N/A"}`);
    doc.text(`Reason: ${note.reason}`);
    doc.moveDown(0.5);
    doc.text(`Taxable Value: INR ${fromPaise(note.taxableAmountPaise).toFixed(2)}`);
    doc.text(`CGST: INR ${fromPaise(note.cgstPaise).toFixed(2)}`);
    doc.text(`SGST: INR ${fromPaise(note.sgstPaise).toFixed(2)}`);
    doc.text(`IGST: INR ${fromPaise(note.igstPaise).toFixed(2)}`);
    doc.text(`TCS Reversal (Sec 52): INR ${fromPaise(note.tcsReversalPaise).toFixed(2)}`);
    doc.fontSize(12).text(`Total Note Value: INR ${fromPaise(note.totalAmountPaise).toFixed(2)}`);
    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
