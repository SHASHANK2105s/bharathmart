import { test } from "vitest";
import assert from "node:assert/strict";
import crypto from "crypto";
import { CashfreePaymentProvider } from "../src/modules/payments/providers/CashfreePaymentProvider";
import { getPaymentProvider } from "../src/modules/payments/paymentProviderFactory";
import { createPaymentOrder, verifyPaymentSignature, verifyWebhookSignature } from "../src/utils/paymentAdapter";

test("Cashfree provider builds a server-only request payload and marks sandbox mode", () => {
  process.env.CASHFREE_CLIENT_ID = "test-client-id";
  process.env.CASHFREE_CLIENT_SECRET = "test-client-secret";
  process.env.CASHFREE_ENVIRONMENT = "sandbox";
  process.env.CASHFREE_API_VERSION = "2023-08-01";

  const provider = new CashfreePaymentProvider();
  const payload = provider.buildCreateOrderRequest({
    orderId: "BH-1001",
    amount: 1499,
    currency: "INR",
    customer: { id: "buyer-1", email: "buyer@example.com", phone: "+91 99999 88888" },
    returnUrl: "https://technomart.up.railway.app/checkout?order_id={order_id}",
    notifyUrl: "https://technomart-api.up.railway.app/api/payments/webhook",
  });

  assert.equal(payload.order_id, "BH-1001");
  assert.equal(payload.order_amount, 1499);
  assert.equal(payload.order_currency, "INR");
  assert.equal(payload.customer_details.customer_phone, "9999988888");
  assert.equal(payload.customer_details.customer_email, "buyer@example.com");
  assert.equal(provider.getEnvironment(), "sandbox");
  assert.equal(provider.getConfig().clientId, "test-client-id");
  assert.equal(provider.getConfig().clientSecret, "test-client-secret");
  assert.ok(!JSON.stringify(payload).includes("test-client-secret"));
});

test("Cashfree sanitizes order ID length and characters within 45 chars", () => {
  const superLongOrderId = "technomart_cmuexyz1234567890abcdefghijklmnop_1791888450736";
  const sanitized = CashfreePaymentProvider.sanitizeOrderId(superLongOrderId);
  assert.ok(sanitized.length <= 45);
  assert.ok(/^[a-zA-Z0-9_-]+$/.test(sanitized));
});

test("Cashfree sanitizes phone number into 10 digits", () => {
  assert.equal(CashfreePaymentProvider.sanitizePhone("+91 98765 43210"), "9876543210");
  assert.equal(CashfreePaymentProvider.sanitizePhone("09876543210"), "9876543210");
  assert.equal(CashfreePaymentProvider.sanitizePhone("9876543210"), "9876543210");
  assert.equal(CashfreePaymentProvider.sanitizePhone(""), "");
});

test("Cashfree rejects order creation when phone number is missing or invalid", () => {
  const provider = new CashfreePaymentProvider();
  assert.throws(
    () =>
      provider.buildCreateOrderRequest({
        orderId: "BH-1002",
        amount: 500,
        currency: "INR",
        customer: { id: "buyer-2", email: "buyer2@example.com", phone: "123" },
      }),
    /10-digit phone number is required/
  );
});

test("Cashfree webhook signature verification verifies timestamp + rawBody Base64 HMAC-SHA256", () => {
  process.env.CASHFREE_CLIENT_SECRET = "my_secret_key_12345";
  const provider = new CashfreePaymentProvider();

  const timestamp = "1728819200000";
  const rawBody = JSON.stringify({
    data: {
      order: { order_id: "order_123" },
      payment: { cf_payment_id: "cf_pay_999", payment_status: "SUCCESS" },
    },
    type: "PAYMENT_SUCCESS_WEBHOOK",
  });

  const validSignature = crypto
    .createHmac("sha256", "my_secret_key_12345")
    .update(timestamp + rawBody)
    .digest("base64");

  assert.equal(provider.verifyWebhookSignature(rawBody, validSignature, timestamp), true);

  // Altered payload must fail
  assert.equal(provider.verifyWebhookSignature(rawBody + "tampered", validSignature, timestamp), false);

  // Altered timestamp must fail
  assert.equal(provider.verifyWebhookSignature(rawBody, validSignature, "1728819299999"), false);

  // Incorrect secret must fail
  const wrongSignature = crypto
    .createHmac("sha256", "wrong_secret")
    .update(timestamp + rawBody)
    .digest("base64");
  assert.equal(provider.verifyWebhookSignature(rawBody, wrongSignature, timestamp), false);
});

test("Payment provider factory returns Cashfree provider when configured", () => {
  process.env.PAYMENT_PROVIDER = "cashfree";
  const provider = getPaymentProvider();
  assert.ok(provider instanceof CashfreePaymentProvider);
});

test("Payment provider factory returns Mock provider when configured as mock", () => {
  process.env.PAYMENT_PROVIDER = "mock";
  const provider = getPaymentProvider();
  assert.equal(provider.constructor.name, "MockPaymentProvider");
});

test("Payment adapter creates mock payment order cleanly when provider is mock", async () => {
  process.env.PAYMENT_PROVIDER = "mock";
  const result = await createPaymentOrder(1500, "receipt_mock_123");
  assert.equal(result.provider, "mock");
  assert.equal(result.amount, 1500);
  assert.equal(result.currency, "INR");
  assert.ok(result.orderId.startsWith("mock_"));
});
