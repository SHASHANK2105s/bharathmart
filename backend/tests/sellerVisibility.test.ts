import { describe, it, expect } from "vitest";
import { withGatedWhatsapp } from "../src/utils/sellerVisibility";

describe("withGatedWhatsapp (buyer-facing seller trust gating)", () => {
  it("keeps whatsappNumber visible for a VERIFIED seller", () => {
    const seller = { verificationStatus: "VERIFIED", whatsappNumber: "+919876543210", companyName: "Test Co" };
    const result = withGatedWhatsapp(seller);
    expect(result.whatsappNumber).toBe("+919876543210");
  });

  it("strips whatsappNumber for a PENDING (unverified) seller", () => {
    const seller = { verificationStatus: "PENDING", whatsappNumber: "+919876543210", companyName: "Test Co" };
    const result = withGatedWhatsapp(seller);
    expect(result.whatsappNumber).toBeUndefined();
  });

  it("strips whatsappNumber for a REJECTED seller", () => {
    const seller = { verificationStatus: "REJECTED", whatsappNumber: "+919876543210", companyName: "Test Co" };
    expect(withGatedWhatsapp(seller).whatsappNumber).toBeUndefined();
  });

  it("passes every other field through untouched, regardless of verification status", () => {
    const seller = {
      verificationStatus: "PENDING",
      whatsappNumber: "+919876543210",
      companyName: "Test Co",
      rating: 4.5,
      city: "Mumbai",
    };
    const result = withGatedWhatsapp(seller);
    expect(result.companyName).toBe("Test Co");
    expect(result.rating).toBe(4.5);
    expect(result.city).toBe("Mumbai");
  });

  it("handles a seller with no whatsappNumber set at all, VERIFIED or not", () => {
    const verified = withGatedWhatsapp({ verificationStatus: "VERIFIED", companyName: "No WhatsApp Co" });
    const pending = withGatedWhatsapp({ verificationStatus: "PENDING", companyName: "No WhatsApp Co" });
    expect(verified.whatsappNumber).toBeUndefined();
    expect(pending.whatsappNumber).toBeUndefined();
  });
});
