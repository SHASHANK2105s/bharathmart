import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { GstModeProvider, useGstMode } from "../src/context/GstModeContext";
import ProductCard from "../src/components/ProductCard";
import SeoStructuredData from "../src/components/SeoStructuredData";
import CompetitiveEdgeWorkspace from "../src/components/CompetitiveEdgeWorkspace";
import { api } from "../src/api/client";
import { useAuthStore } from "../src/store/authStore";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_k: string, fallback?: string) => fallback || _k }),
}));

function GstToggleProbe() {
  const { businessMode, toggleBusinessMode } = useGstMode();
  return (
    <button type="button" onClick={toggleBusinessMode}>
      {businessMode ? "GST_ON" : "GST_OFF"}
    </button>
  );
}

describe("Competitive Edge Frontend Suite", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    useAuthStore.setState({ user: { id: "u1", name: "Buyer Corp", role: "BUYER" } as any });
  });

  it("toggles Business GST ITC mode and dynamically recalculates Excl. GST + ITC savings on ProductCard", () => {
    const product: any = {
      id: "prod_1",
      name: "Heavy Duty Pouch Sealing Machine",
      description: "Industrial sealer",
      priceFixed: 11800,
      compareAtPrice: 14000,
      stock: 10,
      gstRatePercent: 18,
      status: "ACTIVE",
      seller: { companyName: "Coimbatore Pack", accountType: "B2C", verificationStatus: "VERIFIED", rating: 4.8 },
    };

    render(
      <MemoryRouter>
        <GstModeProvider>
          <GstToggleProbe />
          <ProductCard product={product} />
        </GstModeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText(/₹11,800/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "GST_OFF" }));
    expect(screen.getByRole("button", { name: "GST_ON" })).toBeInTheDocument();
    expect(screen.getByText(/₹10,000/)).toBeInTheDocument();
    expect(screen.getByText(/Save ₹1,800 ITC/i)).toBeInTheDocument();
  });

  it("injects Schema.org JSON-LD into document.head cleanly", () => {
    const { unmount } = render(
      <SeoStructuredData
        id="test-prod"
        schema={{ "@context": "https://schema.org", "@type": "Product", name: "Rotary Packing Machine" }}
      />
    );
    const script = document.getElementById("bm-jsonld-test-prod");
    expect(script).not.toBeNull();
    expect(script?.textContent).toContain("Rotary Packing Machine");
    unmount();
    expect(document.getElementById("bm-jsonld-test-prod")).toBeNull();
  });

  it("supports BOM parsing & TCO comparison workflows inside CompetitiveEdgeWorkspace", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ data: { auctions: [], sessions: [] } } as any);
    const postSpy = vi.spyOn(api, "post").mockResolvedValue({
      data: { id: "bom1", matchedCount: 2, unmatchedCount: 1, estimatedTotalInr: 50000, estimatedItcInr: 7627 },
    } as any);

    render(<CompetitiveEdgeWorkspace defaultTab="bom" />);
    fireEvent.click(screen.getByRole("button", { name: /Parse & Match Catalog BOM/i }));

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith("/edge/bom/parse", expect.objectContaining({ title: expect.any(String) })));
    expect(screen.getByText(/2 matched catalog SKU/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /AI TCO Analyzer/i }));
    postSpy.mockResolvedValueOnce({
      data: {
        analysis: [
          { id: "Q2", sellerName: "Technopac OEM Direct", netEffectiveCostInr: 238135, tcoScore: 98, recommendationTag: "BEST_TCO_VALUE", rationale: "Lowest effective net cost." },
        ],
      },
    } as any);
    fireEvent.click(screen.getByRole("button", { name: /Compare Net TCO/i }));
    await waitFor(() => expect(screen.getByText(/BEST_TCO_VALUE/)).toBeInTheDocument());
  });
});
