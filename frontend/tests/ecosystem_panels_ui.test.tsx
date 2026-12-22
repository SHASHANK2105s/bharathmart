import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AffiliatePortal from "../src/pages/AffiliatePortal";
import DeliveryPortal from "../src/pages/DeliveryPortal";
import SellerEcosystemTab from "../src/components/seller/SellerEcosystemTab";
import EcosystemModerationTab from "../src/components/admin/EcosystemModerationTab";
import TrustBadges from "../src/components/TrustBadges";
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

describe("Amazon & IndiaMART Ecosystem Panels UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null, refreshToken: null } as any);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders AffiliatePortal enrollment & metrics for signed-in associate", async () => {
    useAuthStore.setState({ user: { id: "a1", role: "AFFILIATE", name: "Creator" }, token: "tok" } as any);
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/ecosystem/affiliates/me")) {
        return Promise.resolve({
          data: {
            enrolled: true,
            profile: {
              id: "ap1",
              affiliateCode: "BMCREA123",
              channelName: "Industrial Tech Channel",
              platformType: "YOUTUBE",
              commissionRatePercent: 4,
              status: "ACTIVE",
              totalClicks: 42,
              totalOrders: 3,
              totalEarnedInr: 2400,
              paidOutInr: 800,
              links: [],
              commissions: [],
            },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <AffiliatePortal />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/BharathMart Associates Portal/i)).toBeTruthy();
      expect(screen.getAllByText(/BMCREA123/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/SiteStripe Link Generator/i).length).toBeGreaterThan(0);
    });
  });

  it("renders DeliveryPortal load board & active route tracker for carrier", async () => {
    useAuthStore.setState({ user: { id: "d1", role: "DELIVERY_PARTNER", name: "Fleet Partner" }, token: "tok" } as any);
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/ecosystem/delivery-partner/me")) {
        return Promise.resolve({
          data: {
            enrolled: true,
            profile: {
              id: "dp1",
              fullName: "Coimbatore Logistics",
              phone: "9876543210",
              vehicleType: "MINI_TRUCK",
              vehicleRegNumber: "TN37BM9001",
              operatingCities: ["Coimbatore"],
              isAvailable: true,
              verificationStatus: "VERIFIED",
              totalDeliveries: 7,
              rating: 4.9,
              assignments: [],
            },
          },
        });
      }
      if (url.includes("/ecosystem/delivery-partner/loads")) {
        return Promise.resolve({
          data: {
            verificationStatus: "VERIFIED",
            openLoads: [
              {
                orderId: "ord_12345678",
                status: "CONFIRMED",
                pickupCity: "Coimbatore",
                pickupState: "Tamil Nadu",
                sellerName: "Technopac Works",
                dropCity: "Bengaluru",
                dropState: "Karnataka",
                dropPincode: "560001",
                itemCount: 2,
                estimatedPayoutInr: 450,
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <DeliveryPortal />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Fleet & Last-Mile Delivery Portal/i)).toBeTruthy();
      expect(screen.getByText(/Technopac Works/i)).toBeTruthy();
      expect(screen.getByText(/Claim Load/i)).toBeTruthy();
    });
  });

  it("renders SellerEcosystemTab modes (team, brands, exporter) & Admin EcosystemModerationTab", async () => {
    useAuthStore.setState({ user: { id: "adm", role: "ADMIN", name: "Admin" }, token: "tok" } as any);
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/international-leads")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: { members: [], brands: [], claims: [], iecCode: "3310023780", readinessScore: 80, affiliates: [], pendingCommissions: [] } });
    });

    const { rerender } = render(
      <MemoryRouter>
        <SellerEcosystemTab mode="team" />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Seller Team & Multi-User Permissions/i)).toBeTruthy());

    rerender(
      <MemoryRouter>
        <SellerEcosystemTab mode="brands" />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Amazon-Style Brand Registry/i)).toBeTruthy());

    rerender(
      <MemoryRouter>
        <SellerEcosystemTab mode="exporter" />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/IndiaMART Verified Exporter Desk/i)).toBeTruthy());

    rerender(
      <MemoryRouter>
        <EcosystemModerationTab />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Trademark Registry Applications/i)).toBeTruthy());
  });

  it("renders BharathMart original BharathAssure™ & KYC Verified seals without IndiaMART TrustSEAL branding", () => {
    const { container } = render(
      <TrustBadges
        seller={{
          id: "s1",
          companyName: "Technopac Automation",
          accountType: "B2B",
          verificationStatus: "VERIFIED",
          trustBadgeTier: "TRUSTSEAL",
        } as any}
      />
    );
    expect(screen.getByText(/KYC Verified/i)).toBeTruthy();
    expect(screen.getByText(/BharathAssure/i)).toBeTruthy();
    expect(container.textContent).not.toMatch(/TrustSEAL/i);
  });
});
