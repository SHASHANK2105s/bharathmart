import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ServiceMarketplace from "../src/pages/ServiceMarketplace";
import ServiceProviderTab from "../src/components/seller/ServiceProviderTab";
import BuyerServicesTab from "../src/components/buyer/BuyerServicesTab";
import ServiceOpsAdminTab from "../src/components/admin/ServiceOpsAdminTab";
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

describe("BharathMart Commercial & Service Marketplace UI Suites", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null });
  });

  it("ServiceMarketplace renders categories, disclosed Sponsored Service badge, and compares providers", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/services/categories") {
        return Promise.resolve({ data: [{ id: "cat-1", name: "Machinery Installation", slug: "install", commissionPercent: 10 }] });
      }
      if (url === "/services/listings") {
        return Promise.resolve({
          data: [
            {
              id: "svc-1",
              title: "Servo VFFS Installation",
              description: "End-to-end mechanical erection",
              scopeOfWork: "Install & calibrate",
              inclusions: [],
              exclusions: [],
              pricingModel: "FIXED",
              basePrice: 5000,
              serviceAreas: ["Chennai"],
              isSponsoredDisplay: true,
              disclosureLabel: "Sponsored Service",
              category: { id: "cat-1", name: "Machinery Installation", slug: "install" },
              provider: { id: "prov-1", businessName: "Alpha Tech Services", verificationStatus: "VERIFIED", avgRating: 4.9, reviewCount: 12, slaComplianceRate: 98 },
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter>
        <ServiceMarketplace />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText(/Servo VFFS Installation/i)).toBeTruthy());
    expect(screen.getByText("Sponsored Service")).toBeTruthy();
    expect(screen.getByText(/Alpha Tech Services/)).toBeTruthy();
  });

  it("ServiceProviderTab loads unified seller provider profile, technicians, bookings, and incoming POs", async () => {
    useAuthStore.setState({ user: { id: "s1", name: "Seller", email: "s@test.in", role: "SELLER" } as any, token: "tok" });
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/services/categories") return Promise.resolve({ data: [{ id: "cat-1", name: "Repair" }] });
      if (url === "/services/providers/me") {
        return Promise.resolve({ data: { id: "prov-1", businessName: "Alpha Field Ops", verificationStatus: "VERIFIED", avgRating: 4.8, city: "Coimbatore", state: "TN" } });
      }
      if (url === "/services/listings/mine") return Promise.resolve({ data: [{ id: "svc-1", title: "AMC Checkup", pricingModel: "FIXED", basePrice: 3000, status: "ACTIVE", isSponsored: false, category: { name: "Repair" } }] });
      if (url === "/services/technicians") return Promise.resolve({ data: [{ id: "t1", name: "R. Sundaram", phone: "9876543210", activeJobsCount: 1 }] });
      if (url === "/services/provider/bookings") return Promise.resolve({ data: [] });
      if (url === "/commerce/b2b/purchase-orders/seller") return Promise.resolve({ data: [{ id: "po-1", poNumber: "PO-991", totalAmountInr: 50000, status: "ISSUED", supplierStatus: "PENDING_SUPPLIER", buyerProfile: { businessName: "Acme Corp" } }] });
      return Promise.resolve({ data: [] });
    });
    (api.post as any).mockResolvedValue({ data: { supplierStatus: "ACCEPTED" } });

    render(
      <MemoryRouter>
        <ServiceProviderTab />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("PO-991")).toBeTruthy());
    fireEvent.click(screen.getByText("Accept PO"));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/commerce/b2b/purchase-orders/po-1/supplier-respond", { action: "ACCEPT" }));
  });

  it("BuyerServicesTab renders service work orders, customer approval signoff, and saved carts", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/services/bookings/mine") {
        return Promise.resolve({
          data: [
            {
              id: "b1",
              bookingNumber: "SBK-101",
              status: "ACCEPTED",
              paymentStatus: "mock_paid:1",
              serviceListing: { title: "Commissioning Job" },
              provider: { businessName: "Alpha Field Ops" },
              workOrder: { id: "wo-1", status: "COMPLETED", finalAmount: 5000, review: null },
              quotations: [],
            },
          ],
        });
      }
      return Promise.resolve({ data: [] });
    });
    (api.patch as any).mockResolvedValue({ data: { status: "CUSTOMER_APPROVED" } });

    render(
      <MemoryRouter>
        <BuyerServicesTab />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText("Approve & Sign Off")).toBeTruthy());
    fireEvent.click(screen.getByText("Approve & Sign Off"));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/services/work-orders/wo-1/status", {
        status: "CUSTOMER_APPROVED",
        customerSignoffName: "Verified Customer Approval",
      })
    );
  });

  it("ServiceOpsAdminTab renders consolidated analytics and Consumer Protection 2027 legal checklist", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url === "/services/admin/overview") return Promise.resolve({ data: { categories: [{ id: "c1", name: "AMC", commissionPercent: 8 }], providers: [] } });
      if (url === "/commerce/analytics/consolidated") {
        return Promise.resolve({
          data: {
            marketplace: { productGmvInr: 120000 },
            b2b: { quoteConversionPct: 45, enterprisePoValueInr: 90000 },
            services: { completedWorkOrders: 5, serviceGrossRevenueInr: 25000, slaCompliancePct: 100, totalBookings: 6 },
          },
        });
      }
      if (url === "/commerce/compliance/ecommerce-2027") {
        return Promise.resolve({
          data: {
            disclaimer: "Technical controls implemented; requires formal review by Indian legal counsel prior to Jan 1, 2027.",
            legalApprovedCount: 1,
            totalItems: 6,
            items: [{ ruleRef: "CPR-2027-DARK-PATTERNS", title: "Prohibition of Dark Patterns", systemControlStatus: "IMPLEMENTED", legalCounselStatus: "PENDING_LEGAL_REVIEW" }],
          },
        });
      }
      if (url === "/commerce/monetisation/plans") return Promise.resolve({ data: [{ planCode: "PROVIDER_FREE", targetRole: "SERVICE_PROVIDER", displayName: "Free", priceInr: 0, durationDays: 365 }] });
      return Promise.resolve({ data: [] });
    });
    (api.patch as any).mockResolvedValue({ data: { legalCounselStatus: "APPROVED" } });

    render(
      <MemoryRouter>
        <ServiceOpsAdminTab />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText(/Prohibition of Dark Patterns/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Record Counsel Signoff/i));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/commerce/compliance/ecommerce-2027/CPR-2027-DARK-PATTERNS", { legalCounselStatus: "APPROVED" }));
  });
});
