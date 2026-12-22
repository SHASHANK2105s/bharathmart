// Subscribe & Save billing job (Phase 6 — gap-analysis item #8). Daily
// sweep: finds every ACTIVE subscription due today or overdue, and
// attempts to place its next order. See subscribeAndSave.routes.ts for
// the buyer-facing create/pause/resume/cancel CRUD this acts on.
//
// This is the second scheduled job in this codebase, same node-cron
// pattern as jobs/boostExpiry.ts (Phase 1).

import cron from "node-cron";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";
import { chargeSavedToken, createRefund } from "../utils/paymentAdapter";
import { checkLowStock } from "../utils/stockAlerts";
import { withCronLease } from "../services/cronLock.service";
import { raiseOperationalAlert } from "../services/observability.service";

// Duplicated from order.routes.ts's own (unexported, route-file-local)
// helper rather than importing across a route file into a job — small
// enough that decoupling wins over reuse here.
function formatVariantLabel(attributes: Prisma.JsonValue): string {
  if (!attributes || typeof attributes !== "object" || Array.isArray(attributes)) return "";
  return Object.entries(attributes as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
}

function nextOrderDate(frequency: "WEEKLY" | "MONTHLY", from = new Date()): Date {
  const next = new Date(from);
  if (frequency === "WEEKLY") next.setDate(next.getDate() + 7);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

type DueSubscription = Prisma.SubscribeAndSaveGetPayload<{
  include: {
    product: { include: { seller: true } };
    buyer: true;
    savedPaymentMethod: true;
  };
}>;

// Records a failed attempt and skips to the NEXT cycle rather than
// retrying tomorrow — a permanently out-of-stock item or a dead card
// would otherwise retry (and notify the buyer) every single day forever.
// The buyer can always place the order manually in the meantime; this
// job only owns the automatic side of it.
async function recordFailure(sub: DueSubscription, reason: string) {
  await prisma.subscribeAndSave.update({
    where: { id: sub.id },
    data: { lastAttemptFailedAt: new Date(), lastAttemptError: reason, nextOrderAt: nextOrderDate(sub.frequency) },
  });
  notify({
    userId: sub.buyerId,
    type: "SUBSCRIBE_AND_SAVE_FAILED",
    message: `Your Subscribe & Save order for "${sub.product.name}" couldn't be placed: ${reason}. We'll try again next cycle — you can also order it manually anytime.`,
    link: "/dashboard/buyer",
  });
}

async function processOne(sub: DueSubscription) {
  if (sub.product.status !== "ACTIVE") {
    await recordFailure(sub, "This product is no longer available");
    return;
  }

  let price: number | null;
  let stock: number | null;
  let variantLabel = "";
  if (sub.variantId) {
    const variant = await prisma.productVariant.findUnique({ where: { id: sub.variantId } });
    if (!variant || variant.productId !== sub.productId) {
      await recordFailure(sub, "The selected variant is no longer available");
      return;
    }
    price = variant.priceFixed;
    stock = variant.stock;
    variantLabel = formatVariantLabel(variant.attributes);
  } else {
    price = sub.product.priceFixed;
    stock = sub.product.stock;
  }

  if (price == null) {
    await recordFailure(sub, "This product no longer has a fixed price");
    return;
  }
  if (stock == null || stock < sub.quantity) {
    await recordFailure(sub, "Out of stock");
    return;
  }

  const discountedUnitPrice = Math.round(price * 0.95 * 100) / 100;
  const amount = Math.round(discountedUnitPrice * sub.quantity * 100) / 100;
  const receipt = `subscribe_${sub.id}_${Date.now()}`;

  let paymentId: string;
  try {
    const charge = await chargeSavedToken(
      sub.buyer.razorpayCustomerId ?? "",
      sub.savedPaymentMethod.razorpayTokenId,
      amount,
      receipt,
      sub.buyer.email,
      sub.buyer.phone ?? ""
    );
    paymentId = charge.paymentId;
  } catch (err) {
    console.error(`Subscribe & Save charge failed for subscription ${sub.id}:`, err);
    await recordFailure(sub, "Payment couldn't be processed");
    return;
  }

  let order;
  try {
    order = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Same optimistic-stock-check-via-updateMany pattern as the main
      // checkout route — the earlier `stock < sub.quantity` check above
      // is just a cheap early-out; this is what actually prevents a race
      // against a concurrent sale of the last units.
      const decremented = sub.variantId
        ? await tx.productVariant.updateMany({ where: { id: sub.variantId, stock: { gte: sub.quantity } }, data: { stock: { decrement: sub.quantity } } })
        : await tx.product.updateMany({ where: { id: sub.productId, stock: { gte: sub.quantity } }, data: { stock: { decrement: sub.quantity } } });
      if (decremented.count === 0) throw new Error("OUT_OF_STOCK_RACE");

      const commissionPercent = sub.product.seller.commissionPercent ?? Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);
      const sellerPayoutAmount = Math.round(amount * (1 - commissionPercent / 100) * 100) / 100;

      const created = await tx.order.create({
        data: {
          buyerId: sub.buyerId,
          sellerId: sub.product.sellerId,
          addressId: sub.addressId,
          totalAmount: amount,
          paymentStatus: `razorpay_paid:${paymentId}`,
          paymentMethod: "ONLINE",
          razorpayPaymentId: paymentId,
          sellerPayoutAmount,
          platformCommission: amount - sellerPayoutAmount,
        },
      });
      await tx.orderItem.create({
        data: {
          orderId: created.id,
          productId: sub.productId,
          quantity: sub.quantity,
          price: discountedUnitPrice,
          hsnCode: sub.product.hsnCode,
          gstRatePercent: sub.product.gstRatePercent,
          variantId: sub.variantId,
          variantLabel: variantLabel || null,
        },
      });
      return created;
    });
  } catch (err) {
    let autoRefundStatus = "not_attempted";
    try {
      const ref = await createRefund(paymentId, amount);
      autoRefundStatus = `refunded:${ref.refundId}`;
    } catch (refundErr) {
      console.error(`Subscribe & Save automatic refund failed for payment ${paymentId}:`, refundErr);
      autoRefundStatus = "refund_failed";
    }
    console.error(`Subscribe & Save order creation failed AFTER a successful charge (payment ${paymentId}, ${autoRefundStatus}) for subscription ${sub.id}:`, err);
    await raiseOperationalAlert({
      alertKey: `SUB_SAVE_ORPHAN_CHARGE_${sub.id}_${paymentId}`,
      category: "REFUND",
      severity: autoRefundStatus.startsWith("refunded:") ? "HIGH" : "CRITICAL",
      title: `Subscribe & Save charged without order (Payment ${paymentId})`,
      description: `Subscription ${sub.id} charged ₹${amount} before stock race failure; auto-refund status: ${autoRefundStatus}.`,
      entityType: "SubscribeAndSave",
      entityId: sub.id,
      drillDownPath: "/admin?tab=reconciliation",
    });
    await recordFailure(
      sub,
      autoRefundStatus.startsWith("refunded:")
        ? "Item went out of stock during billing; your recurring charge was automatically refunded."
        : "Payment succeeded but the order couldn't be created — contact support referencing this subscription"
    );
    return;
  }

  await prisma.subscribeAndSave.update({
    where: { id: sub.id },
    data: { nextOrderAt: nextOrderDate(sub.frequency), lastOrderId: order.id, lastAttemptFailedAt: null, lastAttemptError: null },
  });

  notify({
    userId: sub.buyerId,
    type: "SUBSCRIBE_AND_SAVE_ORDER",
    message: `Your Subscribe & Save order for "${sub.product.name}" (₹${amount.toLocaleString("en-IN")}) has been placed.`,
    link: "/dashboard/buyer",
  });

  checkLowStock(sub.productId).catch(() => undefined);
}

export async function runSubscribeAndSaveBillingSweep() {
  const due = await prisma.subscribeAndSave.findMany({
    where: { status: "ACTIVE", nextOrderAt: { lte: new Date() } },
    include: { product: { include: { seller: true } }, buyer: true, savedPaymentMethod: true },
  });

  for (const sub of due) {
    await processOne(sub as DueSubscription).catch((err) => {
      console.error(`Unhandled error processing Subscribe & Save subscription ${sub.id}:`, err);
    });
  }
}

export function startSubscribeAndSaveBillingJob() {
  withCronLease("subscribe_and_save_billing", 30 * 60 * 1000, runSubscribeAndSaveBillingSweep).catch(() => undefined);
  cron.schedule("0 6 * * *", () => {
    withCronLease("subscribe_and_save_billing", 30 * 60 * 1000, runSubscribeAndSaveBillingSweep).catch(() => undefined);
  });
}

