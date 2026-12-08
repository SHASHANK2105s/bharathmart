import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();

async function getSellerOr404(userId: string) {
  return prisma.sellerProfile.findUnique({ where: { userId } });
}

// Helper to ensure InventoryBalance row exists for (warehouseId, productId, variantId)
async function upsertInventoryBalance(
  tx: Prisma.TransactionClient,
  warehouseId: string,
  productId: string,
  variantId: string | null,
  deltaAvailable: number
) {
  const existing = await tx.inventoryBalance.findFirst({
    where: { warehouseId, productId, variantId },
  });
  if (existing) {
    if (existing.availableQty + deltaAvailable < 0) {
      throw new Error(`Insufficient stock in warehouse (available: ${existing.availableQty}, requested delta: ${deltaAvailable})`);
    }
    return tx.inventoryBalance.update({
      where: { id: existing.id },
      data: { availableQty: { increment: deltaAvailable } },
    });
  }
  if (deltaAvailable < 0) {
    throw new Error(`Cannot deduct stock from uninitialized warehouse balance (${deltaAvailable})`);
  }
  return tx.inventoryBalance.create({
    data: {
      warehouseId,
      productId,
      variantId,
      availableQty: deltaAvailable,
    },
  });
}

// ============================================================================
// WAREHOUSE OVERVIEW, EXPIRING BATCHES & INVENTORY VALUATION REPORT
// ============================================================================

