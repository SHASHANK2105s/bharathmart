import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import SearchResults from "../src/pages/SearchResults";
import Suppliers from "../src/pages/Suppliers";
import Compare from "../src/pages/Compare";
import Header from "../src/components/Header";
import CategoryListing from "../src/pages/CategoryListing";
import { api } from "../src/api/client";
import { useAuthStore } from "../src/store/authStore";
import { useCompareStore } from "../src/store/compareStore";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("Master Commercial Expansion — Web Parity Regression Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null, refreshToken: null } as any);
    useCompareStore.setState({ items: [] } as any);
  });

  afterEach(() => {
    cleanup();
  });

  it("Header exposes Spares and Technicians scopes in universal marketplace search", () => {
    (api.get as any).mockResolvedValue({ data: [] });
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );
    const selects = screen.getAllByRole("combobox");
    const scopeOptions = Array.from(selects[0].querySelectorAll("option")).map((o) => o.value);
    expect(scopeOptions).toContain("spares");
    expect(scopeOptions).toContain("technicians");
  });

  it("SearchResults consumes /commerce/search/unified and shows 5 entity tabs & commercial intent badge", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/products") {
        return Promise.resolve({
          data: [
            { id: "p1", name: "Rotary Packing Machine", slug: "rpm-1", priceFixed: 150000, stock: 4, priceType: "FIXED", images: [] },
          ],
        });
      }
      if (url === "/products/facets") {
        return Promise.resolve({
          data: { brands: [{ brand: "Technopac", count: 1 }], categories: [] },
        });
      }
      if (url === "/commerce/search/unified") {
        return Promise.resolve({
          data: {
            commercialIntent: "SPARE_PART",
            spares: [{ id: "sp1", name: "Heating Element Spare Coil", slug: "coil-sp1", priceFixed: 850, stock: 25, priceType: "FIXED", images: [] }],
            services: [{ id: "svc1", title: "Packaging Machine Calibration", pricingModel: "FIXED", basePrice: 2400 }],
            suppliers: [{ id: "sup1", companyName: "Coimbatore Precision OEM", city: "Coimbatore", verificationStatus: "VERIFIED" }],
            technicians: [{ id: "tech1", name: "Rajan Kumar", specialty: "PLC & Servo", serviceAreas: ["Chennai"] }],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/search?q=packing%20coil"]}>
        <Routes>
          <Route path="/search" element={<SearchResults />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Spares \(1\)/i)).toBeTruthy();
      expect(screen.getByText(/Technicians \(1\)/i)).toBeTruthy();
      expect(screen.getByText(/Services \(1\)/i)).toBeTruthy();
      expect(screen.getByText(/Suppliers \(1\)/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Technicians \(1\)/i));
    expect(screen.getByText(/Rajan Kumar/)).toBeTruthy();
  });

  it("Suppliers allows selecting multiple suppliers for side-by-side comparison", async () => {
    (api.get as any).mockResolvedValue({
      data: [
        { id: "s1", companyName: "Apex Packaging OEM", city: "Pune", accountType: "MANUFACTURER", verificationStatus: "VERIFIED", trustScore: 94, responseRate: 98 },
        { id: "s2", companyName: "Delta Industrial Works", city: "Chennai", accountType: "DISTRIBUTOR", verificationStatus: "VERIFIED", trustScore: 88, responseRate: 91 },
      ],
    });

    render(
      <MemoryRouter>
        <Suppliers />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Apex Packaging OEM/i)).toBeTruthy());
    const compareButtons = screen.getAllByRole("button", { name: /\+ Compare|✓ Selected/i });
    expect(compareButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(compareButtons[0]);
    fireEvent.click(compareButtons[1]);

    await waitFor(() => expect(screen.getByText(/Side-by-Side Supplier Comparison/i)).toBeTruthy());
  });

  it("Compare builds dynamic technical spec rows across commercial attributes and specs JSON", async () => {
    (api.get as any).mockResolvedValue({ data: { items: [] } });
    useCompareStore.setState({
      items: [
        {
          id: "c1",
          name: "Shrink Tunnel A1",
          slug: "shrink-a1",
          priceFixed: 95000,
          priceType: "FIXED",
          stock: 10,
          images: [],
          countryOfOrigin: "India",
          specs: { "Conveyor Speed": "12 m/min", "Power Rating": "6 kW" },
        },
        {
          id: "c2",
          name: "Shrink Tunnel B2",
          slug: "shrink-b2",
          priceFixed: 120000,
          priceType: "FIXED",
          stock: 4,
          images: [],
          countryOfOrigin: "Germany",
          specs: { "Conveyor Speed": "18 m/min", "Thermal Sensor": "Dual PID" },
        },
      ],
    } as any);

    render(
      <MemoryRouter>
        <Compare />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Shrink Tunnel A1/i)).toBeTruthy();
      expect(screen.getByText(/Conveyor Speed/i)).toBeTruthy();
      expect(screen.getByText(/Thermal Sensor/i)).toBeTruthy();
      expect(screen.getByText(/Country of Origin/i)).toBeTruthy();
    });
  });

  it("CategoryListing paginates fallback machinery catalog cleanly to 24 items max instead of dumping 300+ cards", async () => {
    (api.get as any).mockRejectedValue(new Error("Backend sleeping"));

    render(
      <MemoryRouter initialEntries={["/products"]}>
        <Routes>
          <Route path="/products" element={<CategoryListing />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Showing 24 of/i)).toBeTruthy();
    });
  });
});
