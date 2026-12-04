import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { api } from "../src/api/client";
import ListingIqTab from "../src/components/seller/ListingIqTab";
import BuyerBusinessProfileTab from "../src/components/buyer/BuyerBusinessProfileTab";
import FreightEstimatorWidget from "../src/components/FreightEstimatorWidget";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

afterEach(() => {
  vi.mocked(api.get).mockReset();
  vi.mocked(api.post).mockReset();
  vi.mocked(api.put).mockReset();
});

describe("V2 Seller Listing IQ Tab", () => {
  it("renders listing quality score, grade, and requires explicit seller approval to apply AI draft", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        avgScore: 84,
        totalProducts: 1,
        evaluations: [
          {
            productId: "prod_1",
            name: "SS316 Auger Filler Machine",
            status: "ACTIVE",
            score: 84,
            grade: "B",
            dimensions: [
              { key: "title_quality", label: "Title Quality", maxPoints: 12, score: 12, passed: true, tip: "Good" },
            ],
            recommendations: ["Add 2 more angle photos."],
            draftSuggestion: {
              name: "SS316 Automatic Auger Filler Machine 10-1000g",
              description: "Food-grade stainless steel auger filler for spice and pharmaceutical powders.",
              brand: "TechnoPac",
              hsnCode: "84223000",
              specs: { Voltage: "230V" },
              requiresSellerApproval: true,
            },
          },
        ],
      },
    });

    render(<ListingIqTab />);

    expect(await screen.findByText(/SS316 Auger Filler Machine/i)).toBeInTheDocument();
    expect(screen.getByText(/IQ 84\/100 \(B\)/i)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Review Improvement Draft/i }));
    expect(await screen.findByRole("button", { name: /Approve & Publish Draft/i })).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("V2 Buyer Business Profile Tab", () => {
  it("displays purchasing history and distinguishes SELF_DECLARED GST status honestly", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        profile: {
          id: "bp_1",
          businessName: "Kaveri Foods Pvt Ltd",
          businessType: "PVT_LTD",
          gstNo: "33AAAAA0000A1Z5",
          gstVerificationStatus: "PENDING_REVIEW",
          gstVerificationSource: "SELF_DECLARED",
          gstLegalName: null,
          registeredAddress: "SIDCO Industrial Estate",
          city: "Coimbatore",
          state: "Tamil Nadu",
          pincode: "641021",
          procurementPreferences: { preferredPaymentTerms: "Escrow" },
          deliveryLocations: [],
          verificationStatus: "PENDING",
          verificationNote: null,
        },
        purchasingHistory: {
          totalOrders: 4,
          totalSpend: 250000,
          totalRfqs: 2,
          acceptedQuotations: 1,
        },
      },
    });

    render(<BuyerBusinessProfileTab />);

    expect(await screen.findByDisplayValue("Kaveri Foods Pvt Ltd")).toBeInTheDocument();
    expect(screen.getByText(/GST: PENDING_REVIEW \(SELF_DECLARED\)/i)).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });
});

describe("V2 Freight Estimator Widget", () => {
  it("submits weight and pincode and displays estimated zone breakdown", async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: {
        breakdown: {
          freightMode: "LTL",
          zone: "National Inter-Zone",
          carrierName: "Rivigo / TCI Express LTL",
          chargeableWeightKg: 120,
          estimatedCostInr: 4200,
          estimatedDays: 6,
          craneSurchargeInr: 350,
        },
      },
    });

    render(<FreightEstimatorWidget productId="p_heavy_1" originCity="Coimbatore" defaultWeightKg={120} />);

    fireEvent.click(screen.getByRole("button", { name: /Estimate LTL \/ Heavy Machinery Freight/i }));
    fireEvent.change(await screen.findByPlaceholderText("Destination City"), { target: { value: "Mumbai" } });
    const pinInput = screen.getByPlaceholderText("6-digit Dest PIN");
    fireEvent.change(pinInput, { target: { value: "400001" } });
    fireEvent.submit(pinInput.closest("form")!);

    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/freight/estimate", expect.objectContaining({
      destinationPincode: "400001",
    })));
    expect(await screen.findByText(/Rivigo \/ TCI Express LTL/i)).toBeInTheDocument();
    expect(screen.getByText(/4,200/)).toBeInTheDocument();
  });
});
