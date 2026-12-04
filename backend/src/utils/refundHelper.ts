import { prisma } from "../lib/prisma";
import { CashfreePaymentProvider } from "../modules/payments/providers/CashfreePaymentProvider";
import { createRefund } from "./paymentAdapter";

/**
 * Shared provider-aware refund dispatcher across Returns and Disputes.
 * Prevents calling Razorpay refunds on COD, UPI Direct UTRs, or Cashfree orders.
 */
export async function executeOrderRefund(params: {
  orderId: string;
  refundAmount: number;
  note?: string;
}): Promise<{ paymentStatus: string; providerRef?: string }> {
  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    select: {
      id: true,
      paymentMethod: true,
      razorpayPaymentId: true,
      paymentStatus: true,
    },
  });
  if (!order) return { paymentStatus: "refund_failed" };

  const paymentRow = await prisma.payment.findUnique({
    where: { orderId: order.id },
    select: { id: true, provider: true, providerOrderId: true, providerPaymentId: true },
  });

  if (order.paymentMethod === "COD") {
    return { paymentStatus: "cod_refund_manual" };
  }

  if (
    order.paymentStatus?.startsWith("upi_") ||
    order.razorpayPaymentId?.startsWith("upi_")
  ) {
    return { paymentStatus: "upi_manual_refund_pending" };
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
      return { paymentStatus: "cashfree_refunded", providerRef: cfRes.refundId };
    } catch (err) {
      console.error(`Cashfree refund failed for order ${order.id}:`, err);
      return { paymentStatus: "refund_failed" };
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
      return { paymentStatus: "razorpay_refunded", providerRef: order.razorpayPaymentId };
    } catch (err) {
      console.error(`Razorpay refund failed for order ${order.id}:`, err);
      return { paymentStatus: "refund_failed" };
    }
  }

  if (paymentRow) {
    await prisma.payment
      .update({ where: { id: paymentRow.id }, data: { status: "REFUNDED" } })
      .catch(() => undefined);
  }
  return { paymentStatus: "mock_refunded" };
}
