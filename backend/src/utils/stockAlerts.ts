// Stock alerts (Phase 6 — gap-analysis items #8/#9): "notify me when back
// in stock" for buyers, and a low-stock heads-up to the seller. Both
// triggered from the same two real stock-increasing/decreasing moments in
// this codebase: checkout (decrements — see order.routes.ts) and the
// cancellation-restock path (increments — also order.routes.ts). A third
// trigger, admin product approval (PENDING -> ACTIVE), covers a seller
// editing their own stock count back up, since editing a listing here
// always re-sends it through moderation (see product.routes.ts's PUT
// /:id) — see checkBackInStock's own comment for why that's called from
// admin.routes.ts too, not just order.routes.ts.

import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";

// Called with a product's CURRENT stock right after it increased (a
// cancellation restocked it, or a seller's edit was just approved).
// Notifies every buyer with a pending StockAlert on this product, then
// marks each notified — see StockAlert.notifiedAt's schema comment for
// why rows are marked inert rather than deleted.
export async function checkBackInStock(productId: string) {
  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { variants: true },
    });
    if (!product) return;

    // In stock if the base product itself has stock, OR (for a
    // variant product, where Product.stock is informational-only — see
    // that field's own schema comment) any variant does.
    const inStock = (product.stock ?? 0) > 0 || product.variants.some((v) => v.stock > 0);
    if (!inStock) return;

    const pending = await prisma.stockAlert.findMany({ where: { productId, notifiedAt: null } });
    if (pending.length === 0) return;

    await prisma.stockAlert.updateMany({ where: { id: { in: pending.map((a) => a.id) } }, data: { notifiedAt: new Date() } });
    for (const alert of pending) {
      notify({
        userId: alert.userId,
        type: "BACK_IN_STOCK",
        message: `${product.name} is back in stock.`,
        link: `/product/${product.id}`,
      });
    }
  } catch (err) {
    console.error(`Failed to process back-in-stock alerts for product ${productId}:`, err);
  }
}

// Called with a product's stock right after it DECREASED (an order was
// placed). Fires once per "episode" of being low — lowStockNotifiedAt
// guards against re-notifying the seller on every single subsequent order
// while stock sits below the threshold; it's cleared again once stock is
// restocked back above the threshold (see clearLowStockFlagIfRestocked
// below, called from the same two increment sites checkBackInStock is).
export async function checkLowStock(productId: string) {
  try {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { seller: { select: { userId: true } } },
    });
    if (!product || product.stock == null) return; // unlimited-stock listing, no such thing as "low"
    if (product.stock > product.lowStockThreshold) return;
    if (product.lowStockNotifiedAt) return; // already alerted for this episode

    await prisma.product.update({ where: { id: productId }, data: { lowStockNotifiedAt: new Date() } });
    notify({
      userId: product.seller.userId,
      type: "LOW_STOCK",
      message: `${product.name} is running low — ${product.stock} left (threshold: ${product.lowStockThreshold}).`,
      link: "/dashboard/seller",
    });
  } catch (err) {
    console.error(`Failed to process low-stock alert for product ${productId}:`, err);
  }
}

export async function clearLowStockFlagIfRestocked(productId: string) {
  try {
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { stock: true, lowStockThreshold: true, lowStockNotifiedAt: true } });
    if (!product || product.stock == null || !product.lowStockNotifiedAt) return;
    if (product.stock > product.lowStockThreshold) {
      await prisma.product.update({ where: { id: productId }, data: { lowStockNotifiedAt: null } });
    }
  } catch (err) {
    console.error(`Failed to clear low-stock flag for product ${productId}:`, err);
  }
}

