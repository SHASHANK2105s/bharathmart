import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import FutureCapabilitiesWorkspace from "../src/components/FutureCapabilitiesWorkspace";
import { api } from "../src/api/client";
import { useAuthStore } from "../src/store/authStore";

describe("FutureCapabilitiesWorkspace", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ user: { id: "u1", name: "MSME Buyer", role: "BUYER" } as any });
  });

  it("renders Cluster Group Buys, calculates Scope-3 EV CO2e savings, scans Asset Passport & calculates Export Landed Cost", async () => {
    vi.spyOn(api, "get").mockImplementation((url: string) => {
      if (url.includes("/future/group-buys")) {
        return Promise.resolve({
          data: {
            pools: [
              { id: "pool1", title: "50T SS304 Sheet Coils", status: "OPEN", unit: "Tons", standardPriceInr: 220000, pooledTierPriceInr: 175000, targetQuantity: 50, committedQuantity: 25, progressPercent: 50, savingsPercent: 20 },
            ],
          },
        } as any);
      }
      if (url.includes("/future/asset-passports/scan/BM-DPP-TEST")) {
        return Promise.resolve({
          data: {
            passport: { passportCode: "BM-DPP-TEST", productName: "Servo Auger Filler", serialNumber: "SN-991" },
            compatibleSpares: [{ id: "sp1", name: "Au-Bit" }],
          },
        } as any);
      }
      return Promise.resolve({ data: { profiles: [], passports: [], logs: [] } } as any);
    });

    const postSpy = vi.spyOn(api, "post").mockImplementation((url: string) => {
      if (url.includes("/scope3-estimate")) {
        return Promise.resolve({ data: { scope3Co2eKg: 15.12, carbonSavedKg: 46.98, cbamReportingUnit: "kg CO2e (GLEC v3 methodology)" } } as any);
      }
      if (url.includes("/export-landed-cost")) {
        return Promise.resolve({
          data: {
            incoterm: "CIF", freightMode: "SEA", targetCurrency: "USD",
            convertedLandedTotal: 3250,
            breakdownInr: { internationalFreight: 15000, destinationDutyEstimate: 0, totalLandedInr: 273000 },
          },
        } as any);
      }
      return Promise.resolve({ data: {} } as any);
    });

    render(<FutureCapabilitiesWorkspace defaultTab="groupBuy" />);
    await waitFor(() => expect(screen.getByText(/50T SS304 Sheet Coils/)).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /ESG & Scope-3 Carbon/i }));
    fireEvent.click(screen.getByRole("button", { name: /Calculate Scope-3 CO2e/i }));
    await waitFor(() => expect(screen.getByText(/Saved 46.98 kg vs Diesel/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Digital Asset Passports/i }));
    fireEvent.change(screen.getByPlaceholderText(/BM-DPP-/i), { target: { value: "BM-DPP-TEST" } });
    fireEvent.click(screen.getByRole("button", { name: /Lookup Passport/i }));
    await waitFor(() => expect(screen.getByText(/Servo Auger Filler/)).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Export Incoterms FX/i }));
    fireEvent.click(screen.getByRole("button", { name: /Estimate Landed/i }));
    await waitFor(() => expect(postSpy).toHaveBeenCalledWith("/future/export-landed-cost", expect.any(Object)));
    expect(screen.getByText(/USD 3,250/)).toBeInTheDocument();
  });
});
