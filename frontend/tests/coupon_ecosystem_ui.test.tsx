import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import ClippableCouponChip from "../src/components/ClippableCouponChip";
import SellerCouponsTab from "../src/components/seller/SellerCouponsTab";
import CouponsTab from "../src/components/admin/CouponsTab";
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

describe("Amazon + IndiaMART Coupon & Promotion UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null, refreshToken: null } as any);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders ClippableCouponChip and clips voucher on click", async () => {
    useAuthStore.setState({ user: { id: "b1", role: "BUYER", name: "Buyer" }, token: "tok" } as any);
    (api.get as any).mockResolvedValue({
      data: [
        {
          id: "c1",
          code: "SAVE100",
          discountType: "FLAT",
          discountValue: 100,
          badgeText: "Save ₹100",
          clipped: false,
        },
      ],
    });
    (api.post as any).mockResolvedValue({ data: { clipped: true } });

    render(<ClippableCouponChip productId="p1" />);

    await waitFor(() => {
      expect(screen.getByText(/Save ₹100/i)).toBeTruthy();
    });

    const btn = screen.getByRole("button", { name: /Clip SAVE100/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith("/coupons/c1/clip");
      expect(screen.getByText(/Clipped/i)).toBeTruthy();
    });
  });

  it("renders SellerCouponsTab with Brand Tailored Promo segments and active toggle", async () => {
    (api.get as any).mockResolvedValue({
      data: [
        {
          id: "sc1",
          code: "MACH10",
          discountType: "PERCENT",
          discountValue: 10,
          usedCount: 2,
          isClippable: true,
          targetSegment: "REPEAT_BUYERS",
          stackable: true,
          primeOnly: false,
          firstOrderOnly: false,
          active: true,
          _count: { redemptions: 2, clippedBy: 5 },
        },
      ],
    });
    (api.patch as any).mockResolvedValue({ data: { id: "sc1", active: false } });

    render(<SellerCouponsTab products={[]} />);

    await waitFor(() => {
      expect(screen.getByText(/MACH10/i)).toBeTruthy();
      expect(screen.getByText(/Seller Clippable Voucher & Brand Tailored Promo Studio/i)).toBeTruthy();
    });

    const pauseBtn = screen.getByRole("button", { name: /Active \(Pause\)/i });
    fireEvent.click(pauseBtn);
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/marketing/seller/coupons/sc1/toggle");
    });
  });

  it("renders upgraded Admin CouponsTab with scope, audience, bonus BuyLeads and Pause/Activate", async () => {
    (api.get as any).mockResolvedValue({
      data: [
        {
          id: "ac1",
          code: "LEADS25",
          discountType: "FLAT",
          discountValue: 500,
          usedCount: 1,
          active: true,
          applicableTo: "SUBSCRIPTION",
          bonusLeadCredits: 25,
          isClippable: false,
        },
      ],
    });
    (api.patch as any).mockResolvedValue({ data: { id: "ac1", active: false } });

    render(<CouponsTab />);

    await waitFor(() => {
      expect(screen.getByText(/LEADS25/i)).toBeTruthy();
      expect(screen.getByText(/\+25 BuyLeads/i)).toBeTruthy();
      expect(screen.getByText(/SUBSCRIPTION/i)).toBeTruthy();
    });

    const pauseBtn = screen.getByText(/^Pause$/i);
    fireEvent.click(pauseBtn);
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith("/coupons/ac1/toggle");
    });
  });
});
