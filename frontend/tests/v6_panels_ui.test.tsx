import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminPanel from "../src/pages/AdminPanel";
import CookieConsentBanner from "../src/components/CookieConsentBanner";
import Terms from "../src/pages/Terms";
import ApiKeysTab from "../src/components/seller/ApiKeysTab";
import { api } from "../src/api/client";
import { useAuthStore } from "../src/store/authStore";

vi.mock("../src/api/client", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
  },
}));

describe("BharathMart V6 Specialized Panels UI & Role Routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/v6/devops/overview")) {
        return Promise.resolve({
          data: {
            applicationVersion: "6.0.0",
            nodeEnv: "test",
            environments: {
              production: { status: "STANDBY_LOCAL", versionTag: "6.0.0", domain: "bharathmart.up.railway.app" },
              staging: { status: "READY", versionTag: "6.0.0-rc" },
            },
            health: {
              frontend: { status: "CONFIGURED", urlConfigured: true },
              backend: { status: "HEALTHY", uptimeSeconds: 120, apiP95LatencyMs: 18, apiErrorRatePct: 0 },
              database: { status: "HEALTHY", latencyMs: 4.1, appliedMigrationsCount: 58 },
              redis: { configured: false, status: "UNCONFIGURED" },
              aiServices: [],
            },
            sslAndDomain: { hostname: "bharathmart.up.railway.app", error: "Probe not run" },
            migrations: [],
            maintenance: { maintenanceActive: false },
            featureFlags: { escrowEnabled: true },
            failedDeploymentEventsCount: 0,
            releases: [],
            recentEvents: [],
            runbooks: [],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });
  });

  it("blocks BUYER accounts with an explicit Access Denied screen", () => {
    useAuthStore.setState({
      user: { id: "b1", name: "Buyer User", email: "buyer@test.in", role: "BUYER" },
      token: "t",
    } as any);

    render(
      <MemoryRouter>
        <AdminPanel />
      </MemoryRouter>
    );

    expect(screen.getByText(/Access Denied/i)).toBeInTheDocument();
  });

  it("renders DevOps & Deployment Governance for DEVOPS_ENGINEER and hides Finance/Workforce tabs", async () => {
    useAuthStore.setState({
      user: { id: "d1", name: "DevOps User", email: "devops@bharathmart.in", role: "DEVOPS_ENGINEER" },
      token: "t",
    } as any);

    render(
      <MemoryRouter>
        <AdminPanel />
      </MemoryRouter>
    );

    await waitFor(
      () => {
        expect(screen.getByRole("heading", { name: /DevOps & Deployment Governance/i })).toBeInTheDocument();
      },
      { timeout: 4000 }
    );
    expect(screen.queryByText(/Workforce & Roles/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Finance & GST/i)).not.toBeInTheDocument();
  });

  it("renders Terms page with active published LegalPolicyVersion from /privacy/policies/active", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/privacy/policies/active")) {
        return Promise.resolve({
          data: [
            {
              id: "pol-1",
              policyType: "TERMS_OF_SERVICE",
              version: "2026.12-v6",
              summary: "Updated B2B escrow & DPDP disclosures",
              effectiveFrom: "2026-12-01T00:00:00.000Z",
            },
          ],
        });
      }
      return Promise.resolve({ data: {} });
    });

    render(
      <MemoryRouter>
        <Terms />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Active Governance Version: 2026\.12-v6/i)).toBeInTheDocument();
    });
  });

  it("renders CookieConsentBanner and syncs consent choice to POST /privacy/consent", async () => {
    localStorage.clear();
    (api.post as any).mockResolvedValue({ data: { recorded: true } });

    render(<CookieConsentBanner />);

    const acceptBtn = screen.getByRole("button", { name: /Accept All/i });
    fireEvent.click(acceptBtn);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        "/privacy/consent",
        expect.objectContaining({ analyticsCookies: true, marketingCookies: true })
      );
    });
  });

  it("renders Seller Developer Portal ApiKeysTab with scoped permissions & OpenAPI contract", async () => {
    (api.get as any).mockImplementation((url: string) => {
      if (url.includes("/seller/api-keys/usage")) {
        return Promise.resolve({ data: { callsLast24h: 12, errorCallsLast24h: 0, webhookDeliveries: [] } });
      }
      if (url.includes("/seller/api-keys")) {
        return Promise.resolve({ data: [] });
      }
      return Promise.resolve({ data: {} });
    });

    render(<ApiKeysTab />);

    await waitFor(() => {
      expect(screen.getByText(/\/api\/v1\/seller\/openapi\.json/i)).toBeInTheDocument();
      expect(screen.getByText(/products:read/i)).toBeInTheDocument();
    });
  });
});
