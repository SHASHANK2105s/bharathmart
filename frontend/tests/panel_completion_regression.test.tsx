import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { isSafeDocumentUrl, isPrivateApiUploadUrl, openProtectedFile } from "../src/utils/privateFile";
import AgentDashboard from "../src/pages/AgentDashboard";
import DistributorPortal from "../src/pages/DistributorPortal";
import ProductCard from "../src/components/ProductCard";
import ResponseRateBadge from "../src/components/ResponseRateBadge";
import { api } from "../src/api/client";
import { useAuthStore } from "../src/store/authStore";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("Panel Completion Regressions (Protected Files, Agent & Export Portals)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null, refreshToken: null } as any);
  });

  it("identifies and fetches /api/uploads/private/* URLs with authenticated blob client", async () => {
    expect(isSafeDocumentUrl("/api/uploads/private/kyc-123.pdf")).toBe(true);
    expect(isPrivateApiUploadUrl("/api/uploads/private/kyc-123.pdf")).toBe(true);
    expect(isPrivateApiUploadUrl("https://cdn.example.com/file.pdf")).toBe(false);
    expect(isSafeDocumentUrl("javascript:alert(1)")).toBe(false);

    (api.get as any).mockResolvedValueOnce({
      data: new Blob(["pdf"]),
      headers: { "content-type": "application/pdf" },
    });
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    const createObjSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-kyc");

    await openProtectedFile(api as any, "/api/uploads/private/kyc-123.pdf");

    expect(api.get).toHaveBeenCalledWith("/uploads/private/kyc-123.pdf", { responseType: "blob" });
    expect(openSpy).toHaveBeenCalledWith("blob:mock-kyc", "_blank", "noopener,noreferrer");

    openSpy.mockRestore();
    createObjSpy.mockRestore();
  });

  it("AgentDashboard loads profile, edits coverage, and displays approved service queue", async () => {
    useAuthStore.setState({
      user: { id: "agent-u1", email: "agent@b.in", name: "Vikram Agent", role: "AGENT" },
      token: "tok",
    } as any);
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/agents/me/profile") {
        return Promise.resolve({
          data: {
            id: "ap-1",
            serviceArea: "Coimbatore Industrial Belt",
            city: "Coimbatore",
            state: "Tamil Nadu",
            pincode: "641001",
            yearsExperience: 6,
            bio: "VFFS Controls Specialist",
            status: "APPROVED",
            createdAt: new Date().toISOString(),
          },
        });
      }
      if (url === "/portal/service/tickets") {
        return Promise.resolve({
          data: {
            tickets: [
              {
                id: "tkt-1",
                ticketNumber: "SRV-2026-AB12",
                plantLocation: "SIDCO Kurichi",
                issueDescription: "Temp controller calibration check",
                priority: "HIGH",
                status: "LOGGED",
                loggedAt: new Date().toISOString(),
              },
            ],
          },
        });
      }
      if (url === "/portal/fat/sessions") {
        return Promise.resolve({ data: { sessions: [] } });
      }
      return Promise.resolve({ data: {} });
    });
    (api.put as any).mockResolvedValueOnce({
      data: {
        id: "ap-1",
        serviceArea: "Coimbatore & Tiruppur",
        city: "Coimbatore",
        state: "Tamil Nadu",
        pincode: "641001",
        yearsExperience: 6,
        bio: "VFFS Controls Specialist",
        status: "APPROVED",
        createdAt: new Date().toISOString(),
      },
    });

    render(
      <MemoryRouter>
        <AgentDashboard />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/SRV-2026-AB12/)).toBeTruthy();
      expect(screen.getByDisplayValue("Coimbatore Industrial Belt")).toBeTruthy();
    });

    fireEvent.change(screen.getByDisplayValue("Coimbatore Industrial Belt"), {
      target: { value: "Coimbatore & Tiruppur" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Agent Profile/i }));

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith(
        "/agents/me/profile",
        expect.objectContaining({ serviceArea: "Coimbatore & Tiruppur" })
      );
      expect(screen.getByText(/Agent profile updated/i)).toBeTruthy();
    });
  });

  it("DistributorPortal registers live export consignment via API instead of static alert", async () => {
    (api.get as any).mockResolvedValue({ data: { consignments: [] } });
    (api.post as any).mockResolvedValueOnce({
      data: { success: true, consignment: { consignmentNumber: "EXP-2026-LIVE1" } },
    });

    render(
      <MemoryRouter>
        <DistributorPortal />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /Register New Export Project/i }));
    fireEvent.change(screen.getByPlaceholderText(/Destination Country/i), { target: { value: "UAE" } });
    fireEvent.change(screen.getByPlaceholderText(/Destination Port/i), { target: { value: "Jebel Ali" } });
    fireEvent.change(screen.getByPlaceholderText(/Total Value/i), { target: { value: "95000" } });
    fireEvent.change(screen.getByPlaceholderText(/Machinery \/ Line Scope/i), {
      target: { value: "2x High Speed VFFS Lines" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Export Consignment/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        "/portal/distributor/consignment/create",
        expect.objectContaining({
          destinationCountry: "UAE",
          destinationPort: "Jebel Ali",
          totalValueUsd: 95000,
        })
      );
      expect(screen.getByText(/EXP-2026-LIVE1/)).toBeTruthy();
    });
  });

  it("ResponseRateBadge skips API lookup when sellerId is missing or undefined", () => {
    render(<ResponseRateBadge sellerId={undefined as any} />);
    expect(api.get).not.toHaveBeenCalled();
  });

  it("ProductCard swaps failed product images to graceful placeholder on error", () => {
    const product: any = {
      id: "p-broken-img",
      name: "Industrial Filler QA",
      description: "Test product",
      priceFixed: 25000,
      stock: 5,
      images: ["http://broken.invalid/img.png"],
      seller: { companyName: "Test Co", accountType: "B2C", verificationStatus: "VERIFIED" },
      category: { name: "Machinery" },
    };
    render(
      <MemoryRouter>
        <ProductCard product={product} />
      </MemoryRouter>
    );
    const img = screen.getByAltText("Industrial Filler QA");
    fireEvent.error(img);
    expect(screen.queryByAltText("Industrial Filler QA")).toBeNull();
  });
});
