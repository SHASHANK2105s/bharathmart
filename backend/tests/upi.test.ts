import { describe, it, expect } from "vitest";
import { UPI_APPS, buildUpiLinks, validateUpiVpaSyntax } from "../src/utils/upi";
import { checkoutSchema } from "../src/schemas/checkout.schema";

describe("UPI Apps Catalog & VPA Validation", () => {
  it("exposes all major Indian UPI apps", () => {
    const ids = UPI_APPS.map((a) => a.id);
    expect(ids).toEqual(
      expect.arrayContaining(["gpay", "phonepe", "paytm", "bhim", "amazonpay", "cred", "whatsapp", "other"])
    );
  });

  it("validates valid VPAs and detects the PSP app and bank", () => {
    const gpay = validateUpiVpaSyntax("  User.Name@OKICICI ");
    expect(gpay.valid).toBe(true);
    expect(gpay.normalizedVpa).toBe("user.name@okicici");
    expect(gpay.appId).toBe("gpay");
    expect(gpay.appName).toBe("Google Pay");
    expect(gpay.bankName).toBe("ICICI Bank");
    expect(gpay.knownHandle).toBe(true);

    const phonepe = validateUpiVpaSyntax("9876543210@ybl");
    expect(phonepe.valid).toBe(true);
    expect(phonepe.appId).toBe("phonepe");
    expect(phonepe.appName).toBe("PhonePe");

    const paytm = validateUpiVpaSyntax("shop@paytm");
    expect(paytm.valid).toBe(true);
    expect(paytm.appId).toBe("paytm");

    const customBank = validateUpiVpaSyntax("buyer_01@mybank");
    expect(customBank.valid).toBe(true);
    expect(customBank.appId).toBe("other");
    expect(customBank.knownHandle).toBe(false);
  });

  it("rejects malformed UPI VPAs", () => {
    for (const bad of ["", "notanemail", "@okicici", "user@", "user..name@upi", "a@b", "bad user@upi"]) {
      const res = validateUpiVpaSyntax(bad);
      expect(res.valid, `expected "${bad}" to fail validation`).toBe(false);
    }
  });

  it("builds standard NPCI universal URI and app-specific intent URIs", () => {
    const links = buildUpiLinks({
      vpa: "technomart@okaxis",
      merchantName: "BharathMart",
      amount: 1499.5,
      transactionRef: "BM1234567890",
      note: "Order BM1234567890",
      appId: "phonepe",
    });

    expect(links.universalUri.startsWith("upi://pay?")).toBe(true);
    expect(links.universalUri).toContain("pa=technomart%40okaxis");
    expect(links.universalUri).toContain("am=1499.50");
    expect(links.universalUri).toContain("cu=INR");
    expect(links.universalUri).toContain("tr=BM1234567890");
    expect(links.intentUri.startsWith("phonepe://pay?")).toBe(true);
    expect(links.appLinks.gpay.startsWith("tez://upi/pay?")).toBe(true);
    expect(links.appLinks.paytm.startsWith("paytmmp://pay?")).toBe(true);
    expect(links.appLinks.bhim.startsWith("bhim://pay?")).toBe(true);
    expect(links.appLinks.cred.startsWith("credpay://upi/pay?")).toBe(true);
  });
});

describe("checkoutSchema — Amazon-style UPI fields", () => {
  const base = {
    items: [{ productId: "prod_1", quantity: 2 }],
    addressId: "addr_1",
  };

  it("accepts UPI_DIRECT with app intent fields", () => {
    const parsed = checkoutSchema.safeParse({
      ...base,
      paymentMethod: "UPI_DIRECT",
      upiApp: "gpay",
      upiFlow: "intent",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts UPI_DIRECT with VPA collect and saveUpi", () => {
    const parsed = checkoutSchema.safeParse({
      ...base,
      paymentMethod: "UPI_DIRECT",
      upiApp: "vpa",
      upiVpa: "customer@okicici",
      upiFlow: "collect",
      saveUpi: true,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.saveUpi).toBe(true);
      expect(parsed.data.upiFlow).toBe("collect");
    }
  });
});
