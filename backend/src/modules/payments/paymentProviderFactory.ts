import { CreatePaymentRequest, PaymentProvider, PaymentStatusSnapshot } from "./providers/PaymentProvider";
import { CashfreePaymentProvider } from "./providers/CashfreePaymentProvider";

class MockPaymentProvider implements PaymentProvider {
  async createPayment(request: CreatePaymentRequest) {
    return {
      provider: "mock" as const,
      orderId: request.orderId,
      amount: request.amount,
      currency: request.currency,
      status: "PAID",
      metadata: { mode: "mock" },
    };
  }

  async getPaymentStatus(providerOrderId: string): Promise<PaymentStatusSnapshot> {
    return {
      provider: "mock" as const,
      providerOrderId,
      status: "PAID",
      amount: 0,
      currency: "INR",
      raw: { providerOrderId },
    };
  }

  verifyWebhookSignature(): boolean {
    if (process.env.NODE_ENV === "production") {
      return false;
    }
    return (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";
  }
}

export function getPaymentProvider(): PaymentProvider {
  const providerName = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase();

  if (providerName === "cashfree") {
    return new CashfreePaymentProvider();
  }

  if (providerName === "razorpay") {
    return new MockPaymentProvider();
  }

  return new MockPaymentProvider();
}
