import crypto from "crypto";
import { CreatePaymentRequest, PaymentProvider, PaymentStatusSnapshot } from "./PaymentProvider";

export interface CashfreeCreateOrderRequest {
  order_id: string;
  order_amount: number;
  order_currency: string;
  customer_details: {
    customer_id: string;
    customer_name?: string;
    customer_email?: string;
    customer_phone: string;
  };
  order_meta?: {
    return_url?: string;
    notify_url?: string;
  };
  order_note?: string;
}

export interface CashfreeCreateOrderResponse {
  order_id?: string;
  payment_session_id?: string;
  payment_session_url?: string;
  order_status?: string;
  order_amount?: number;
  order_currency?: string;
  cf_order_id?: string | number;
  payment_details?: {
    payment_id?: string;
    payment_status?: string;
  };
}

export interface CashfreePaymentItem {
  cf_payment_id?: string | number;
  order_id?: string;
  payment_status?: string;
  payment_amount?: number;
  payment_currency?: string;
  payment_message?: string;
  bank_reference?: string;
  payment_time?: string;
  payment_group?: string;
}

export class CashfreePaymentProvider implements PaymentProvider {
  getConfig() {
    return {
      clientId: (process.env.CASHFREE_CLIENT_ID || "").trim(),
      clientSecret: (process.env.CASHFREE_CLIENT_SECRET || "").trim(),
      environment: (process.env.CASHFREE_ENVIRONMENT || "sandbox").toLowerCase().trim(),
      // Cashfree official PG API version defaults to modern 2023-08-01 (configurable)
      apiVersion: (process.env.CASHFREE_API_VERSION || "2023-08-01").trim(),
      returnUrl:
        process.env.CASHFREE_RETURN_URL ||
        `${(process.env.FRONTEND_URL || "https://bharathmart.up.railway.app").replace(/\/$/, "")}/checkout?order_id={order_id}`,
      notifyUrl:
        process.env.CASHFREE_NOTIFY_URL ||
        `${(process.env.PRODUCTION_DOMAIN_URL || process.env.PUBLIC_ASSET_BASE_URL || "https://bharathmart.up.railway.app").replace(/\/$/, "")}/api/payments/webhook`,
    };
  }

  getEnvironment(): "sandbox" | "production" {
    return this.getConfig().environment === "production" ? "production" : "sandbox";
  }

  static sanitizeOrderId(id: string): string {
    const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (cleaned.length < 3) {
      return `cf_${cleaned}_${Date.now()}`.slice(0, 45);
    }
    return cleaned.slice(0, 45);
  }

