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

class UnsupportedGatewaySessionProvider implements PaymentProvider {
  constructor(private readonly reason: string) {}
  async createPayment(): Promise<never> {
    throw new Error(this.reason);
  }
  async getPaymentStatus(): Promise<never> {
    throw new Error(this.reason);
  }
  verifyWebhookSignature(): boolean {
    return false;
  }
}

export function getPaymentProvider(): PaymentProvider {
  const providerName = (process.env.PAYMENT_PROVIDER || "mock").toLowerCase().trim();

  if (providerName === "cashfree") {
    return new CashfreePaymentProvider();
  }

  if (providerName === "razorpay") {
    return new UnsupportedGatewaySessionProvider(
      "Cashfree session endpoints are inactive while PAYMENT_PROVIDER=razorpay; use /api/orders/checkout."
    );
  }

  if (process.env.NODE_ENV === "production") {
    return new UnsupportedGatewaySessionProvider(
      "Mock payment provider is disabled in production; configure PAYMENT_PROVIDER=cashfree or razorpay."
    );
  }

  return new MockPaymentProvider();
}
