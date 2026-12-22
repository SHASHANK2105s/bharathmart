import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AccountHealthTab from "../src/components/seller/AccountHealthTab";
import TradeKhataTab from "../src/components/seller/TradeKhataTab";
import AccountHealthAdminTab from "../src/components/admin/AccountHealthAdminTab";
import TelesalesRenewalsTab from "../src/components/admin/TelesalesRenewalsTab";
import DeveloperPortal from "../src/pages/DeveloperPortal";

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();
const mockPut = vi.fn();

vi.mock("../src/api/client", () => ({
  api: {
    get: (...args: any[]) => mockGet(...args),
    post: (...args: any[]) => mockPost(...args),
    patch: (...args: any[]) => mockPatch(...args),
    put: (...args: any[]) => mockPut(...args),
    delete: vi.fn(),
  },
}));

vi.mock("../src/store/authStore", () => ({
  useAuthStore: () => ({
    user: { id: "u1", name: "Super Admin", email: "admin@bharathmart.local", role: "SUPER_ADMIN" },
  }),
}));

describe("Amazon & IndiaMART Additional Panels UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockImplementation(async (url: string) => {
      if (url === "/panels/account-health/me") {
        return {
          data: {
            sellerId: "sel1",
            companyName: "Test Works",
            ahrScore: 960,
            ratingBand: "HEALTHY",
            metrics: {
              totalOrders: 12,
              orderDefectRatePct: 0,
              orderDefectTargetPct: 1,
              lateShipmentRatePct: 0,
              lateShipmentTargetPct: 4,
              cancellationRatePct: 0,
              cancellationTargetPct: 2.5,
              openViolationsCount: 1,
              appealsPendingCount: 0,
              reinstatedCount: 0,
            },
            violations: [
              {
                id: "v1",
                category: "LATE_SHIPMENT",
                severity: "MEDIUM",
                pointsDeducted: 40,
                title: "Dispatch SLA Delay Warning",
                description: "Submit courier SLA plan.",
                status: "OPEN",
                createdAt: new Date().toISOString(),
              },
            ],
          },
        };
      }
      if (url === "/panels/trade-khata") {
        return {
          data: {
            summary: {
              totalCreditGiven: 20000,
              totalReceived: 5000,
              totalReceivableInr: 15000,
              totalAdvancePayableInr: 0,
              overduePartiesCount: 1,
              partyCount: 1,
            },
            parties: [
              {
                partyName: "Apex Agro Industries",
                partyPhone: "9876543210",
                partyGstin: null,
                totalGave: 20000,
                totalReceived: 5000,
                netBalance: 15000,
                overdueInr: 15000,
                lastEntryAt: new Date().toISOString(),
              },
            ],
            entries: [],
          },
        };
      }
      if (url === "/panels/admin/account-health") {
        return {
          data: {
            summary: { totalViolations: 1, openCount: 1, appealsPendingCount: 0, reinstatedCount: 0 },
            violations: [],
            sellersOverview: [{ id: "sel1", companyName: "Test Works", ahrScore: 960 }],
          },
        };
      }
      if (url === "/panels/admin/telesales") {
        return {
          data: {
            summary: { totalSellers: 1, assignedCount: 1, renewalDueCount: 1, activeNachCount: 1, pendingNachCount: 0 },
            sellers: [
              {
                sellerId: "sel1",
                companyName: "Test Works",
                membershipTier: "GOLD",
                accountType: "B2B",
                owner: { name: "Ravi", email: "ravi@bharathmart.test" },
                assignment: {
                  accountManagerName: "Karthik RM",
                  telesalesStage: "RENEWAL_DUE",
                  nachMandateStatus: "ACTIVE",
                },
              },
            ],
          },
        };
      }
      if (url === "/panels/developer-apps/mine") {
        return {
          data: {
            myApps: [
              {
                id: "app1",
                organizationName: "Tally Sync ISV",
                appName: "BharathMart ERP Bridge",
                appType: "PUBLIC_APPSTORE",
                description: "Real-time catalog and order webhook integration.",
                scopes: ["products:read", "orders:read"],
                clientId: "bm_app_test123",
                clientSecretPrefix: "bm_sec_test12",
                environment: "SANDBOX",
                reviewStatus: "APPROVED",
                sandboxCallsCount: 3,
              },
            ],
            publishedApps: [],
            spApiEndpoints: [
              { scope: "products:read", method: "GET", path: "/api/v1/seller/products", description: "Read catalog listings" },
            ],
          },
        };
      }
      return { data: {} };
    });
  });

  it("renders Amazon Account Health Tab with AHR score and violation notice", async () => {
    render(<MemoryRouter><AccountHealthTab /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/AHR Score: 960 \/ 1000/i)).toBeTruthy());
    expect(screen.getByText(/Dispatch SLA Delay Warning/i)).toBeTruthy();
  });

  it("renders IndiaMART TradeKhata Tab with party receivable balance", async () => {
    render(<MemoryRouter><TradeKhataTab /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/Apex Agro Industries/i)).toBeTruthy());
    expect(screen.getByText(/Get ₹15,000/i)).toBeTruthy();
  });

  it("renders Admin Account Health & Telesales Renewals panels cleanly", async () => {
    render(<MemoryRouter><AccountHealthAdminTab /><TelesalesRenewalsTab /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/Seller Account Health & Policy Appeals Desk/i)).toBeTruthy());
    await waitFor(() => expect(screen.getByText(/Karthik RM/i)).toBeTruthy());
  });

  it("renders SP-API Solution Provider Developer Portal", async () => {
    render(<MemoryRouter><DeveloperPortal /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/BharathMart ERP Bridge/i)).toBeTruthy());
    expect(screen.getByText(/bm_app_test123/i)).toBeTruthy();
  });
});
