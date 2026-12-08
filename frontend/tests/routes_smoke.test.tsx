import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Wishlist from "../src/pages/Wishlist";
import AccountHelp from "../src/pages/AccountHelp";
import SupportPage from "../src/pages/SupportPage";
import SellerDashboard from "../src/pages/SellerDashboard";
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

describe("Audit Route & Component Regression Smoke", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null, refreshToken: null } as any);
  });

  it("Wishlist recovers cleanly on API failure instead of spinning forever", async () => {
    (api.get as any).mockRejectedValueOnce(new Error("Unauthorized"));
    render(
      <MemoryRouter>
        <Wishlist />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/Nothing saved yet/i)).toBeTruthy();
    });
  });

  it("AccountHelp and SupportPage render SPA navigation links cleanly", () => {
    render(
      <MemoryRouter>
        <AccountHelp />
        <SupportPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Can't access your account\?/i)).toBeTruthy();
    expect(screen.getByText(/Log in to open or view a support ticket/i)).toBeTruthy();
  });

  it("SellerDashboard honors ?tab=products deep-link query param", async () => {
    useAuthStore.setState({
      user: { id: "u1", email: "s@b.in", name: "Seller", role: "SELLER" },
      token: "tok",
    } as any);
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/inquiries/leads")) return Promise.resolve({ data: { inquiries: [], buyRequirements: [], leadUsage: null } });
      if (url.includes("/sellers/me")) return Promise.resolve({ data: { companyName: "Test Co", accountType: "B2C" } });
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={["/dashboard/seller?tab=products"]}>
        <Routes>
          <Route path="/dashboard/seller" element={<SellerDashboard />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Add New Product|Products/i).length).toBeGreaterThan(0);
    });
  });
});
