import { describe, it, expect } from "vitest";
import { generateProposalPdf, formatINR, ProposalPayload } from "../src/utils/proposalGenerator";
import { TECHNOPAC_PROPOSAL_PRESETS } from "../src/routes/proposal.routes";

describe("Technopac Industrial Engineering Proposal PDF Generator", () => {
  it("formats Indian Rupees correctly", () => {
    expect(formatINR(1850000)).toBe("Rs. 18,50,000");
    expect(formatINR(2450000)).toBe("Rs. 24,50,000");
    expect(formatINR(0)).toBe("Rs. 0");
  });

  it("exposes standard Technopac engineering presets", () => {
    expect(TECHNOPAC_PROPOSAL_PRESETS.length).toBeGreaterThanOrEqual(4);
    const vffs = TECHNOPAC_PROPOSAL_PRESETS.find((p) => p.id === "vffs-multihead");
    expect(vffs).toBeDefined();
    expect(vffs?.model).toBe("TP-VFFS-100C");
    expect(vffs?.defaultPrice).toBe(1850000);
    expect(vffs?.specs.length).toBeGreaterThanOrEqual(5);
  });

  it("generates a valid binary PDF buffer with proper headers and signatures", async () => {
    const payload: ProposalPayload = {
      proposalRef: "TP-PRP-2026-TEST01",
      date: "19 Nov 2026",
      validityDays: 30,
      client: {
        companyName: "Southern Spice Mills Pvt Ltd",
        contactPerson: "Mr. R. Karthikeyan",
        designation: "Managing Director",
        email: "karthik@southernspices.in",
        phone: "+91 98422 12345",
        city: "Madurai",
        state: "Tamil Nadu",
        gstin: "33AAACS1234F1Z9",
      },
      projectTitle: "Automated Continuous Motion Spice Packaging Line",
      industry: "Spices & Food Processing",
      targetProduct: "Turmeric & Chili Powder 500g pouches",
      equipment: [
        {
          name: "Continuous-Motion VFFS Form-Fill-Seal Packaging Line",
          model: "TP-VFFS-100C",
          throughput: "90 - 110 Bags/Min",
          powerKw: "4.8 kW / 3 Phase",
          specs: [
            "14-Head Multihead Weigher SS316",
            "Siemens S7-1200 PLC Touchscreen HMI",
            "Nitrogen Gas Flushing System",
          ],
          quantity: 1,
          unitPrice: 1850000,
          totalPrice: 1850000,
        },
      ],
      subtotal: 1850000,
      packingAndForwarding: 37000,
      gstRatePercent: 18,
      roi: {
        annualLaborSavings: 1101600,
        annualScrapSavings: 225000,
        totalAnnualSavings: 1326600,
        paybackMonths: 16.7,
        fiveYearNetRoi: 4783000,
      },
      commercialTerms: {
        advancePercent: 30,
        fatPercent: 60,
        commissioningPercent: 10,
        deliveryWeeks: "4 to 6 Weeks",
        warrantyMonths: 24,
      },
    };

    const buffer = await generateProposalPdf(payload);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(1000);

    // Verify PDF Magic Bytes (%PDF-)
    const pdfHeader = buffer.slice(0, 5).toString("utf-8");
    expect(pdfHeader).toBe("%PDF-");
  });
});
