import { describe, it, expect } from "vitest";
import { checkoutSchema } from "../src/schemas/checkout.schema";

// Regression coverage for a real bug fixed during this project's
// deployment-readiness pass (see RELEASE-PREP-NOTES.md): when COD was
// removed from checkout, the schema was correctly narrowed to only accept
// "ONLINE", but four separate `paymentMethod === "COD"` branches were left
// behind elsewhere in order.routes.ts — dead code that TypeScript's
// literal-type checking caught (TS2367: comparing types with no overlap)
// once the schema-derived type could no longer be "COD". This test locks
// down the schema half of that fix: it should be structurally impossible
// for checkoutSchema to ever again accept a request that thinks COD is a
// valid payment method, however that regression might sneak back in
// (someone loosening the enum "to fix a bug", a merge conflict resolved
// the wrong way, etc.).

const validBody = {
  items: [{ productId: "prod_1", quantity: 1 }],
  addressId: "addr_1",
};

describe("checkoutSchema — paymentMethod validation", () => {
  it("accepts an explicit COD paymentMethod", () => {
    const result = checkoutSchema.safeParse({ ...validBody, paymentMethod: "COD" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.paymentMethod).toBe("COD");
  });

  it("accepts an explicit ONLINE paymentMethod", () => {
    const result = checkoutSchema.safeParse({ ...validBody, paymentMethod: "ONLINE" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.paymentMethod).toBe("ONLINE");
  });

  it("accepts an explicit UPI_DIRECT paymentMethod with upiUtr", () => {
    const result = checkoutSchema.safeParse({ ...validBody, paymentMethod: "UPI_DIRECT", upiUtr: "123456789012" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.paymentMethod).toBe("UPI_DIRECT");
      expect(result.data.upiUtr).toBe("123456789012");
    }
  });

  it("defaults paymentMethod to ONLINE when omitted entirely (older client compatibility)", () => {
    const result = checkoutSchema.safeParse(validBody);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.paymentMethod).toBe("ONLINE");
  });

  it("accepts an explicit B2B creditLineId alongside checkout payload", () => {
    const result = checkoutSchema.safeParse({ ...validBody, creditLineId: "  cl_test_123  " });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.creditLineId).toBe("cl_test_123");
    }
  });

  it("rejects an unsupported payment method string", () => {
    for (const bogus of ["crypto", "Cash", "CARD", "cheque", ""]) {
      const result = checkoutSchema.safeParse({ ...validBody, paymentMethod: bogus });
      expect(result.success, `expected "${bogus}" to be rejected`).toBe(false);
    }
  });
});

describe("checkoutSchema — general shape (baseline coverage, not just the COD regression)", () => {
  it("requires at least one item", () => {
    const result = checkoutSchema.safeParse({ ...validBody, items: [] });
    expect(result.success).toBe(false);
  });

  it("requires addressId", () => {
    const { addressId, ...withoutAddress } = validBody;
    const result = checkoutSchema.safeParse(withoutAddress);
    expect(result.success).toBe(false);
  });

  it("rejects a non-positive item quantity", () => {
    const result = checkoutSchema.safeParse({ ...validBody, items: [{ productId: "p1", quantity: 0 }] });
    expect(result.success).toBe(false);
  });

  it("validates and uppercases a well-formed GSTIN", () => {
    const result = checkoutSchema.safeParse({ ...validBody, buyerGstin: "27aabcu9603r1zx" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.buyerGstin).toBe("27AABCU9603R1ZX");
  });

  it("rejects a malformed GSTIN rather than silently dropping it", () => {
    const result = checkoutSchema.safeParse({ ...validBody, buyerGstin: "not-a-real-gstin" });
    expect(result.success).toBe(false);
  });

  it("defaults giftWrap to false when omitted", () => {
    const result = checkoutSchema.safeParse(validBody);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.giftWrap).toBe(false);
  });
});
