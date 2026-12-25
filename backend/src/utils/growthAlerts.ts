import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";

/**
 * Triggers in-app PRICE_DROP notifications to buyers who wishlisted
 * or saved a product whose price decreased.
 */
export async function notifyWishlistersOnPriceDrop(
  productId: string,
  productName: string,
  oldPrice: number,
  newPrice: number
): Promise<number> {
  if (!(oldPrice > 0 && newPrice > 0 && newPrice < oldPrice)) return 0;
  const dropPct = Math.round(((oldPrice - newPrice) / oldPrice) * 100);
  if (dropPct < 1) return 0;

  const [wishlisters, savedCartUsers, priceAlerts] = await Promise.all([
    prisma.wishlistItem.findMany({ where: { productId }, select: { buyerId: true } }),
    prisma.cartItem.findMany({
      where: { productId, savedForLater: true },
      select: { cart: { select: { userId: true } } },
    }),
    prisma.stockAlert.findMany({
      where: {
        productId,
        priceDropTarget: { not: null },
        OR: [{ priceDropNotifiedAt: null }, { priceDropNotifiedAt: { lt: new Date(Date.now() - 24 * 3600 * 1000) } }],
      },
      select: { id: true, userId: true, priceDropTarget: true },
    }),
  ]);

  const eligiblePriceAlertIds: string[] = [];
  const priceAlertUserIds: string[] = [];
  for (const pa of priceAlerts) {
    if (pa.priceDropTarget == null || newPrice <= pa.priceDropTarget) {
      eligiblePriceAlertIds.push(pa.id);
      priceAlertUserIds.push(pa.userId);
    }
  }

  const userIds = Array.from(
    new Set([
      ...wishlisters.map((w) => w.buyerId),
      ...savedCartUsers.map((c) => c.cart.userId),
      ...priceAlertUserIds,
    ])
  );
  if (userIds.length === 0) return 0;

  if (eligiblePriceAlertIds.length > 0) {
    await prisma.stockAlert
      .updateMany({ where: { id: { in: eligiblePriceAlertIds } }, data: { priceDropNotifiedAt: new Date() } })
      .catch(() => undefined);
  }

  const message = `Price Drop (${dropPct}% off): "${productName}" dropped from ₹${oldPrice.toLocaleString("en-IN")} to ₹${newPrice.toLocaleString("en-IN")}.`;
  let sent = 0;
  for (const userId of userIds.slice(0, 200)) {
    const pref = await prisma.notificationPreference.findUnique({
      where: { userId_category: { userId, category: "PRICE_DROP" } },
    });
    if (pref && !pref.pushEnabled) continue;

    await notify({
      userId,
      type: "PRICE_DROP",
      message,
      link: `/products/${productId}`,
    }).catch(() => undefined);
    sent++;
  }
  return sent;
}

/**
 * Scans active carts idle for > thresholdHours (default 24h) and sends at most
 * one reminder per 72 hours per user/cart.
 */
export async function scanAndNotifyAbandonedCarts(thresholdHours = 24): Promise<{
  scanned: number;
  remindersSent: number;
}> {
  const cutoff = new Date(Date.now() - thresholdHours * 3600 * 1000);
  const cooldownCutoff = new Date(Date.now() - 72 * 3600 * 1000);

  const staleCarts = await prisma.cart.findMany({
    where: {
      items: { some: { savedForLater: false, updatedAt: { lte: cutoff } } },
    },
    include: {
      user: { select: { id: true, name: true, isBanned: true, deletedAt: true } },
      items: {
        where: { savedForLater: false },
        include: {
          product: { select: { id: true, name: true, priceFixed: true, priceMin: true } },
          variant: { select: { priceFixed: true } },
        },
      },
    },
    take: 100,
  });

  let remindersSent = 0;
  for (const cart of staleCarts) {
    if (!cart.user || cart.user.isBanned || cart.user.deletedAt || cart.items.length === 0) continue;

    const recentLog = await prisma.abandonedCartReminderLog.findFirst({
      where: { cartId: cart.id, sentAt: { gte: cooldownCutoff } },
    });
    if (recentLog) continue;

    const pref = await prisma.notificationPreference.findUnique({
      where: { userId_category: { userId: cart.userId, category: "WORKFLOW_NOTIFICATION" } },
    });
    if (pref && !pref.pushEnabled) continue;

    const cartValue = cart.items.reduce((sum, item) => {
      const unit = item.variant?.priceFixed ?? item.product.priceFixed ?? item.product.priceMin ?? 0;
      return sum + unit * item.quantity;
    }, 0);

    await prisma.abandonedCartReminderLog.create({
      data: {
        userId: cart.userId,
        cartId: cart.id,
        itemCount: cart.items.length,
        cartValueInr: cartValue,
        channel: "IN_APP_EMAIL",
      },
    });

    await notify({
      userId: cart.userId,
      type: "WORKFLOW_NOTIFICATION",
      message: `Items in your BharathMart cart are waiting (${cart.items.length} item(s) worth ₹${Math.round(cartValue).toLocaleString("en-IN")}).`,
      link: "/cart",
    }).catch(() => undefined);

    remindersSent++;
  }

  return { scanned: staleCarts.length, remindersSent };
}
