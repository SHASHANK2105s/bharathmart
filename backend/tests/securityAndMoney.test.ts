import { describe, it, expect, afterEach } from "vitest";
import {
  toPaise,
  fromPaise,
  multiplyPaise,
  percentOfPaise,
  splitGstInclusivePaise,
  allocateProRataPaise,
  computeProRataItemRefundInr,
} from "../src/utils/money";
import {
  isBlockedIp,
  isSafeRemoteUrl,
  isSafeMediaOrUploadUrl,
} from "../src/utils/urlValidator";
import { getPaymentProvider } from "../src/modules/payments/paymentProviderFactory";

describe("Minor-unit (paise) money arithmetic", () => {
  it("converts between INR and paise without IEEE-754 float drift", () => {
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise(0.1) + toPaise(0.2)).toBe(30);
    expect(fromPaise(30)).toBe(0.3);
    expect(multiplyPaise(499.95, 3)).toBe(149985);
  });

  it("allocates pro-rata shares with exact remainder reconciliation", () => {
    const shares = allocateProRataPaise(1000, [1, 1, 1]);
    expect(shares).toEqual([333, 333, 334]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1000);
  });

  it("splits GST-inclusive price cleanly into taxable + GST paise", () => {
    const split = splitGstInclusivePaise(118000, 18);
    expect(split.taxablePaise).toBe(100000);
    expect(split.gstPaise).toBe(18000);
  });

  it("computes pro-rata net refund capped at remaining refundable order balance", () => {
    const netRefund = computeProRataItemRefundInr({
      itemUnitPriceInr: 1000,
      returnQty: 1,
      orderSubtotalInr: 2000,
      orderDiscountInr: 200,
      maxRefundableRemainingInr: 850,
    });
    expect(netRefund).toBe(850);

    const exactHalf = computeProRataItemRefundInr({
      itemUnitPriceInr: 1000,
      returnQty: 1,
      orderSubtotalInr: 2000,
      orderDiscountInr: 200,
    });
    expect(exactHalf).toBe(900);
    expect(percentOfPaise(100000, 5)).toBe(5000);
  });
});

describe("Enterprise SSRF & media URL validation", () => {
  it("blocks private, loopback, CGNAT, metadata, and IPv4-mapped IPv6 addresses", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.5.12")).toBe(true);
    expect(isBlockedIp("172.16.0.1")).toBe(true);
    expect(isBlockedIp("192.168.1.10")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:7f00:1")).toBe(true);
    expect(isBlockedIp("fc00::1")).toBe(true);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
  });

  it("rejects internal hosts, hex/integer IPs, and non-http(s) protocols", () => {
    expect(isSafeRemoteUrl("http://localhost:4000/hook").safe).toBe(false);
    expect(isSafeRemoteUrl("https://redis:6379").safe).toBe(false);
    expect(isSafeRemoteUrl("http://2130706433/admin").safe).toBe(false);
    expect(isSafeRemoteUrl("http://0x7f000001/").safe).toBe(false);
    expect(isSafeRemoteUrl("javascript:alert(1)").safe).toBe(false);
    expect(isSafeRemoteUrl("https://webhook.site/bharathmart-test").safe).toBe(true);
  });

  it("validates upload paths cleanly while blocking traversal", () => {
    expect(isSafeMediaOrUploadUrl("/uploads/catalog/cnc.jpg")).toBe(true);
    expect(isSafeMediaOrUploadUrl("/uploads/../etc/passwd")).toBe(false);
    expect(isSafeMediaOrUploadUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
  });
});

describe("Payment webhook production safeguards", () => {
  const prevEnv = process.env.NODE_ENV;
  const prevProvider = process.env.PAYMENT_PROVIDER;

  afterEach(() => {
    process.env.NODE_ENV = prevEnv;
    process.env.PAYMENT_PROVIDER = prevProvider;
  });

  it("rejects MockPaymentProvider webhooks in production mode", () => {
    process.env.NODE_ENV = "production";
    process.env.PAYMENT_PROVIDER = "mock";
    const provider = getPaymentProvider();
    expect(provider.verifyWebhookSignature("{}", { "x-webhook-signature": "any" })).toBe(false);
  });
});
