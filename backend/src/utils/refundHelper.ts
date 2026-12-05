import { prisma } from "../lib/prisma";
import { CashfreePaymentProvider } from "../modules/payments/providers/CashfreePaymentProvider";
import { createRefund } from "./paymentAdapter";
import { raiseOperationalAlert } from "../services/observability.service";

/**
 * Shared provider-aware refund dispatcher across Returns and Disputes.
 * Prevents calling Razorpay refunds on COD, UPI Direct UTRs, or Cashfree orders,
 * and explicitly reports gateway failures instead of silently marking orders refunded.
 */
export async function executeOrderRefund(params: {
  orderId: string;
  refundAmount: number;
  note?: string;
}): Promise<{ ok: boolean; paymentStatus: string; providerRef?: string; error?: string }> {
  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    select: {
      id: true,
      paymentMethod: true,
      razorpayPaymentId: true,
      paymentStatus: true,
    },
  });
  if (!order) return { ok: false, paymentStatus: "refund_failed", error: "Order not found" };

  const paymentRow = await prisma.payment.findUnique({
    where: { orderId: order.id },
    select: { id: true, provider: true, providerOrderId: true, providerPaymentId: true },
  });

  if (order.paymentMethod === "COD") {
    return { ok: true, paymentStatus: "cod_refund_manual" };
  }

  if (order.paymentStatus?.startsWith("upi_") || order.razorpayPaymentId?.startsWith("upi_")) {
    return { ok: true, paymentStatus: "upi_manual_refund_pending" };
  }

  if (paymentRow?.provider === "CASHFREE" || order.paymentStatus?.startsWith("cashfree_")) {
    try {
      const cf = new CashfreePaymentProvider();
      const cfOrderId = paymentRow?.providerOrderId || order.id;
      const cfRes = await cf.createRefund(cfOrderId, params.refundAmount, undefined, params.note);
      if (paymentRow) {
        await prisma.payment
          .update({ where: { id: paymentRow.id }, data: { status: "REFUNDED" } })
          .catch(() => undefined);
      }
      return { ok: true, paymentStatus: "cashfree_refunded", providerRef: cfRes.refundId };
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error(`Cashfree refund failed for order ${order.id}:`, err);
      await raiseOperationalAlert({
        alertKey: `REFUND_FAIL_${order.id}`,
        category: "REFUND",
        severity: "CRITICAL",
        title: `Cashfree Refund Failed for Order #${order.id.slice(-8)}`,
        description: msg.slice(0, 300),
        entityType: "Order",
        entityId: order.id,
        drillDownPath: "/admin?tab=reconciliation",
      });
      return { ok: false, paymentStatus: "refund_failed", error: msg };
    }
  }

  if (order.razorpayPaymentId) {
    try {
      await createRefund(order.razorpayPaymentId, params.refundAmount);
      if (paymentRow) {
        await prisma.payment
          .update({ where: { id: paymentRow.id }, data: { status: "REFUNDED" } })
          .catch(() => undefined);
      }
      return { ok: true, paymentStatus: "razorpay_refunded", providerRef: order.razorpayPaymentId };
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error(`Razorpay refund failed for order ${order.id}:`, err);
      await raiseOperationalAlert({
        alertKey: `REFUND_FAIL_${order.id}`,
        category: "REFUND",
        severity: "CRITICAL",
        title: `Razorpay Refund Failed for Order #${order.id.slice(-8)}`,
        description: msg.slice(0, 300),
        entityType: "Order",
        entityId: order.id,
        drillDownPath: "/admin?tab=reconciliation",
      });
      return { ok: false, paymentStatus: "refund_failed", error: msg };
    }
  }

  if (paymentRow) {
    await prisma.payment
      .update({ where: { id: paymentRow.id }, data: { status: "REFUNDED" } })
      .catch(() => undefined);
  }
  return { ok: true, paymentStatus: "mock_refunded" };
}
