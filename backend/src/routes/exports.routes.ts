import ExcelJS from "exceljs";
import fs from "fs/promises";
import path from "path";
import PDFDocument from "pdfkit";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();
router.use(requireAuth);

const EXPORT_DIR = path.join(__dirname, "../../uploads/private/exports");

const EXPORT_ENTITIES = [
  "PRODUCTS",
  "SELLERS",
  "BUYERS",
  "ORDERS",
  "PAYMENTS",
  "SETTLEMENTS",
  "RFQS",
  "QUOTATIONS",
  "INVENTORY",
  "REVIEWS",
  "SUPPORT_TICKETS",
  "ANALYTICS",
  "FINANCIAL_LEDGER",
  "CREDIT_NOTES",
  "RETURNS",
  "DISPUTES",
] as const;

const createExportSchema = z.object({
  entityType: z.enum(EXPORT_ENTITIES),
  format: z.enum(["CSV", "XLSX", "PDF"]).default("CSV"),
  filters: z.record(z.any()).optional(),
});

function isAdminRole(role: string) {
  return role === "ADMIN" || role === "FINANCE_ADMIN" || role === "SUPER_ADMIN";
}

async function fetchScopedRows(entityType: string, user: { id: string; role: string }, sellerId?: string) {
  const admin = isAdminRole(user.role);

  switch (entityType) {
    case "PRODUCTS":
      if (!admin && !sellerId) throw new Error("Forbidden");
      return prisma.product.findMany({
        where: admin ? undefined : { sellerId },
        select: { id: true, name: true, status: true, priceFixed: true, priceMin: true, stock: true, hsnCode: true, createdAt: true },
        take: 2000,
      });
    case "SELLERS":
      if (!admin) throw new Error("Only administrators can export seller directory");
      return prisma.sellerProfile.findMany({
        select: { id: true, companyName: true, accountType: true, status: true, verificationStatus: true, city: true, state: true, rating: true },
        take: 2000,
      });
    case "BUYERS":
      if (!admin) throw new Error("Only administrators can export buyer directory");
      return prisma.user.findMany({
        where: { role: "BUYER", deletedAt: null },
        select: { id: true, name: true, email: true, accountType: true, preferredCity: true, createdAt: true },
        take: 2000,
      });
    case "ORDERS":
      return prisma.order.findMany({
        where: admin ? undefined : sellerId ? { sellerId } : { buyerId: user.id },
        select: { id: true, status: true, paymentMethod: true, paymentStatus: true, totalAmount: true, sellerPayoutAmount: true, platformCommission: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 2000,
      });
    case "PAYMENTS":
      return prisma.payment.findMany({
        where: admin ? undefined : { userId: user.id },
        select: { id: true, orderId: true, provider: true, status: true, amount: true, currency: true, paidAt: true, createdAt: true },
        take: 2000,
      });
    case "SETTLEMENTS":
      if (!admin && !sellerId) throw new Error("Forbidden");
      return prisma.order.findMany({
        where: { ...(admin ? {} : { sellerId }), status: { notIn: ["CANCELLED", "REFUNDED"] } },
        select: { id: true, invoiceNumber: true, totalAmount: true, platformCommission: true, sellerPayoutAmount: true, razorpayTransferId: true, createdAt: true },
        take: 2000,
      });
    case "RFQS":
      if (!admin && user.role === "SELLER") {
        return prisma.buyRequirement.findMany({ where: { status: "OPEN" }, select: { id: true, description: true, quantity: true, status: true, deliveryCity: true, createdAt: true }, take: 500 });
      }
      return prisma.buyRequirement.findMany({
        where: admin ? undefined : { buyerId: user.id },
        select: { id: true, description: true, quantity: true, status: true, deliveryCity: true, createdAt: true },
        take: 1000,
      });
    case "QUOTATIONS":
      return prisma.quotation.findMany({
        where: admin ? undefined : sellerId ? { sellerId } : { inquiry: { buyerId: user.id } },
        select: { id: true, status: true, unitPrice: true, moq: true, validUntil: true, createdAt: true },
        take: 1000,
      });
    case "INVENTORY":
      if (!admin && !sellerId) throw new Error("Forbidden");
      return prisma.inventoryBalance.findMany({
        where: admin ? undefined : { warehouse: { sellerId } },
        select: { id: true, warehouseId: true, productId: true, availableQty: true, reservedQty: true, damagedQty: true, reorderThreshold: true },
        take: 2000,
      });
    case "REVIEWS":
      return prisma.review.findMany({
        where: admin ? undefined : sellerId ? { sellerId } : { buyerId: user.id },
        select: { id: true, sellerId: true, rating: true, comment: true, createdAt: true },
        take: 1000,
      });
    case "SUPPORT_TICKETS":
      return prisma.supportTicket.findMany({
        where: admin ? undefined : { userId: user.id },
        select: { id: true, category: true, subject: true, status: true, priority: true, createdAt: true, resolvedAt: true },
        take: 1000,
      });
    case "ANALYTICS":
      if (!admin && !sellerId) throw new Error("Forbidden");
      return prisma.order.findMany({
        where: admin ? undefined : { sellerId },
        select: { id: true, status: true, totalAmount: true, createdAt: true },
        take: 2000,
      });
    case "FINANCIAL_LEDGER":
      if (!admin && !sellerId) throw new Error("Forbidden");
      return prisma.financialLedgerEntry.findMany({
        where: admin ? undefined : { sellerId },
        select: { id: true, orderId: true, entryType: true, direction: true, amountPaise: true, description: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 5000,
      });
    case "CREDIT_NOTES":
      if (!admin && !sellerId) throw new Error("Forbidden");
      return prisma.gstCreditDebitNote.findMany({
        where: admin ? undefined : { sellerId },
        select: { noteNumber: true, noteType: true, orderId: true, taxableAmountPaise: true, cgstPaise: true, sgstPaise: true, igstPaise: true, totalAmountPaise: true, status: true, issuedAt: true },
        orderBy: { issuedAt: "desc" },
        take: 3000,
      });
    case "RETURNS":
      return prisma.returnRequest.findMany({
        where: admin ? undefined : sellerId ? { order: { sellerId } } : { buyerId: user.id },
        select: { id: true, rmaNumber: true, orderId: true, claimType: true, resolutionType: true, status: true, quantity: true, refundAmount: true, requestedAt: true },
        orderBy: { requestedAt: "desc" },
        take: 3000,
      });
    case "DISPUTES":
      return prisma.disputeCase.findMany({
        where: admin ? undefined : sellerId ? { sellerId } : { buyerId: user.id },
        select: { id: true, orderId: true, status: true, resolution: true, refundAmount: true, createdAt: true, resolvedAt: true },
        orderBy: { createdAt: "desc" },
        take: 2000,
      });
    default:
      return [];
  }
}

async function renderExportFile(entityType: string, format: "CSV" | "XLSX" | "PDF", rows: Array<Record<string, any>>) {
  await fs.mkdir(EXPORT_DIR, { recursive: true });
  const stamp = `${entityType.toLowerCase()}_${Date.now()}`;
  const headers = rows.length > 0 ? Object.keys(rows[0]) : ["message"];
  const normalizedRows = rows.length > 0 ? rows : [{ message: "No records matched scope" }];

  if (format === "CSV") {
    const fileName = `${stamp}.csv`;
    const filePath = path.join(EXPORT_DIR, fileName);
    const csv = [
      headers.join(","),
      ...normalizedRows.map((r) =>
        headers
          .map((h) => {
            const v = r[h] instanceof Date ? r[h].toISOString() : String(r[h] ?? "");
            return `"${v.replace(/"/g, '""')}"`;
          })
          .join(","),
      ),
    ].join("\n");
    await fs.writeFile(filePath, csv, "utf8");
    return { fileName, filePath };
  }

  if (format === "XLSX") {
    const fileName = `${stamp}.xlsx`;
    const filePath = path.join(EXPORT_DIR, fileName);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(entityType.slice(0, 31));
    ws.addRow(headers);
    for (const r of normalizedRows) {
      ws.addRow(headers.map((h) => (r[h] instanceof Date ? r[h].toISOString() : r[h] ?? "")));
    }
    await wb.xlsx.writeFile(filePath);
    return { fileName, filePath };
  }

  const fileName = `${stamp}.pdf`;
  const filePath = path.join(EXPORT_DIR, fileName);
  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => {
      fs.writeFile(filePath, Buffer.concat(chunks)).then(() => resolve()).catch(reject);
    });
    doc.on("error", reject);
    doc.fontSize(16).text(`BharathMart Formal Report: ${entityType}`, { underline: true });
    doc.fontSize(10).text(`Generated: ${new Date().toISOString()} | Rows: ${rows.length}`);
    doc.moveDown();
    for (const r of normalizedRows.slice(0, 120)) {
      const summaryLine = headers
        .slice(0, 5)
        .map((h) => `${h}: ${r[h] instanceof Date ? r[h].toISOString().slice(0, 10) : r[h] ?? ""}`)
        .join(" | ");
      doc.fontSize(8).text(summaryLine);
    }
    doc.end();
  });
  return { fileName, filePath };
}

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const admin = isAdminRole(req.user!.role);
    const jobs = await prisma.dataExportJob.findMany({
      where: admin ? undefined : { requestedById: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(jobs);
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = createExportSchema.parse(req.body);
    let scopeSellerId: string | undefined;
    if (req.user!.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      scopeSellerId = seller?.id;
    }

    const job = await prisma.dataExportJob.create({
      data: {
        requestedById: req.user!.id,
        requestedByRole: req.user!.role,
        scopeSellerId: scopeSellerId ?? null,
        entityType: body.entityType,
        format: body.format,
        filters: body.filters ? (body.filters as any) : undefined,
        status: "PROCESSING",
      },
    });

    try {
      const rows = await fetchScopedRows(body.entityType, { id: req.user!.id, role: req.user!.role }, scopeSellerId);
      const { fileName, filePath } = await renderExportFile(body.entityType, body.format, rows as any[]);
      const expiresAt = new Date(Date.now() + 24 * 3600_000);

      const completed = await prisma.dataExportJob.update({
        where: { id: job.id },
        data: {
          status: "READY",
          fileName,
          filePath,
          rowCount: rows.length,
          expiresAt,
        },
      });

      await auditLogger.log({
        action: "EXPORT_REGISTERED",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: `DataExport:${body.entityType}`,
        status: "SUCCESS",
        details: { format: body.format, rowCount: rows.length, exportJobId: job.id },
      });

      return res.status(201).json(completed);
    } catch (err: any) {
      await prisma.dataExportJob.update({
        where: { id: job.id },
        data: { status: "FAILED", errorMessage: err?.message || "Export failed" },
      });
      return res.status(err?.message?.includes("Forbidden") || err?.message?.includes("Only administrators") ? 403 : 400).json({
        error: err?.message || "Export failed",
      });
    }
  } catch (err) {
    next(err);
  }
});

router.get("/:id/download", async (req: AuthedRequest, res, next) => {
  try {
    const job = await prisma.dataExportJob.findUnique({ where: { id: req.params.id } });
    if (!job) return res.status(404).json({ error: "Export job not found" });

    if (!isAdminRole(req.user!.role) && job.requestedById !== req.user!.id) {
      return res.status(403).json({ error: "Not authorized to download this export" });
    }
    if (job.expiresAt && job.expiresAt < new Date()) {
      await prisma.dataExportJob.update({ where: { id: job.id }, data: { status: "EXPIRED" } });
      return res.status(410).json({ error: "Export download link has expired" });
    }
    if (job.status !== "READY" || !job.filePath) {
      return res.status(400).json({ error: `Export is not ready (status: ${job.status})` });
    }

    await prisma.dataExportJob.update({
      where: { id: job.id },
      data: { downloadCount: { increment: 1 } },
    });

    return res.download(job.filePath, job.fileName || `export.${job.format.toLowerCase()}`);
  } catch (err) {
    next(err);
  }
});

export default router;
