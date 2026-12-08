import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  expireStaleStockReservations,
  forecastDemandForSeller,
  runInventoryExceptionScan,
} from "../services/stockReservation.service";

const router = Router();
router.use(requireAuth);

// Seller & Admin Inventory Exception Center + Reservations + Demand Advisory
router.get("/overview", requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    let sellerId: string | undefined;
    if (req.user!.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!seller) return res.status(404).json({ error: "Seller profile not found" });
      sellerId = seller.id;
    }

    const [reservations, discrepancies, forecast] = await Promise.all([
      prisma.stockReservation.findMany({
        where: sellerId
          ? { productId: { in: (await prisma.product.findMany({ where: { sellerId }, select: { id: true } })).map((p) => p.id) } }
          : undefined,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.inventoryDiscrepancy.findMany({
        where: sellerId ? { sellerId } : undefined,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      sellerId ? forecastDemandForSeller(sellerId) : Promise.resolve([]),
    ]);

    res.json({ reservations, discrepancies, forecast });
  } catch (err) {
    next(err);
  }
});

router.post("/expire-reservations", requireRole("ADMIN", "SUPER_ADMIN", "WAREHOUSE_MANAGER"), async (_req, res, next) => {
  try {
    const result = await expireStaleStockReservations();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/scan-discrepancies", requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    let sellerId: string | undefined;
    if (req.user!.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      sellerId = seller?.id;
    }
    const result = await runInventoryExceptionScan(sellerId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.patch("/discrepancies/:id/resolve", requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { resolvedNote } = z.object({ resolvedNote: z.string().trim().min(3).max(500) }).parse(req.body);
    const existing = await prisma.inventoryDiscrepancy.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Discrepancy not found" });

    if (req.user!.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!seller || seller.id !== existing.sellerId) return res.status(403).json({ error: "Forbidden" });
    }

    const updated = await prisma.inventoryDiscrepancy.update({
      where: { id: existing.id },
      data: { status: "RESOLVED", resolvedNote, resolvedAt: new Date() },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/bulk-update", requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const body = z
      .object({
        items: z
          .array(
            z.object({
              productId: z.string().min(1),
              stock: z.number().int().min(0),
              lowStockThreshold: z.number().int().min(0).optional(),
              note: z.string().max(200).optional(),
            }),
          )
          .min(1)
          .max(200),
      })
      .parse(req.body);

    const wh = await prisma.warehouseLocation.findFirst({
      where: { sellerId: seller.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });

    let updated = 0;
    await prisma.$transaction(async (tx) => {
      for (const item of body.items) {
        const prod = await tx.product.findUnique({ where: { id: item.productId } });
        if (!prod || prod.sellerId !== seller.id) continue;
        const delta = item.stock - (prod.stock ?? 0);
        await tx.product.update({
          where: { id: prod.id },
          data: {
            stock: item.stock,
            ...(item.lowStockThreshold !== undefined ? { lowStockThreshold: item.lowStockThreshold } : {}),
          },
        });
        if (wh) {
          const bal = await tx.inventoryBalance.findFirst({
            where: { warehouseId: wh.id, productId: prod.id, variantId: null },
          });
          if (bal) {
            await tx.inventoryBalance.update({
              where: { id: bal.id },
              data: {
                availableQty: item.stock,
                ...(item.lowStockThreshold !== undefined ? { reorderThreshold: item.lowStockThreshold } : {}),
              },
            });
          } else {
            await tx.inventoryBalance.create({
              data: {
                warehouseId: wh.id,
                productId: prod.id,
                availableQty: item.stock,
                reorderThreshold: item.lowStockThreshold ?? prod.lowStockThreshold ?? 5,
              },
            });
          }
          await tx.stockMovement.create({
            data: {
              sellerId: seller.id,
              warehouseId: wh.id,
              productId: prod.id,
              changeQty: delta,
              movementType: "RECONCILE",
              note: item.note || "Bulk stock update",
            },
          });
        }
        updated += 1;
      }
    });

    res.json({ ok: true, updated });
  } catch (err) {
    next(err);
  }
});

export default router;
