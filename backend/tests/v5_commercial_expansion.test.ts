import { describe, it, expect, vi } from "vitest";
import { generateTotpSecret, generateTotpCode, verifyTotpCode, generateRecoveryCodes, hashRecoveryCode, buildOtpAuthUri } from "../src/utils/totp";
import { parsePriceSlabs, validateMoq } from "../src/utils/b2bPricing";
import { renderPurchaseOrderPdf } from "../src/utils/purchaseOrderPdf";
import { requireRole } from "../src/middleware/auth";

describe("V5 Commercial Expansion Unit & Security Policy Tests", () => {
  it("TOTP RFC 6238 generates 6-digit codes, validates +/-1 window, and verifies recovery codes", () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBeGreaterThanOrEqual(32);

    const uri = buildOtpAuthUri("buyer@company.in", secret, "BharathMart");
    expect(uri).toContain("otpauth://totp/BharathMart%3Abuyer%40company.in");
    expect(uri).toContain(`secret=${secret}`);

    const now = Date.now();
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 25_000)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now) && code !== "000000").toBe(false);

    const { plain, hashes } = generateRecoveryCodes(8);
    expect(plain).toHaveLength(8);
    expect(hashRecoveryCode(plain[0])).toBe(hashes[0]);
  });

  it("B2B pricing parses volume slabs and strictly enforces product and offer MOQs", () => {
    const slabs = parsePriceSlabs([
      { minQty: 50, maxQty: 99, price: 4200 },
      { minQty: 100, price: 3800 },
      { minQty: 10, maxQty: 49, price: 4600 },
    ]);
    expect(slabs.map((s) => s.minQty)).toEqual([10, 50, 100]);

    const failProductMoq = validateMoq({ productName: "CNC Lathe", productMoq: 5, quantity: 3 });
    expect(failProductMoq.ok).toBe(false);
    if (!failProductMoq.ok) {
      expect(failProductMoq.minOrderQty).toBe(5);
      expect(failProductMoq.error).toContain("Minimum order quantity");
    }

    const failOfferMoq = validateMoq({ productName: "Industrial Bolt", productMoq: 1, offerMinOrderQty: 25, quantity: 10 });
    expect(failOfferMoq.ok).toBe(false);

    const okMoq = validateMoq({ productName: "Industrial Bolt", productMoq: 1, offerMinOrderQty: 25, quantity: 25 });
    expect(okMoq.ok).toBe(true);
  });

  it("Purchase Order PDF generator outputs valid binary PDF bytes", async () => {
    const buf = await renderPurchaseOrderPdf({
      poNumber: "PO-TEST-9901",
      status: "ISSUED",
      issuedAt: new Date(),
      createdAt: new Date(),
      paymentTerms: "30 DAYS NET / ESCROW MILESTONES",
      shippingAddress: "Plot 42, Peenya Industrial Area, Bengaluru 560058",
      notes: "Deliver before Friday",
      buyerCompanyName: "Bharat Precisions Pvt Ltd",
      buyerGstin: "29ABCDE1234F1Z5",
      buyerAddress: "Bengaluru, KA",
      departmentName: "Manufacturing Operations",
      sellerCompanyName: "Coimbatore Automations LLP",
      sellerGstin: "33XYZAB9876C1Z2",
      sellerAddress: "SIDCO, Coimbatore, TN",
      subtotalInr: 100000,
      gstAmountInr: 18000,
      totalAmountInr: 118000,
      items: [
        { itemName: "Servo Drive 2kW", hsnCode: "8504", quantity: 10, unitPriceInr: 10000, gstRatePercent: 18, lineTotalInr: 118000 },
      ],
    });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(buf.length).toBeGreaterThan(800);
  });

  it("MARKETING_MANAGER RBAC permits marketing ops and blocks financial payouts, backups, and security admin routes", async () => {
    const mktMiddleware = requireRole("ADMIN", "MARKETING_MANAGER");
    const payoutMiddleware = requireRole("ADMIN", "FINANCE_ADMIN");
    const superMiddleware = requireRole("SUPER_ADMIN");

    const nextAllow = vi.fn();
    mktMiddleware({ user: { id: "m1", role: "MARKETING_MANAGER" } } as any, { status: vi.fn().mockReturnThis(), json: vi.fn() } as any, nextAllow);
    expect(nextAllow).toHaveBeenCalledTimes(1);

    const statusSpy = vi.fn().mockReturnThis();
    const nextDeny = vi.fn();
    payoutMiddleware({ user: { id: "m1", role: "MARKETING_MANAGER" } } as any, { status: statusSpy, json: vi.fn() } as any, nextDeny);
    expect(nextDeny).not.toHaveBeenCalled();
    expect(statusSpy).toHaveBeenCalledWith(403);

    const statusSpy2 = vi.fn().mockReturnThis();
    superMiddleware({ user: { id: "m1", role: "MARKETING_MANAGER" } } as any, { status: statusSpy2, json: vi.fn() } as any, nextDeny);
    expect(statusSpy2).toHaveBeenCalledWith(403);
  });
});
