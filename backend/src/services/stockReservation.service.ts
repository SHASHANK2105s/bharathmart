import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { checkBackInStock, checkLowStock } from "../utils/stockAlerts";
import { raiseOperationalAlert } from "./observability.service";

const DEFAULT_RESERVATION_TTL_MS = 15 * 60 * 1000;

export async function recordCheckoutReservationInTx(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    sellerId: string;
    orderId: string;
    productId: string;
    variantId?: string | null;
    offerId?: string | null;
    quantity: number;
    committedImmediately: boolean;
    ttlMs?: number;
  },
) {
  const defaultWh = await tx.warehouseLocation.findFirst({
    where: { sellerId: params.sellerId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });

  const expiresAt = new Date(Date.now() + (params.ttlMs ?? DEFAULT_RESERVATION_TTL_MS));
  const reservation = await tx.stockReservation.create({
    data: {
      userId: params.userId,
      productId: params.productId,
      variantId: params.variantId ?? null,
      offerId: params.offerId ?? null,
      warehouseId: defaultWh?.id ?? null,
      orderId: params.orderId,
      quantity: params.quantity,
      status: params.committedImmediately ? "COMMITTED" : "ACTIVE",
      expiresAt,
    },
  });

  if (defaultWh && !params.offerId) {
    const existingBal = await tx.inventoryBalance.findFirst({
      where: {
        warehouseId: defaultWh.id,
        productId: params.productId,
        variantId: params.variantId ?? null,
      },
    });

    if (existingBal) {
      await tx.inventoryBalance.update({
        where: { id: existingBal.id },
        data: {
          availableQty: Math.max(0, existingBal.availableQty - params.quantity),
          ...(params.committedImmediately ? {} : { reservedQty: existingBal.reservedQty + params.quantity }),
        },
      });
    }

    await tx.stockMovement.create({
      data: {
        sellerId: params.sellerId,
        warehouseId: defaultWh.id,
        productId: params.productId,
        variantId: params.variantId ?? null,
        changeQty: -params.quantity,
        movementType: params.committedImmediately ? "SALE" : "RESERVE",
        referenceId: params.orderId,
        note: params.committedImmediately
          ? `Order #${params.orderId.slice(-8)} immediate sale`
          : `Order #${params.orderId.slice(-8)} checkout reservation (15m hold)`,
      },
    });
  }

  return reservation;
}

export async function commitReservationsForOrder(orderId: string) {
  const active = await prisma.stockReservation.findMany({
    where: { orderId, status: "ACTIVE" },
  });
  if (active.length === 0) return 0;

  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { sellerId: true } });

  let committed = 0;
  for (const r of active) {
    const claimed = await prisma.stockReservation.updateMany({
      where: { id: r.id, status: "ACTIVE" },
      data: { status: "COMMITTED" },
    });
    if (claimed.count === 0) continue;
    committed += 1;

    if (r.warehouseId && !r.offerId) {
      const bal = await prisma.inventoryBalance.findFirst({
        where: { warehouseId: r.warehouseId, productId: r.productId, variantId: r.variantId ?? null },
      });
      if (bal) {
        await prisma.inventoryBalance.update({
          where: { id: bal.id },
          data: { reservedQty: Math.max(0, bal.reservedQty - r.quantity) },
        });
      }
      if (order) {
        await prisma.stockMovement.create({
          data: {
            sellerId: order.sellerId,
            warehouseId: r.warehouseId,
            productId: r.productId,
            variantId: r.variantId ?? null,
            changeQty: -r.quantity,
            movementType: "SALE",
            referenceId: orderId,
            note: `Reservation committed on payment confirmation (#${orderId.slice(-8)})`,
          },
        });
      }
    }
  }
  return committed;
}

