import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { requirePermission } from "../utils/rbac";

const router = Router();
router.use(requireAuth, requireRole("LOGISTICS_MANAGER", "WAREHOUSE_MANAGER", "ADMIN", "SUPER_ADMIN"));

function makeCode(prefix: string) {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

router.get("/overview", requirePermission("warehouse.view", "logistics.fulfilment.manage"), async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const [
      warehouses,
      staffAssignments,
      transfers,
      adjustments,
      discrepancies,
      grns,
      movements,
      packingQueue,
      dispatchQueue,
      shipments,
      returnShipments,
      exceptionCases,
    ] = await Promise.all([
      prisma.warehouseLocation.findMany({
        include: {
          seller: { select: { id: true, companyName: true } },
          _count: { select: { balances: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.warehouseStaffAssignment.findMany({ orderBy: { assignedAt: "desc" }, take: 60 }),
      prisma.warehouseTransfer.findMany({
        include: {
          fromWarehouse: { select: { name: true, code: true } },
          toWarehouse: { select: { name: true, code: true } },
          product: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.stockAdjustmentRequest.findMany({
        include: {
          warehouse: { select: { name: true, code: true } },
          product: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.inventoryDiscrepancy.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      prisma.goodsReceiptNote.findMany({
        include: {
          warehouse: { select: { name: true, code: true } },
          supplierPo: { select: { poNumber: true, supplierName: true } },
        },
        orderBy: { receivedAt: "desc" },
        take: 40,
      }),
      prisma.stockMovement.findMany({
        include: {
          warehouse: { select: { name: true, code: true } },
          product: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.order.findMany({
        where: {
          status: { in: ["PLACED", "CONFIRMED"] },
          ...(q ? { id: { contains: q, mode: "insensitive" } } : {}),
        },
        include: {
          buyer: { select: { name: true } },
          seller: { select: { companyName: true } },
          items: { select: { id: true, quantity: true, fulfillmentStatus: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 40,
      }),
      prisma.order.findMany({
        where: { status: { in: ["SHIPPED", "OUT_FOR_DELIVERY"] } },
        include: {
          buyer: { select: { name: true } },
          seller: { select: { companyName: true } },
          shipments: true,
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.orderShipment.findMany({
        include: { order: { select: { id: true, status: true, estimatedDeliveryAt: true } } },
        orderBy: { createdAt: "desc" },
        take: 60,
      }),
      prisma.returnRequest.findMany({
        where: { status: { in: ["APPROVED", "PICKED_UP"] } },
        include: { orderItem: { select: { orderId: true, product: { select: { name: true } } } } },
        orderBy: { requestedAt: "desc" },
        take: 40,
      }),
      prisma.shipmentExceptionCase.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);

    // Real Courier SLA calculations from recorded OrderShipment timestamps
    const courierStatsMap = new Map<string, { total: number; delivered: number; rto: number }>();
    for (const s of shipments) {
      const courier = s.courierName || "Unassigned / Self-Ship";
      const cur = courierStatsMap.get(courier) || { total: 0, delivered: 0, rto: 0 };
      cur.total += 1;
      if (s.status === "DELIVERED") cur.delivered += 1;
      if (s.status === "RTO") cur.rto += 1;
      courierStatsMap.set(courier, cur);
    }

    const shiprocketConfigured =
      (process.env.SHIPPING_PROVIDER || "mock").toLowerCase() === "shiprocket" &&
      Boolean(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD);

    res.json({
      shiprocketConfigured,
      warehouses,
      staffAssignments,
      transfers,
      adjustments,
      discrepancies,
      goodsInwardGrns: grns,
      movements,
      fulfilment: {
        packingQueue,
        dispatchQueue,
        shipments,
        returnShipments,
        exceptionCases,
      },
      courierSlaReport: Array.from(courierStatsMap.entries()).map(([courierName, v]) => ({
        courierName,
        totalShipments: v.total,
        deliveredCount: v.delivered,
        rtoCount: v.rto,
        deliverySuccessPct: v.total > 0 ? Math.round((v.delivered / v.total) * 1000) / 10 : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Warehouse Staff Assignment
router.post("/staff", requirePermission("warehouse.stock.manage"), async (req, res, next) => {
  try {
    const body = z
      .object({
        warehouseId: z.string().min(1),
        userId: z.string().min(1),
        staffRole: z.enum(["SUPERVISOR", "PACKER", "DISPATCHER", "INVENTORY_CLERK"]),
        shift: z.enum(["DAY", "NIGHT", "ROTATIONAL"]).default("DAY"),
      })
      .parse(req.body);

    const assignment = await prisma.warehouseStaffAssignment.upsert({
      where: { warehouseId_userId: { warehouseId: body.warehouseId, userId: body.userId } },
      update: { staffRole: body.staffRole, shift: body.shift, isActive: true },
      create: body,
    });
    res.status(201).json(assignment);
  } catch (err) {
    next(err);
  }
});

// Approve / Reject Stock Adjustment
router.patch("/adjustments/:id/decide", requirePermission("warehouse.adjustments.approve"), async (req: AuthedRequest, res, next) => {
  try {
    const { decision, note } = z
      .object({
        decision: z.enum(["APPROVED", "REJECTED"]),
        note: z.string().trim().min(3).max(400),
      })
      .parse(req.body);

    const reqRow = await prisma.stockAdjustmentRequest.findUnique({ where: { id: req.params.id } });
    if (!reqRow) return res.status(404).json({ error: "Adjustment request not found" });
    if (reqRow.status !== "PENDING_APPROVAL" && reqRow.status !== "PENDING") return res.status(400).json({ error: `Already ${reqRow.status}` });

    const updated = await prisma.$transaction(async (tx) => {
      const dec = await tx.stockAdjustmentRequest.update({
        where: { id: reqRow.id },
        data: { status: decision, reviewedById: req.user!.id, reviewNote: note, reviewedAt: new Date() },
      });
      if (decision === "APPROVED") {
        const bal = await tx.inventoryBalance.findFirst({
          where: { warehouseId: reqRow.warehouseId, productId: reqRow.productId, variantId: null },
        });
        if (bal) {
          await tx.inventoryBalance.update({
            where: { id: bal.id },
            data: { availableQty: Math.max(0, bal.availableQty + reqRow.deltaQty) },
          });
        }
        await tx.stockMovement.create({
          data: {
            sellerId: reqRow.sellerId,
            warehouseId: reqRow.warehouseId,
            productId: reqRow.productId,
            movementType: "ADJUSTMENT",
            changeQty: reqRow.deltaQty,
            referenceId: reqRow.id,
            note,
          },
        });
      }
      return dec;
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `StockAdjustmentRequest:${updated.id}`,
      status: "SUCCESS",
      details: { decision, note },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Shipment Exception Cases (Damaged / Lost / Failed Delivery / RTO)
router.post("/exceptions", requirePermission("logistics.exceptions.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        orderId: z.string().min(1),
        shipmentId: z.string().optional(),
        exceptionType: z.enum(["FAILED_DELIVERY", "DAMAGED", "LOST", "RTO_PENDING", "SLA_BREACH"]),
        courierName: z.string().trim().max(100).optional(),
        awbNumber: z.string().trim().max(100).optional(),
        claimAmountInr: z.number().nonnegative().optional(),
        evidenceUrl: z.string().trim().optional(),
      })
      .parse(req.body);

    const created = await prisma.shipmentExceptionCase.create({
      data: {
        caseNumber: makeCode("SHP"),
        orderId: body.orderId,
        shipmentId: body.shipmentId ?? null,
        exceptionType: body.exceptionType,
        courierName: body.courierName ?? null,
        awbNumber: body.awbNumber ?? null,
        claimAmountInr: body.claimAmountInr ?? null,
        evidenceUrl: body.evidenceUrl ?? null,
        ownerId: req.user!.id,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/exceptions/:id", requirePermission("logistics.exceptions.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: z.enum(["OPEN", "INVESTIGATING", "CLAIM_FILED", "RESOLVED"]),
        resolutionNote: z.string().trim().max(1000).optional(),
      })
      .parse(req.body);

    const updated = await prisma.shipmentExceptionCase.update({
      where: { id: req.params.id },
      data: {
        status: body.status,
        resolutionNote: body.resolutionNote ?? undefined,
        ...(body.status === "RESOLVED" ? { resolvedAt: new Date() } : {}),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Stock Reconciliation Discrepancy Resolution
router.patch("/discrepancies/:id/resolve", requirePermission("warehouse.stock.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const { status, resolutionNote } = z
      .object({
        status: z.enum(["RESOLVED", "IGNORED"]),
        resolutionNote: z.string().trim().min(3).max(500),
      })
      .parse(req.body);

    const existing = await prisma.inventoryDiscrepancy.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Inventory discrepancy not found" });

    const updated = await prisma.inventoryDiscrepancy.update({
      where: { id: req.params.id },
      data: {
        status,
        resolvedNote: resolutionNote,
        resolvedAt: new Date(),
      },
    });
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `InventoryDiscrepancy:${updated.id}`,
      status: "SUCCESS",
      details: { status, resolutionNote },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
