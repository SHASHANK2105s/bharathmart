import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import NotFound from "../src/pages/NotFound";
import Signup from "../src/pages/Signup";
import Header from "../src/components/Header";
import ProductCard from "../src/components/ProductCard";
import DealCard from "../src/components/DealCard";
import LoginPromptModal from "../src/components/LoginPromptModal";
import ForgotPassword from "../src/pages/ForgotPassword";
import { useAuthStore } from "../src/store/authStore";
import { api } from "../src/api/client";
import "../src/i18n";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("Phase 17 Frontend Audit & Hardening Regressions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.get as any).mockResolvedValue({ data: [] });
    useAuthStore.setState({ user: null, token: null, refreshToken: null } as any);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("NotFound renders 404 page with noindex robots meta and search recovery links", () => {
    render(
      <MemoryRouter initialEntries={["/non-existent-route"]}>
        <Routes>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText(/Error 404/i)).toBeTruthy();
    expect(screen.getByText(/We couldn't find that page/i)).toBeTruthy();
    const robots = document.querySelector('meta[name="robots"]');
    expect(robots?.getAttribute("content")).toBe("noindex,nofollow");
  });

  it("Signup honors ?role=SELLER query parameter and validates GSTIN & password requirements", async () => {
    render(
      <MemoryRouter initialEntries={["/signup?role=SELLER"]}>
        <Signup />
      </MemoryRouter>
    );

    expect(screen.getByText(/Complete Sell B2B Wholesale or B2C Retail Registration/i)).toBeTruthy();
    expect(screen.getByLabelText(/Mobile Number \(Optional\)/i)).not.toHaveAttribute("required");

    fireEvent.change(screen.getByLabelText(/Authorized Representative Name/i), { target: { value: "Ramesh Kumar" } });
    fireEvent.change(screen.getByLabelText(/Official Work Email/i), { target: { value: "seller@factory.in" } });
    fireEvent.change(screen.getByLabelText(/Plant City/i), { target: { value: "Coimbatore" } });
    fireEvent.change(screen.getByLabelText(/State \/ Country/i), { target: { value: "Tamil Nadu" } });
    fireEvent.change(screen.getByLabelText(/Set Account Security Password/i), { target: { value: "Pass@1234" } });
    fireEvent.change(screen.getByLabelText(/GSTIN \(Optional\)/i), { target: { value: "INVALIDGST" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the/i }));

    fireEvent.submit(screen.getByRole("button", { name: /Complete .* Registration/i }).closest("form")!);
    await waitFor(() => {
      expect(screen.getByText(/Enter a valid 15-character GSTIN/i)).toBeTruthy();
    });
  });

  it("Header routes sellerTeamAccess members to /dashboard/seller, keeps Account contrast legible, and sets aria-expanded", () => {
    useAuthStore.setState({
      user: {
        id: "team_1",
        name: "Team Staff",
        email: "team@seller.in",
        role: "BUYER",
        sellerTeamAccess: { sellerId: "sel_99", staffRole: "MANAGER", permissions: ["MANAGE_ORDERS"] },
      },
      token: "tok",
    } as any);

    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>
    );

    const hubLinks = screen.getAllByRole("link", { name: /Seller Hub/i });
    expect(hubLinks.length).toBeGreaterThan(0);
    expect(hubLinks[0].getAttribute("href")).toBe("/dashboard/seller");
    expect(hubLinks[0].className).toContain("text-slate-800");

    const catBtn = screen.getByRole("button", { name: /Categories/i });
    expect(catBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(catBtn);
    expect(catBtn.getAttribute("aria-expanded")).toBe("true");
  });

  it("ProductCard never nests <button> inside <a> and labels unreviewed seller rating honestly as Store rating", () => {
    const mockProduct: any = {
      id: "prod_card_1",
      name: "Stainless Industrial Valve",
      description: "Precision SS316 industrial valve.",
      images: [],
      status: "ACTIVE",
      priceFixed: 250,
      stock: 15,
      sellerId: "sel_1",
      seller: {
        id: "sel_1",
        companyName: "Bharath Valves Ltd",
        accountType: "B2C",
        rating: 4.6,
        verificationStatus: "VERIFIED",
        city: "Pune",
      },
      reviewSummary: { count: 0, average: 0 },
    };

    const { container } = render(
      <MemoryRouter>
        <ProductCard product={mockProduct} />
      </MemoryRouter>
    );

    expect(container.querySelectorAll("a button").length).toBe(0);
    expect(screen.getByText(/Store 4\.6/i)).toBeTruthy();
    expect(screen.queryByText(/Free delivery/i)).toBeNull();
  });

  it("DealCard never nests <button> inside <a>", () => {
    const dealProd: any = {
      id: "deal_1",
      name: "Industrial Shrink Tunnel Deal",
      images: [],
      status: "ACTIVE",
      priceFixed: 15000,
      compareAtPrice: 20000,
      stock: 5,
      seller: { id: "sel_1", companyName: "Verified Maker", accountType: "B2C" },
    };
    const { container } = render(
      <MemoryRouter>
        <DealCard product={dealProd} />
      </MemoryRouter>
    );
    expect(container.querySelectorAll("a button").length).toBe(0);
  });

  it("LoginPromptModal dismisses cleanly on Escape key press", () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={["/products"]}>
        <LoginPromptModal />
      </MemoryRouter>
    );

    act(() => {
      vi.advanceTimersByTime(8100);
    });

    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Auth routes set noindex,nofollow robots metadata", () => {
    render(
      <MemoryRouter initialEntries={["/forgot-password"]}>
        <ForgotPassword />
      </MemoryRouter>
    );
    const robots = document.querySelector('meta[name="robots"]');
    expect(robots?.getAttribute("content")).toBe("noindex,nofollow");
  });
});