export async function releaseReservationsForOrder(orderId: string, reason = "ORDER_CANCELLED") {
  const reservations = await prisma.stockReservation.findMany({
    where: { orderId, status: { in: ["ACTIVE", "COMMITTED"] } },
  });
  if (reservations.length === 0) return 0;

  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { sellerId: true } });
  let released = 0;
  for (const r of reservations) {
    const wasActive = r.status === "ACTIVE";
    const claimed = await prisma.stockReservation.updateMany({
      where: { id: r.id, status: r.status },
      data: { status: "RELEASED", releasedAt: new Date() },
    });
    if (claimed.count === 0) continue;
    released += 1;

    if (r.warehouseId && !r.offerId) {
      const bal = await prisma.inventoryBalance.findFirst({
        where: { warehouseId: r.warehouseId, productId: r.productId, variantId: r.variantId ?? null },
      });
      if (bal) {
        await prisma.inventoryBalance.update({
          where: { id: bal.id },
          data: {
            availableQty: bal.availableQty + r.quantity,
            ...(wasActive ? { reservedQty: Math.max(0, bal.reservedQty - r.quantity) } : {}),
          },
        });
      }
      if (order) {
        await prisma.stockMovement.create({
          data: {
            sellerId: order.sellerId,
            warehouseId: r.warehouseId,
            productId: r.productId,
            variantId: r.variantId ?? null,
            changeQty: r.quantity,
            movementType: "RELEASE",
            referenceId: orderId,
            note: `Stock released (${reason})`,
          },
        });
      }
    }
  }
  return released;
}

export async function expireStaleStockReservations(): Promise<{ expiredCount: number; cancelledOrders: number }> {
  const now = new Date();
  const stale = await prisma.stockReservation.findMany({
    where: { status: "ACTIVE", expiresAt: { lte: now } },
    take: 100,
  });

  let expiredCount = 0;
  const affectedOrderIds = new Set<string>();
  const restockedProductIds = new Set<string>();

  for (const r of stale) {
    const claimed = await prisma.stockReservation.updateMany({
      where: { id: r.id, status: "ACTIVE" },
      data: { status: "EXPIRED", releasedAt: now },
    });
    if (claimed.count === 0) continue;
    expiredCount += 1;
    restockedProductIds.add(r.productId);
    if (r.orderId) affectedOrderIds.add(r.orderId);

    // Restore stock atomically on Product/Variant/Offer and Warehouse balance
    await prisma.$transaction(async (tx) => {
      if (r.offerId) {
        await tx.productOffer.updateMany({
          where: { id: r.offerId },
          data: { stock: { increment: r.quantity } },
        });
      } else if (r.variantId) {
        await tx.productVariant.updateMany({
          where: { id: r.variantId },
          data: { stock: { increment: r.quantity } },
        });
      } else {
        await tx.product.updateMany({
          where: { id: r.productId, stock: { not: null } },
          data: { stock: { increment: r.quantity } },
        });
      }

      if (r.warehouseId && !r.offerId) {
        const bal = await tx.inventoryBalance.findFirst({
          where: { warehouseId: r.warehouseId, productId: r.productId, variantId: r.variantId ?? null },
        });
        if (bal) {
          await tx.inventoryBalance.update({
            where: { id: bal.id },
            data: {
              availableQty: bal.availableQty + r.quantity,
              reservedQty: Math.max(0, bal.reservedQty - r.quantity),
            },
          });
          const wh = await tx.warehouseLocation.findUnique({ where: { id: r.warehouseId }, select: { sellerId: true } });
          if (wh) {
            await tx.stockMovement.create({
              data: {
                sellerId: wh.sellerId,
                warehouseId: r.warehouseId,
                productId: r.productId,
                variantId: r.variantId ?? null,
                changeQty: r.quantity,
                movementType: "RELEASE",
                referenceId: r.orderId ?? r.id,
                note: "Reservation TTL expired — unpaid hold released",
              },
            });
          }
        }
      }
    });
  }

  let cancelledOrders = 0;
  for (const orderId of affectedOrderIds) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.status !== "PLACED") continue;
    const isUnpaidPending =
      order.paymentStatus.startsWith("razorpay_created:") ||
      order.paymentStatus.startsWith("cashfree_created:") ||
      order.paymentStatus === "upi_awaiting_payment" ||
      order.paymentStatus === "upi_pending";
    if (!isUnpaidPending) continue;

    const claimed = await prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id: order.id, status: "PLACED" },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          paymentStatus: "reservation_expired",
        },
      });
      if (updated.count === 0) return false;

      if (order.couponCode) {
        await tx.coupon.updateMany({
          where: { code: order.couponCode, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        });
      }

      if (order.redeemedLoyaltyPoints > 0) {
        const account = await tx.loyaltyAccount.findUnique({ where: { userId: order.buyerId } });
        if (account) {
          await tx.loyaltyAccount.update({
            where: { id: account.id },
            data: { balance: { increment: order.redeemedLoyaltyPoints } },
          });
          await tx.loyaltyTransaction.create({
            data: {
              accountId: account.id,
              type: "REDEEMED_CHECKOUT",
              points: order.redeemedLoyaltyPoints,
              note: `Refunded — reservation expired on order #${order.id.slice(-8)}`,
            },
          });
        }
      }
      return true;
    });
    if (claimed) cancelledOrders += 1;
  }

  for (const pid of restockedProductIds) {
    checkBackInStock(pid).catch(() => undefined);
    checkLowStock(pid).catch(() => undefined);
  }

  return { expiredCount, cancelledOrders };
}