router.get("/overview", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const in30Days = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    const [warehouses, balances, transfers, adjustmentRequests, batches, supplierPos, goodsReceipts] =
      await Promise.all([
        prisma.warehouseLocation.findMany({ where: { sellerId: seller.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
        prisma.inventoryBalance.findMany({
          where: { warehouse: { sellerId: seller.id } },
          include: {
            warehouse: { select: { id: true, name: true, code: true, city: true } },
            product: { select: { id: true, name: true, hsnCode: true, purchaseCost: true, priceFixed: true, priceMin: true } },
          },
          orderBy: { updatedAt: "desc" },
        }),
        prisma.warehouseTransfer.findMany({
          where: { sellerId: seller.id },
          include: {
            fromWarehouse: { select: { name: true, code: true } },
            toWarehouse: { select: { name: true, code: true } },
            product: { select: { name: true, hsnCode: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.stockAdjustmentRequest.findMany({
          where: { sellerId: seller.id },
          include: {
            warehouse: { select: { name: true, code: true } },
            product: { select: { name: true, hsnCode: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.inventoryBatch.findMany({
          where: { sellerId: seller.id },
          include: {
            warehouse: { select: { name: true, code: true } },
            product: { select: { name: true, hsnCode: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.warehouseSupplierPO.findMany({
          where: { sellerId: seller.id },
          include: { warehouse: { select: { name: true, code: true } } },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.goodsReceiptNote.findMany({
          where: { sellerId: seller.id },
          include: {
            warehouse: { select: { name: true, code: true } },
            supplierPo: { select: { poNumber: true, supplierName: true } },
          },
          orderBy: { receivedAt: "desc" },
          take: 50,
        }),
      ]);

    // Valuation calculation: prefer remaining batch cost basis when batches exist, else product.purchaseCost
    const batchValueByWh = new Map<string, number>();
    const batchesWithRemaining = batches.filter((b) => b.qtyRemaining > 0);
    for (const b of batchesWithRemaining) {
      batchValueByWh.set(b.warehouseId, (batchValueByWh.get(b.warehouseId) || 0) + b.qtyRemaining * b.unitCostInr);
    }

    let totalUnits = 0;
    let totalReservedUnits = 0;
    let totalDamagedUnits = 0;
    let catalogCostValuationInr = 0;
    const perWarehouseValuation = warehouses.map((wh) => {
      const whBalances = balances.filter((b) => b.warehouseId === wh.id);
      const units = whBalances.reduce((s, b) => s + b.availableQty, 0);
      const reserved = whBalances.reduce((s, b) => s + b.reservedQty, 0);
      const damaged = whBalances.reduce((s, b) => s + b.damagedQty, 0);
      const estValue = whBalances.reduce(
        (s, b) => s + b.availableQty * (b.product.purchaseCost ?? b.product.priceFixed ?? b.product.priceMin ?? 0),
        0
      );
      totalUnits += units;
      totalReservedUnits += reserved;
      totalDamagedUnits += damaged;
      catalogCostValuationInr += estValue;
      return {
        warehouseId: wh.id,
        name: wh.name,
        code: wh.code,
        city: wh.city,
        availableUnits: units,
        reservedUnits: reserved,
        damagedUnits: damaged,
        catalogValuationInr: Math.round(estValue * 100) / 100,
        batchValuationInr: Math.round((batchValueByWh.get(wh.id) || 0) * 100) / 100,
      };
    });

    const expiringBatches = batches.filter(
      (b) => b.qtyRemaining > 0 && b.expiryDate != null && b.expiryDate <= in30Days
    );

    res.json({
      warehouses,
      balances,
      transfers,
      adjustmentRequests,
      batches,
      expiringBatches,
      supplierPos,
      goodsReceipts,
      valuationReport: {
        valuationBasis: "CATALOG_COST_FALLBACK_WITH_BATCH_COST_SUMMARY",
        totalAvailableUnits: totalUnits,
        totalReservedUnits,
        totalDamagedUnits,
        totalCatalogValuationInr: Math.round(catalogCostValuationInr * 100) / 100,
        totalBatchCostValuationInr: Math.round(
          batchesWithRemaining.reduce((s, b) => s + b.qtyRemaining * b.unitCostInr, 0) * 100
        ) / 100,
        perWarehouse: perWarehouseValuation,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// INTER-WAREHOUSE STOCK TRANSFERS
// ============================================================================

const transferSchema = z.object({
  fromWarehouseId: z.string().min(1),
  toWarehouseId: z.string().min(1),
  productId: z.string().min(1),
  variantId: z.string().optional(),
  quantity: z.number().int().positive(),
  note: z.string().max(300).optional(),
});

router.post("/transfers", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = transferSchema.parse(req.body);
    if (data.fromWarehouseId === data.toWarehouseId) {
      return res.status(400).json({ error: "Source and destination warehouses must differ" });
    }

    const [fromWh, toWh, product] = await Promise.all([
      prisma.warehouseLocation.findFirst({ where: { id: data.fromWarehouseId, sellerId: seller.id } }),
      prisma.warehouseLocation.findFirst({ where: { id: data.toWarehouseId, sellerId: seller.id } }),
      prisma.product.findFirst({ where: { id: data.productId, sellerId: seller.id } }),
    ]);
    if (!fromWh || !toWh) return res.status(404).json({ error: "Warehouse not found for seller" });
    if (!product) return res.status(404).json({ error: "Product not found for seller" });

    const variantId = data.variantId ?? null;
    if (variantId) {
      const variant = await prisma.productVariant.findFirst({ where: { id: variantId, productId: product.id } });
      if (!variant) return res.status(404).json({ error: "Product variant does not belong to this product" });
    }
    const referenceCode = `TRF-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;

    const transfer = await prisma.$transaction(async (tx) => {
      await upsertInventoryBalance(tx, fromWh.id, product.id, variantId, -data.quantity);
      await upsertInventoryBalance(tx, toWh.id, product.id, variantId, data.quantity);

      await tx.stockMovement.createMany({
        data: [
          {
            sellerId: seller.id,
            warehouseId: fromWh.id,
            productId: product.id,
            variantId,
            changeQty: -data.quantity,
            movementType: "TRANSFER_OUT",
            referenceId: referenceCode,
            note: data.note || `Transfer to ${toWh.code}`,
          },
          {
            sellerId: seller.id,
            warehouseId: toWh.id,
            productId: product.id,
            variantId,
            changeQty: data.quantity,
            movementType: "TRANSFER_IN",
            referenceId: referenceCode,
            note: data.note || `Transfer from ${fromWh.code}`,
          },
        ],
      });

      return tx.warehouseTransfer.create({
        data: {
          sellerId: seller.id,
          fromWarehouseId: fromWh.id,
          toWarehouseId: toWh.id,
          productId: product.id,
          variantId,
          quantity: data.quantity,
          status: "COMPLETED",
          referenceCode,
          note: data.note ?? null,
          requestedById: req.user!.id,
          completedAt: new Date(),
        },
        include: {
          fromWarehouse: { select: { name: true, code: true } },
          toWarehouse: { select: { name: true, code: true } },
          product: { select: { name: true } },
        },
      });
    });

    res.status(201).json(transfer);
  } catch (err: any) {
    if (err?.message?.includes("Insufficient stock")) {
      return res.status(409).json({ error: err.message });
    }
    next(err);
  }
});

// ============================================================================
// STOCK ADJUSTMENT APPROVAL WORKFLOW
// ============================================================================

const adjustmentReqSchema = z.object({
  warehouseId: z.string().min(1),
  productId: z.string().min(1),
  variantId: z.string().optional(),
  deltaQty: z.number().int().refine((n) => n !== 0, "deltaQty must be non-zero"),
  reason: z.string().trim().min(5).max(300),
});

router.post("/adjustments", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = adjustmentReqSchema.parse(req.body);

    const [wh, prod] = await Promise.all([
      prisma.warehouseLocation.findFirst({ where: { id: data.warehouseId, sellerId: seller.id } }),
      prisma.product.findFirst({ where: { id: data.productId, sellerId: seller.id } }),
    ]);
    if (!wh || !prod) return res.status(404).json({ error: "Warehouse or product not found" });
    if (data.variantId) {
      const variant = await prisma.productVariant.findFirst({ where: { id: data.variantId, productId: prod.id } });
      if (!variant) return res.status(404).json({ error: "Product variant does not belong to this product" });
    }

    // Large negative shrinkage or large write-ons (>= 50 units) require Admin approval
    const needsAdminApproval = Math.abs(data.deltaQty) >= 50;
    const status = needsAdminApproval ? "PENDING_APPROVAL" : "APPROVED";

    const request = await prisma.$transaction(async (tx) => {
      if (!needsAdminApproval) {
        await upsertInventoryBalance(tx, wh.id, prod.id, data.variantId ?? null, data.deltaQty);
        if (data.variantId) {
          await tx.productVariant.update({
            where: { id: data.variantId },
            data: { stock: { increment: data.deltaQty } },
          });
        } else if (prod.stock != null) {
          await tx.product.update({
            where: { id: prod.id },
            data: { stock: Math.max(0, prod.stock + data.deltaQty) },
          });
        }
        await tx.stockMovement.create({
          data: {
            sellerId: seller.id,
            warehouseId: wh.id,
            productId: prod.id,
            variantId: data.variantId ?? null,
            changeQty: data.deltaQty,
            movementType: "RECONCILE",
            note: data.reason,
          },
        });
      }

      return tx.stockAdjustmentRequest.create({
        data: {
          sellerId: seller.id,
          warehouseId: wh.id,
          productId: prod.id,
          variantId: data.variantId ?? null,
          deltaQty: data.deltaQty,
          reason: data.reason,
          status,
          requestedById: req.user!.id,
          reviewedById: needsAdminApproval ? null : req.user!.id,
          reviewedAt: needsAdminApproval ? null : new Date(),
          reviewNote: needsAdminApproval ? null : "Auto-approved below 50-unit threshold",
        },
      });
    });

    res.status(201).json(request);
  } catch (err: any) {
    if (err?.message?.includes("Insufficient stock")) {
      return res.status(409).json({ error: err.message });
    }
    next(err);
  }
});

router.get("/admin/adjustments", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const items = await prisma.stockAdjustmentRequest.findMany({
      include: {
        seller: { select: { id: true, companyName: true } },
        warehouse: { select: { name: true, code: true } },
        product: { select: { name: true, hsnCode: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
});

router.patch("/admin/adjustments/:id/decide", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      decision: z.enum(["APPROVED", "REJECTED"]),
      note: z.string().max(300).optional(),
    });
    const { decision, note } = schema.parse(req.body);
    const reqRow = await prisma.stockAdjustmentRequest.findUnique({ where: { id: req.params.id } });
    if (!reqRow) return res.status(404).json({ error: "Adjustment request not found" });
    if (reqRow.status !== "PENDING_APPROVAL") {
      return res.status(400).json({ error: "Adjustment request already processed" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (decision === "APPROVED") {
        await upsertInventoryBalance(tx, reqRow.warehouseId, reqRow.productId, reqRow.variantId, reqRow.deltaQty);
        const prod = await tx.product.findUnique({ where: { id: reqRow.productId } });
        if (reqRow.variantId) {
          await tx.productVariant.update({
            where: { id: reqRow.variantId },
            data: { stock: { increment: reqRow.deltaQty } },
          });
        } else if (prod && prod.stock != null) {
          await tx.product.update({
            where: { id: prod.id },
            data: { stock: Math.max(0, prod.stock + reqRow.deltaQty) },
          });
        }
        await tx.stockMovement.create({
          data: {
            sellerId: reqRow.sellerId,
            warehouseId: reqRow.warehouseId,
            productId: reqRow.productId,
            variantId: reqRow.variantId,
            changeQty: reqRow.deltaQty,
            movementType: "RECONCILE",
            referenceId: reqRow.id,
            note: `Admin approved adjustment: ${reqRow.reason}`,
          },
        });
      }

      return tx.stockAdjustmentRequest.update({
        where: { id: reqRow.id },
        data: {
          status: decision,
          reviewedById: req.user!.id,
          reviewNote: note ?? null,
          reviewedAt: new Date(),
        },
      });
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "StockAdjustmentRequest",
      resourceId: updated.id,
      status: "SUCCESS",
      details: { event: `STOCK_ADJUSTMENT_${decision}` },
    });

    res.json(updated);
  } catch (err: any) {
    if (err?.message?.includes("Insufficient stock")) {
      return res.status(409).json({ error: err.message });
    }
    next(err);
  }
});

// ============================================================================
// BATCH / LOT / SERIAL / EXPIRY TRACKING
// ============================================================================

const batchSchema = z.object({
  warehouseId: z.string().min(1),
  productId: z.string().min(1),
  variantId: z.string().optional(),
  batchNumber: z.string().trim().min(2).max(80),
  lotNumber: z.string().trim().max(80).optional(),
  serialNumber: z.string().trim().max(80).optional(),
  expiryDate: z.string().datetime().optional(),
  unitCostInr: z.number().min(0).default(0),
  qtyReceived: z.number().int().positive(),
});

router.post("/batches", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = batchSchema.parse(req.body);

    const [wh, prod] = await Promise.all([
      prisma.warehouseLocation.findFirst({ where: { id: data.warehouseId, sellerId: seller.id } }),
      prisma.product.findFirst({ where: { id: data.productId, sellerId: seller.id } }),
    ]);
    if (!wh || !prod) return res.status(404).json({ error: "Warehouse or product not found" });
    if (data.variantId) {
      const variant = await prisma.productVariant.findFirst({ where: { id: data.variantId, productId: prod.id } });
      if (!variant) return res.status(404).json({ error: "Product variant does not belong to this product" });
    }

    const created = await prisma.$transaction(async (tx) => {
      const batch = await tx.inventoryBatch.create({
        data: {
          sellerId: seller.id,
          warehouseId: wh.id,
          productId: prod.id,
          variantId: data.variantId ?? null,
          batchNumber: data.batchNumber,
          lotNumber: data.lotNumber ?? null,
          serialNumber: data.serialNumber ?? null,
          expiryDate: data.expiryDate ? new Date(data.expiryDate) : null,
          unitCostInr: data.unitCostInr,
          qtyReceived: data.qtyReceived,
          qtyRemaining: data.qtyReceived,
        },
      });
      await upsertInventoryBalance(tx, wh.id, prod.id, data.variantId ?? null, data.qtyReceived);
      if (prod.stock != null && !data.variantId) {
        await tx.product.update({ where: { id: prod.id }, data: { stock: { increment: data.qtyReceived } } });
      }
      await tx.stockMovement.create({
        data: {
          sellerId: seller.id,
          warehouseId: wh.id,
          productId: prod.id,
          variantId: data.variantId ?? null,
          changeQty: data.qtyReceived,
          movementType: "RESTOCK",
          referenceId: batch.batchNumber,
          note: `Batch intake ${batch.batchNumber}`,
        },
      });
      return batch;
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// WAREHOUSE SUPPLIER PO & GOODS RECEIPT NOTES (GRN)
// ============================================================================

const supplierPoSchema = z.object({
  warehouseId: z.string().min(1),
  supplierName: z.string().trim().min(2).max(120),
  supplierContact: z.string().max(120).optional(),
  expectedAt: z.string().datetime().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        productName: z.string().min(1),
        orderedQty: z.number().int().positive(),
        unitCostInr: z.number().min(0),
      })
    )
    .min(1),
});

router.post("/supplier-pos", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = supplierPoSchema.parse(req.body);

    const wh = await prisma.warehouseLocation.findFirst({ where: { id: data.warehouseId, sellerId: seller.id } });
    if (!wh) return res.status(404).json({ error: "Warehouse not found" });

    const totalCostInr = data.items.reduce((s, it) => s + it.orderedQty * it.unitCostInr, 0);
    const poNumber = `SPO-${Date.now().toString(36).toUpperCase()}`;

    const po = await prisma.warehouseSupplierPO.create({
      data: {
        poNumber,
        sellerId: seller.id,
        warehouseId: wh.id,
        supplierName: data.supplierName,
        supplierContact: data.supplierContact ?? null,
        totalCostInr: Math.round(totalCostInr * 100) / 100,
        itemsJson: data.items as unknown as Prisma.InputJsonValue,
        expectedAt: data.expectedAt ? new Date(data.expectedAt) : null,
      },
      include: { warehouse: { select: { name: true, code: true } } },
    });

    res.status(201).json(po);
  } catch (err) {
    next(err);
  }
});

router.post("/supplier-pos/:id/grn", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const schema = z.object({
      notes: z.string().max(300).optional(),
      receivedItems: z
        .array(
          z.object({
            productId: z.string().min(1),
            receivedQty: z.number().int().positive(),
            unitCostInr: z.number().min(0).default(0),
            batchNumber: z.string().trim().min(2).max(80).optional(),
            expiryDate: z.string().datetime().optional(),
          })
        )
        .min(1),
    });
    const { notes, receivedItems } = schema.parse(req.body);

    const po = await prisma.warehouseSupplierPO.findFirst({
      where: { id: req.params.id, sellerId: seller.id },
      include: { goodsReceipts: true },
    });
    if (!po) return res.status(404).json({ error: "Supplier PO not found" });
    if (po.status === "CANCELLED" || po.status === "RECEIVED") {
      return res.status(400).json({ error: `Cannot record GRN for PO in ${po.status} status` });
    }

    const totalReceivedQty = receivedItems.reduce((s, r) => s + r.receivedQty, 0);
    const grnNumber = `GRN-${Date.now().toString(36).toUpperCase()}`;

    const orderedMap = new Map<string, number>();
    const poItems = Array.isArray(po.itemsJson) ? (po.itemsJson as Array<{ productId: string; orderedQty: number }>) : [];
    for (const item of poItems) orderedMap.set(item.productId, Number(item.orderedQty || 0));

    const prevReceivedByProd = new Map<string, number>();
    for (const prev of po.goodsReceipts) {
      const lines = Array.isArray(prev.receivedItemsJson)
        ? (prev.receivedItemsJson as Array<{ productId: string; receivedQty: number }>)
        : [];
      for (const l of lines) {
        prevReceivedByProd.set(l.productId, (prevReceivedByProd.get(l.productId) || 0) + Number(l.receivedQty || 0));
      }
    }

    const grn = await prisma.$transaction(async (tx) => {
      for (const line of receivedItems) {
        const prod = await tx.product.findUnique({ where: { id: line.productId } });
        if (!prod || prod.sellerId !== seller.id) {
          const err = new Error(`Product ${line.productId} does not belong to your seller account`) as Error & { status?: number };
          err.status = 403;
          throw err;
        }
        await upsertInventoryBalance(tx, po.warehouseId, line.productId, null, line.receivedQty);
        if (prod.stock != null) {
          await tx.product.update({ where: { id: prod.id }, data: { stock: { increment: line.receivedQty } } });
        }
        await tx.inventoryBatch.create({
          data: {
            sellerId: seller.id,
            warehouseId: po.warehouseId,
            productId: line.productId,
            batchNumber: line.batchNumber || `${grnNumber}-${line.productId.slice(-4).toUpperCase()}`,
            expiryDate: line.expiryDate ? new Date(line.expiryDate) : null,
            unitCostInr: line.unitCostInr,
            qtyReceived: line.receivedQty,
            qtyRemaining: line.receivedQty,
          },
        });
        await tx.stockMovement.create({
          data: {
            sellerId: seller.id,
            warehouseId: po.warehouseId,
            productId: line.productId,
            changeQty: line.receivedQty,
            movementType: "RESTOCK",
            referenceId: grnNumber,
            note: `GRN ${grnNumber} against PO ${po.poNumber}`,
          },
        });
        prevReceivedByProd.set(line.productId, (prevReceivedByProd.get(line.productId) || 0) + line.receivedQty);
      }

      const allComplete = Array.from(orderedMap.entries()).every(
        ([pid, ordQty]) => (prevReceivedByProd.get(pid) || 0) >= ordQty
      );
      await tx.warehouseSupplierPO.update({
        where: { id: po.id },
        data: { status: allComplete ? "RECEIVED" : "PARTIALLY_RECEIVED" },
      });

      return tx.goodsReceiptNote.create({
        data: {
          grnNumber,
          supplierPoId: po.id,
          warehouseId: po.warehouseId,
          sellerId: seller.id,
          receivedById: req.user!.id,
          receivedItemsJson: receivedItems as unknown as Prisma.InputJsonValue,
          totalReceivedQty,
          notes: notes ?? null,
        },
      });
    });

    res.status(201).json(grn);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PARTIAL FULFILMENT & SPLIT SHIPMENTS ON MARKETPLACE ORDERS
// ============================================================================

const shipmentSchema = z.object({
  orderId: z.string().min(1),
  courierName: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(100).optional(),
  items: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

router.get("/shipments/:orderId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.orderId },
      include: { seller: { select: { userId: true } } },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isAdmin && order.buyerId !== req.user!.id && order.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const shipments = await prisma.orderShipment.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: "asc" },
    });
    res.json(shipments);
  } catch (err) {
    next(err);
  }
});

router.post("/shipments", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await getSellerOr404(req.user!.id);
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = shipmentSchema.parse(req.body);

    const order = await prisma.order.findFirst({
      where: { id: data.orderId, sellerId: seller.id },
      include: { items: true, shipments: true },
    });
    if (!order) return res.status(404).json({ error: "Order not found for seller" });

    const orderItemIds = new Set(order.items.map((it) => it.id));
    for (const line of data.items) {
      if (!orderItemIds.has(line.orderItemId)) {
        return res.status(400).json({ error: `OrderItem ${line.orderItemId} does not belong to order` });
      }
    }

    const shipmentNumber = `SHP-${order.shipments.length + 1}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
    const shipment = await prisma.$transaction(async (tx) => {
      const created = await tx.orderShipment.create({
        data: {
          orderId: order.id,
          sellerId: seller.id,
          shipmentNumber,
          courierName: data.courierName ?? "Seller Dispatched",
          trackingNumber: data.trackingNumber ?? shipmentNumber,
          status: "SHIPPED",
          itemsJson: data.items as unknown as Prisma.InputJsonValue,
          dispatchedAt: new Date(),
        },
      });

      for (const line of data.items) {
        await tx.orderItem.update({
          where: { id: line.orderItemId },
          data: {
            fulfillmentStatus: "SHIPPED",
            trackingNumber: created.trackingNumber,
          },
        });
      }

      const refreshedItems = await tx.orderItem.findMany({ where: { orderId: order.id } });
      const allShippedOrDelivered = refreshedItems.every(
        (it) => it.fulfillmentStatus === "SHIPPED" || it.fulfillmentStatus === "DELIVERED"
      );
      await tx.order.update({
        where: { id: order.id },
        data: {
          status: allShippedOrDelivered ? "SHIPPED" : "CONFIRMED",
          trackingNumber: order.trackingNumber || created.trackingNumber,
        },
      });
      return created;
    });

    notify({
      userId: order.buyerId,
      type: "ORDER_STATUS",
      message: `Split shipment ${shipment.shipmentNumber} for order ${order.id.slice(-8)} dispatched (${shipment.courierName}: ${shipment.trackingNumber}).`,
      link: "/dashboard/buyer",
    }).catch(() => undefined);

    res.status(201).json(shipment);
  } catch (err) {
    next(err);
  }
});

router.patch("/shipments/:id/deliver", requireAuth, requireRole("SELLER", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const shipment = await prisma.orderShipment.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: { userId: true } } },
    });
    if (!shipment) return res.status(404).json({ error: "Shipment not found" });
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isAdmin && shipment.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const done = await tx.orderShipment.update({
        where: { id: shipment.id },
        data: { status: "DELIVERED", deliveredAt: new Date() },
      });
      const itemLines = Array.isArray(shipment.itemsJson)
        ? (shipment.itemsJson as Array<{ orderItemId: string }>)
        : [];
      for (const l of itemLines) {
        await tx.orderItem.updateMany({
          where: { id: l.orderItemId, orderId: shipment.orderId },
          data: { fulfillmentStatus: "DELIVERED" },
        });
      }
      const allItems = await tx.orderItem.findMany({ where: { orderId: shipment.orderId } });
      if (allItems.length > 0 && allItems.every((i) => i.fulfillmentStatus === "DELIVERED")) {
        await tx.order.update({ where: { id: shipment.orderId }, data: { status: "DELIVERED" } });
      }
      return done;
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
