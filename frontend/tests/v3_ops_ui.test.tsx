import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import CommandCenterTab from "../src/components/admin/CommandCenterTab";
import SellerTasksTab from "../src/components/seller/SellerTasksTab";
import BuyerAssistantTab from "../src/components/buyer/BuyerAssistantTab";
import { api } from "../src/api/client";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

vi.mock("../src/store/cartStore", () => ({
  useCartStore: (sel: any) => sel({ add: vi.fn() }),
}));

describe("BharathMart V3 Operations UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders CommandCenterTab metrics and exception queue", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/command-center")) {
        return Promise.resolve({
          data: {
            generatedAt: new Date().toISOString(),
            metrics: {
              totalOrders: 42,
              ordersAwaitingProcessing: 5,
              failedOrders: 1,
              paymentFailures: 1,
              pendingRefunds: 2,
              pendingSettlements: 3,
              delayedShipments: 0,
              openDisputes: 1,
              pendingSellerVerification: 2,
              pendingProductApprovals: 4,
              unansweredRfqs: 1,
              failedBackgroundJobs: 0,
              integrationOutages: 0,
              databaseHealth: { status: "HEALTHY", latencyMs: 3.2 },
              aiServiceHealth: { total: 4, healthy: 0, status: "FALLBACK_ACTIVE" },
              notificationDeliveryFailures: 0,
              criticalSecurityAlerts: 0,
            },
            exceptionQueue: [
              {
                id: "al_1",
                category: "PAYMENT",
                severity: "HIGH",
                title: "Payment Failure on Order #ORD12345",
                description: "Gateway timeout",
                status: "OPEN",
                createdAt: new Date().toISOString(),
                activities: [],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { staffUsers: [] } });
    });

    render(<CommandCenterTab />);
    await waitFor(() => {
      expect(screen.getByText(/Marketplace Command Center/i)).toBeInTheDocument();
      expect(screen.getByText(/Payment Failure on Order #ORD12345/i)).toBeInTheDocument();
      expect(screen.getByText(/42/)).toBeInTheDocument();
    });
  });

  it("renders SellerTasksTab daily tasks", async () => {
    (api.get as any).mockResolvedValueOnce({
      data: {
        summary: { totalOpen: 2, urgentCount: 1, highCount: 1, completedCount: 0 },
        tasks: [
          {
            id: "st_1",
            taskType: "PENDING_ORDER",
            priority: "URGENT",
            status: "OPEN",
            title: "Confirm & dispatch Order #11223344",
            description: "Order placed awaiting shipment",
          },
        ],
      },
    });

    render(<SellerTasksTab />);
    await waitFor(() => {
      expect(screen.getByText(/Today's Seller Business Task Center/i)).toBeInTheDocument();
      expect(screen.getByText(/Confirm & dispatch Order #11223344/i)).toBeInTheDocument();
    });
  });

  it("renders BuyerAssistantTab reorder assistant", async () => {
    (api.get as any).mockResolvedValueOnce({
      data: {
        activeDeliveries: [],
        refundTracking: [],
        invoices: [],
        reorderAssistant: [
          {
            productId: "p_1",
            name: "Heavy Duty Vacuum Sealer",
            sellerName: "Technopac Systems",
            livePrice: 12500,
            purchasableNow: true,
            timesOrdered: 3,
            lastQuantity: 2,
          },
        ],
      },
    });

    render(<BuyerAssistantTab />);
    await waitFor(() => {
      expect(screen.getByText(/Buyer Smart Procurement/i)).toBeInTheDocument();
      expect(screen.getByText(/Heavy Duty Vacuum Sealer/i)).toBeInTheDocument();
    });
  });
});