export async function runInventoryExceptionScan(sellerId?: string) {
  const products = await prisma.product.findMany({
    where: {
      ...(sellerId ? { sellerId } : {}),
      stock: { not: null },
      status: { in: ["ACTIVE", "PENDING"] },
    },
    select: {
      id: true,
      name: true,
      sellerId: true,
      stock: true,
      lowStockThreshold: true,
      inventoryBalances: { where: { variantId: null }, select: { id: true, warehouseId: true, availableQty: true, reservedQty: true, damagedQty: true, reorderThreshold: true } },
    },
    take: 300,
  });

  let discrepancies = 0;
  for (const p of products) {
    if (p.inventoryBalances.length === 0) continue;
    const whTotal = p.inventoryBalances.reduce((s, b) => s + b.availableQty, 0);
    const catalogStock = p.stock ?? 0;

    if (whTotal !== catalogStock) {
      discrepancies += 1;
      await prisma.inventoryDiscrepancy.create({
        data: {
          sellerId: p.sellerId,
          warehouseId: p.inventoryBalances[0].warehouseId,
          productId: p.id,
          expectedQty: catalogStock,
          actualQty: whTotal,
          deltaQty: whTotal - catalogStock,
          reason: `Catalog stock (${catalogStock}) differs from sum of warehouse availableQty (${whTotal})`,
          status: "OPEN",
        },
      });
      await raiseOperationalAlert({
        alertKey: `INV_DISC_${p.id}`,
        category: "INVENTORY",
        severity: "MEDIUM",
        title: `Inventory Discrepancy: ${p.name}`,
        description: `Product.stock=${catalogStock} vs Warehouse total=${whTotal}`,
        entityType: "Product",
        entityId: p.id,
        drillDownPath: "/dashboard/seller?tab=inventory",
      });
    }
  }
  return { scanned: products.length, discrepancies };
}

export async function forecastDemandForSeller(sellerId: string) {
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [products, recentItems] = await Promise.all([
    prisma.product.findMany({
      where: { sellerId, status: "ACTIVE" },
      select: { id: true, name: true, stock: true, lowStockThreshold: true },
      take: 100,
    }),
    prisma.orderItem.findMany({
      where: {
        product: { sellerId },
        order: { createdAt: { gte: since30 }, status: { notIn: ["CANCELLED"] } },
      },
      select: { productId: true, quantity: true },
    }),
  ]);

  const sold30dMap = new Map<string, number>();
  for (const it of recentItems) {
    sold30dMap.set(it.productId, (sold30dMap.get(it.productId) || 0) + it.quantity);
  }

  return products.map((p) => {
    const unitsSold30d = sold30dMap.get(p.id) || 0;
    const avgDailyDemand = Number((unitsSold30d / 30).toFixed(2));
    const currentStock = p.stock ?? 0;
    const daysOfCover = avgDailyDemand > 0 ? Math.round(currentStock / avgDailyDemand) : currentStock > 0 ? 999 : 0;
    const forecastNext30d = Math.ceil(avgDailyDemand * 30);
    const threshold = p.lowStockThreshold ?? 5;
    const recommendedReorderQty = Math.max(0, forecastNext30d + threshold - currentStock);

    return {
      productId: p.id,
      name: p.name,
      currentStock,
      reorderThreshold: threshold,
      unitsSold30d,
      avgDailyDemand,
      forecastNext30d,
      daysOfCover,
      recommendedReorderQty,
      advisoryOnly: true,
      confidence: unitsSold30d >= 10 ? "HIGH" : unitsSold30d >= 3 ? "MEDIUM" : "LOW",
    };
  });
}
