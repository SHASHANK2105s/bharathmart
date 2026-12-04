export type CurrencyCode = "INR";

export interface PaymentCustomer {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
}

export interface CreatePaymentRequest {
  orderId: string;
  amount: number;
  currency: CurrencyCode;
  customer: PaymentCustomer;
  returnUrl?: string;
  notifyUrl?: string;
  metadata?: Record<string, string | number | boolean | null | undefined>;
}

export interface PaymentStatusSnapshot {
  provider: "cashfree" | "mock" | "razorpay";
  providerOrderId?: string;
  providerPaymentId?: string;
  status: string;
  amount?: number;
  currency?: CurrencyCode;
  raw?: unknown;
}

export interface PaymentProvider {
  createPayment(request: CreatePaymentRequest): Promise<{
    provider: "cashfree" | "mock" | "razorpay";
    orderId: string;
    amount: number;
    currency: CurrencyCode;
    paymentSessionId?: string;
    paymentUrl?: string;
    providerOrderId?: string;
    providerPaymentId?: string;
    status: string;
    metadata?: Record<string, unknown>;
  }>;
  getPaymentStatus(providerOrderId: string): Promise<PaymentStatusSnapshot>;
  verifyWebhookSignature(rawBody: string, signature: string, timestamp?: string): boolean;
}
