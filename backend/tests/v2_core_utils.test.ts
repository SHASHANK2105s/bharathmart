import { describe, it, expect } from "vitest";
import { computeQuotationSummary } from "../src/utils/quotationTotals";
import { expandMultilingualQuery, levenshtein } from "../src/utils/searchHelpers";
import { getGstinProvider, verifyGstin } from "../src/utils/gstinAdapter";

describe("V2 Quotation Totals (paise server-side authority)", () => {
  it("computes single-line quotation subtotal, GST, shipping, and grandTotal accurately", () => {
    const summary = computeQuotationSummary({
      unitPrice: 1200,
      moq: 10,
      taxRatePercent: 18,
      shippingCost: 500,
      discountAmount: 1000,
    });
    expect(summary.subtotal).toBe(12000);
    expect(summary.discountTotal).toBe(1000);
    // Taxable = 11000; 18% GST = 1980; + 500 shipping = 13480
    expect(summary.taxTotal).toBe(1980);
    expect(summary.grandTotal).toBe(13480);
  });

  it("computes multi-line quotation with mixed tax rates and clamps over-sized discounts", () => {
    const summary = computeQuotationSummary({
      unitPrice: 100,
      moq: 1,
      taxRatePercent: 18,
      shippingCost: 250,
      discountAmount: 999999,
      items: [
        { itemName: "Steel Bolt M10", quantity: 100, unitPrice: 10, taxRatePercent: 18, discountAmount: 100 },
        { itemName: "Cotton Waste", quantity: 50, unitPrice: 20, taxRatePercent: 5, discountAmount: 0 },
      ],
    });
    expect(summary.subtotal).toBe(2000);
    expect(summary.discountTotal).toBe(2000);
    expect(summary.taxTotal).toBe(0);
    expect(summary.grandTotal).toBe(250);
  });
});

describe("V2 Search Helpers (Multilingual Glossary & Fuzzy Edit Distance)", () => {
  it("translates regional transliterated procurement terms cleanly", () => {
    const res = expandMultilingualQuery("SS loha paani pipe dibba");
    expect(res.translatedTerms).toEqual(["steel", "water", "packaging"]);
    expect(res.normalized).toBe("ss steel water pipe packaging");
  });

  it("computes exact Levenshtein distance for typo correction", () => {
    expect(levenshtein("packging", "packaging")).toBe(1);
    expect(levenshtein("fillr", "filler")).toBe(1);
    expect(levenshtein("abc", "abc")).toBe(0);
  });
});

describe("V2 GSTIN Adapter Truthfulness & Format Guard", () => {
  it("rejects malformed GSTIN strings and reports registeredState and active provider", async () => {
    const bad = await verifyGstin("INVALID123");
    expect(bad.valid).toBe(false);

    const provider = getGstinProvider();
    expect(["mock", "appyflow"]).toContain(provider);

    const validFormat = await verifyGstin("27AAAAA0000A1Z5", "Apex Engineering");
    expect(validFormat.valid).toBe(true);
    expect(validFormat.registeredState).toBe("Maharashtra");
    expect(validFormat.legalName).toBe("APEX ENGINEERING");
  });
});