  static sanitizeCustomerId(id: string): string {
    const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, "_");
    if (cleaned.length < 3) {
      return `cust_${cleaned}`.slice(0, 50);
    }
    return cleaned.slice(0, 50);
  }

  static sanitizePhone(phone?: string | null): string {
    if (!phone) return "";
    const digits = phone.replace(/\D/g, "");
    if (digits.length >= 10) {
      return digits.slice(-10);
    }
    return digits;
  }

  buildCreateOrderRequest(request: CreatePaymentRequest): CashfreeCreateOrderRequest {
    const sanitizedOrderId = CashfreePaymentProvider.sanitizeOrderId(request.orderId);
    const sanitizedCustomerId = CashfreePaymentProvider.sanitizeCustomerId(request.customer.id || "guest_buyer");
    const sanitizedPhone = CashfreePaymentProvider.sanitizePhone(request.customer.phone);

    if (!sanitizedPhone || sanitizedPhone.length !== 10) {
      throw new Error("A valid 10-digit phone number is required for Cashfree payments.");
    }

    const config = this.getConfig();
    const returnUrl = request.returnUrl || config.returnUrl;
    const notifyUrl = request.notifyUrl || config.notifyUrl;

    return {
      order_id: sanitizedOrderId,
      order_amount: Number(request.amount.toFixed(2)),
      order_currency: request.currency || "INR",
      customer_details: {
        customer_id: sanitizedCustomerId,
        customer_name: (request.customer.name || "Valued Customer").slice(0, 100),
        customer_email: request.customer.email ? request.customer.email.slice(0, 100) : undefined,
        customer_phone: sanitizedPhone,
      },
      order_meta: {
        return_url: returnUrl || undefined,
        notify_url: notifyUrl || undefined,
      },
      order_note: "TechnoMart Order Checkout",
    };
  }

  buildHeaders() {
    const config = this.getConfig();
    return {
      "x-client-id": config.clientId,
      "x-client-secret": config.clientSecret,
      "x-api-version": config.apiVersion,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
  }

  private getBaseUrl(): string {
    return this.getEnvironment() === "production" ? "https://api.cashfree.com" : "https://sandbox.cashfree.com";
  }

  async createPayment(request: CreatePaymentRequest): Promise<{
    provider: "cashfree" | "mock" | "razorpay";
    orderId: string;
    amount: number;
    currency: "INR";
    paymentSessionId?: string;
    paymentUrl?: string;
    providerOrderId?: string;
    providerPaymentId?: string;
    status: string;
    metadata?: Record<string, unknown>;
  }> {
    const config = this.getConfig();
    if (!config.clientId || !config.clientSecret) {
      throw new Error("Cashfree credentials are not configured. Set CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET.");
    }

    const payload = this.buildCreateOrderRequest(request);

    const response = await fetch(`${this.getBaseUrl()}/pg/orders`, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      let parsedError: Record<string, unknown> | null = null;
      try {
        parsedError = JSON.parse(errorText);
      } catch {}
      const message =
        (parsedError?.message as string) ||
        (parsedError?.error as string) ||
        `Cashfree order creation failed with status ${response.status}: ${errorText}`;
      throw new Error(message);
    }

    const data = (await response.json()) as CashfreeCreateOrderResponse;
    const resolvedOrderId = data.order_id || payload.order_id;

    return {
      provider: "cashfree" as const,
      orderId: resolvedOrderId,
      amount: Number(data.order_amount ?? payload.order_amount),
      currency: (data.order_currency as "INR") || "INR",
      paymentSessionId: data.payment_session_id,
      paymentUrl: data.payment_session_url,
      providerOrderId: resolvedOrderId,
      providerPaymentId: data.payment_details?.payment_id,
      status: data.order_status || "ACTIVE",
      metadata: {
        paymentSessionId: data.payment_session_id,
        paymentSessionUrl: data.payment_session_url,
        cfOrderId: data.cf_order_id ? String(data.cf_order_id) : undefined,
      },
    };
  }

  async getPaymentStatus(providerOrderId: string): Promise<PaymentStatusSnapshot> {
    const config = this.getConfig();
    if (!config.clientId || !config.clientSecret) {
      throw new Error("Cashfree credentials are not configured. Set CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET.");
    }

    const sanitizedOrderId = CashfreePaymentProvider.sanitizeOrderId(providerOrderId);

    // 1. Fetch order details from /pg/orders/{order_id}
    const orderRes = await fetch(`${this.getBaseUrl()}/pg/orders/${encodeURIComponent(sanitizedOrderId)}`, {
      method: "GET",
      headers: this.buildHeaders(),
    });

    if (!orderRes.ok) {
      const errorText = await orderRes.text();
      throw new Error(`Cashfree status fetch failed: ${orderRes.status} ${errorText}`);
    }

    const orderData = (await orderRes.json()) as {
      order_id?: string;
      order_status?: string;
      order_amount?: number;
      order_currency?: string;
      cf_order_id?: string | number;
    };

    // 2. Fetch specific payment attempts from /pg/orders/{order_id}/payments
    let payments: CashfreePaymentItem[] = [];
    try {
      const paymentsRes = await fetch(
        `${this.getBaseUrl()}/pg/orders/${encodeURIComponent(sanitizedOrderId)}/payments`,
        {
          method: "GET",
          headers: this.buildHeaders(),
        }
      );
      if (paymentsRes.ok) {
        payments = (await paymentsRes.json()) as CashfreePaymentItem[];
      }
    } catch {
      // Non-fatal if payments endpoint is temporarily unreachable; rely on order status
    }

    const successfulPayment = payments.find((p) => (p.payment_status || "").toUpperCase() === "SUCCESS");
    const failedPayment = payments.find((p) =>
      ["FAILED", "USER_DROPPED", "CANCELLED"].includes((p.payment_status || "").toUpperCase())
    );
    const pendingPayment = payments.find((p) => (p.payment_status || "").toUpperCase() === "PENDING");

    let normalizedStatus = "PENDING";
    if (orderData.order_status === "PAID" || successfulPayment) {
      normalizedStatus = "PAID";
    } else if (orderData.order_status === "EXPIRED" || (!pendingPayment && failedPayment)) {
      normalizedStatus = failedPayment?.payment_status?.toUpperCase() === "USER_DROPPED" ? "CANCELLED" : "FAILED";
    } else if (orderData.order_status === "ACTIVE") {
      normalizedStatus = "PENDING";
    }

    const chosenPayment = successfulPayment || failedPayment || pendingPayment || payments[0];
    const providerPaymentId = chosenPayment?.cf_payment_id ? String(chosenPayment.cf_payment_id) : undefined;

    return {
      provider: "cashfree" as const,
      providerOrderId: orderData.order_id || sanitizedOrderId,
      providerPaymentId,
      status: normalizedStatus,
      amount: Number(chosenPayment?.payment_amount ?? orderData.order_amount ?? 0),
      currency: (orderData.order_currency as "INR") || "INR",
      raw: { order: orderData, payments },
    };
  }

  verifyWebhookSignature(rawBody: string, signature: string, timestamp?: string): boolean {
    const clientSecret = process.env.CASHFREE_CLIENT_SECRET;
    if (!clientSecret || !signature) return false;
    const isProd = process.env.NODE_ENV === "production";

    try {
      // 1. Official Cashfree PG Webhook verification:
      // Signed payload is timestamp + rawBody, HMAC-SHA256 hashed with clientSecret, Base64 encoded
      if (timestamp) {
        if (isProd) {
          const parsedTs = Number(timestamp);
          const tsMs = timestamp.length <= 10 ? parsedTs * 1000 : parsedTs;
          if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
            return false;
          }
        }
        const payloadToSign = timestamp + rawBody;
        const expectedBase64 = crypto.createHmac("sha256", clientSecret).update(payloadToSign).digest("base64");
        const a = Buffer.from(expectedBase64);
        const b = Buffer.from(signature);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          return true;
        }
      }

      if (isProd) {
        return false;
      }

      // 2. Dev/test fallback: rawBody alone in Base64
      const expectedRawBase64 = crypto.createHmac("sha256", clientSecret).update(rawBody).digest("base64");
      const c = Buffer.from(expectedRawBase64);
      const d = Buffer.from(signature);
      if (c.length === d.length && crypto.timingSafeEqual(c, d)) {
        return true;
      }

      // 3. Dev/test fallback: rawBody alone in Hex
      const expectedHex = crypto.createHmac("sha256", clientSecret).update(rawBody).digest("hex");
      const e = Buffer.from(expectedHex);
      const f = Buffer.from(signature);
      if (e.length === f.length && crypto.timingSafeEqual(e, f)) {
        return true;
      }

      return false;
    } catch {
      return false;
    }
  }

  async createRefund(
    orderId: string,
    amount: number,
    refundId?: string,
    note?: string
  ): Promise<{ refundId: string; status: string; raw?: unknown }> {
    const config = this.getConfig();
    if (!config.clientId || !config.clientSecret) {
      throw new Error("Cashfree credentials are not configured. Set CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET.");
    }

    const sanitizedOrderId = CashfreePaymentProvider.sanitizeOrderId(orderId);
    const finalRefundId =
      refundId || `rfnd_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`.slice(0, 40);

    const response = await fetch(`${this.getBaseUrl()}/pg/orders/${encodeURIComponent(sanitizedOrderId)}/refunds`, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({
        refund_amount: Number(amount.toFixed(2)),
        refund_id: finalRefundId,
        refund_note: note || "Merchant initiated refund",
        refund_speed: "STANDARD",
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Cashfree refund failed: ${response.status} ${errText}`);
    }

    const data = (await response.json()) as {
      refund_id?: string;
      cf_refund_id?: string | number;
      refund_status?: string;
    };

    return {
      refundId: data.refund_id || (data.cf_refund_id ? String(data.cf_refund_id) : finalRefundId),
      status: data.refund_status || "PENDING",
      raw: data,
    };
  }

  async createUpiSession(
    paymentSessionId: string,
    options: { channel: "link" | "collect" | "qrcode"; upiId?: string }
  ): Promise<{
    channel: "link" | "collect" | "qrcode";
    action?: string;
    cfPaymentId?: string;
    payload?: {
      gpay?: string;
      phonepe?: string;
      paytm?: string;
      bhim?: string;
      default?: string;
      qrcode?: string;
    };
    raw?: unknown;
  }> {
    const config = this.getConfig();
    if (!config.clientId || !config.clientSecret) {
      throw new Error("Cashfree credentials are not configured. Set CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET.");
    }

    const response = await fetch(`${this.getBaseUrl()}/pg/orders/sessions`, {
      method: "POST",
      headers: this.buildHeaders(),
      body: JSON.stringify({
        payment_session_id: paymentSessionId,
        payment_method: {
          upi: {
            channel: options.channel,
            ...(options.upiId ? { upi_id: options.upiId } : {}),
          },
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Cashfree UPI session failed: ${response.status} ${errText}`);
    }

    const data = (await response.json()) as {
      action?: string;
      cf_payment_id?: string | number;
      data?: {
        payload?: {
          gpay?: string;
          phonepe?: string;
          paytm?: string;
          bhim?: string;
          default?: string;
          qrcode?: string;
        };
      };
    };

    return {
      channel: options.channel,
      action: data.action,
      cfPaymentId: data.cf_payment_id ? String(data.cf_payment_id) : undefined,
      payload: data.data?.payload,
      raw: data,
    };
  }
}
