import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  MarketplaceHeroBackground,
  IndustrialBackground,
  ManufacturingBackground,
  LogisticsBackground,
  CommerceBackground,
  ServicesBackground,
  AuthBackground,
  DashboardBackground,
} from "../src/components/backgrounds/MarketplaceBackgrounds";
import EnterpriseVideoBackground from "../src/components/EnterpriseVideoBackground";
import MotionHero from "../src/components/motion/MotionHero";
import StartSellingBanner from "../src/components/StartSellingBanner";
import TopCitiesGrid from "../src/components/TopCitiesGrid";
import { ThemeProvider, useTheme } from "../src/context/ThemeContext";
import {
  AlertBanner,
  ActionCardGroup,
  Button,
  EmptyState,
  FinancialCard,
  KpiCard,
  PageHeader,
  ServiceCard,
  SupplierCard,
} from "../src/components/ui";
import UnifiedCrmHub from "../src/components/crm/UnifiedCrmHub";
import { api } from "../src/api/client";

function ThemeProbe() {
  const { theme } = useTheme();
  return <span data-testid="active-theme">{theme}</span>;
}

describe("BharathMart Reusable Background Design System", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults ThemeProvider to light enterprise surface for first-time visitors", () => {
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );
    expect(screen.getByTestId("active-theme").textContent).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("renders curated WebP backgrounds with zero video elements and falls back cleanly on image error", () => {
    const { container } = render(
      <div>
        <MarketplaceHeroBackground />
        <IndustrialBackground />
        <ManufacturingBackground />
        <LogisticsBackground />
        <ServicesBackground />
        <EnterpriseVideoBackground src="/videos/auth-glass-bg.mp4" />
      </div>
    );
    expect(container.querySelectorAll("video")).toHaveLength(0);
    const imgs = container.querySelectorAll("img");
    expect(imgs.length).toBeGreaterThanOrEqual(5);
    expect(imgs[0].getAttribute("src")).toBe("/images/backgrounds/hero-marketplace.webp");
    expect(imgs[0].getAttribute("loading")).toBe("eager");
    expect(container.querySelector('img[src="/images/backgrounds/ecosystem-scene-1-manufacturing.webp"]')).toBeTruthy();
    expect(container.querySelector('img[src="/images/backgrounds/b2b-logistics.webp"]')).toBeTruthy();
    expect(container.querySelector('img[src="/images/backgrounds/services-engineering.webp"]')).toBeTruthy();

    // Simulate failed media load -> component unmounts broken <img> leaving static CSS fallback
    fireEvent.error(imgs[0]);
    expect(container.querySelectorAll("img").length).toBe(imgs.length - 1);
  });

  it("keeps Commerce, Auth, and Dashboard containers video-free and lightweight", () => {
    const { container } = render(
      <MemoryRouter>
        <CommerceBackground>
          <p>Commerce Catalog</p>
        </CommerceBackground>
        <AuthBackground>
          <p>Sign In Panel</p>
        </AuthBackground>
        <DashboardBackground>
          <p>Workspace Area</p>
        </DashboardBackground>
      </MemoryRouter>
    );
    expect(container.querySelectorAll("video")).toHaveLength(0);
    expect(screen.getByText("Commerce Catalog")).toBeInTheDocument();
    expect(screen.getByText("Sign In Panel")).toBeInTheDocument();
    expect(screen.getByText("Workspace Area")).toBeInTheDocument();
  });

  it("renders MotionHero with muted Complete Commerce Ecosystem video and keeps TopCitiesGrid & StartSellingBanner video-free", () => {
    const { container } = render(
      <MemoryRouter>
        <MotionHero />
        <TopCitiesGrid />
        <StartSellingBanner />
      </MemoryRouter>
    );
    const videos = container.querySelectorAll("video");
    expect(videos).toHaveLength(1);
    expect(videos[0].muted).toBe(true);
    expect(videos[0].hasAttribute("loop")).toBe(true);
    expect(videos[0].hasAttribute("playsinline")).toBe(true);
    expect(videos[0].getAttribute("poster")).toBe("/images/backgrounds/ecosystem-hero-poster.webp");
    expect(container.querySelector('video source[src="/videos/bharathmart-ecosystem-hero.mp4"]')).toBeTruthy();
    expect(container.querySelector('video source[src="/videos/bharathmart-ecosystem-hero.webm"]')).toBeTruthy();
    expect(screen.getByRole("search", { name: /Universal marketplace search/i })).toBeInTheDocument();
    const modeSelect = screen.getByRole("combobox", { name: /Search marketplace mode/i });
    const modeValues = Array.from(modeSelect.querySelectorAll("option")).map((o) => o.value);
    expect(modeValues).toEqual(["products", "spares", "suppliers", "services", "technicians"]);
    expect(screen.getByText(/Products, Machinery & Services/i)).toBeInTheDocument();
    expect(screen.getByText(/Find Suppliers From Top Cities/i)).toBeInTheDocument();
    expect(screen.getByText(/Get a free listing in 3 simple steps/i)).toBeInTheDocument();

    // Video error falls back cleanly to static poster without throwing
    fireEvent.error(videos[0]);
    expect(container.querySelectorAll("video")).toHaveLength(0);
    expect(container.querySelector('img[src="/images/backgrounds/ecosystem-hero-poster.webp"]')).toBeTruthy();
  });

  it("omits autoplaying video when prefers-reduced-motion is reduce and preserves poster fallback", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as any;

    try {
      const { MarketplaceHeroVideo } = await import("../src/components/backgrounds/MarketplaceHeroVideo");
      const { container } = render(<MarketplaceHeroVideo />);
      expect(container.querySelectorAll("video")).toHaveLength(0);
      expect(container.querySelector('img[src="/images/backgrounds/ecosystem-hero-poster.webp"]')).toBeTruthy();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});

describe("BharathMart Enterprise UI Design System Components", () => {
  it("renders KpiCard, FinancialCard, ActionCardGroup, PageHeader, and AlertBanner", () => {
    const onRefresh = vi.fn();
    render(
      <MemoryRouter>
        <PageHeader
          title="Enterprise Procurement"
          subtitle="Manage RFQs and supplier quotes cleanly"
          actions={<Button variant="primary" onClick={onRefresh}>Refresh Data</Button>}
        />
        <KpiCard title="Pending Quotes" value={12} trend="+4%" />
        <FinancialCard label="Net Settlement" amount="₹1,45,000" tone="positive" />
        <ActionCardGroup
          title="Quick Workflows"
          items={[
            { label: "Post RFQ", description: "Source bulk industrial parts", icon: <span>RFQ</span>, to: "/post-requirement" },
          ]}
        />
        <AlertBanner variant="warning" title="Verification Pending" message="Upload GST certificate" />
        <EmptyState title="No items yet" description="Adjust filters" />
      </MemoryRouter>
    );
    expect(screen.getByText("Enterprise Procurement")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("₹1,45,000")).toBeInTheDocument();
    expect(screen.getByText("Post RFQ")).toBeInTheDocument();
    expect(screen.getByText("Verification Pending")).toBeInTheDocument();
    expect(screen.getByText("No items yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh Data" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("renders SupplierCard and ServiceCard with clear sponsored disclosure and interactive CTAs", () => {
    const onOpen = vi.fn();
    render(
      <MemoryRouter>
        <SupplierCard
          id="sup-1"
          companyName="Apex Automation Works"
          city="Coimbatore"
          state="Tamil Nadu"
          verified
          rating={4.8}
          responseRate="96% response"
        />
        <ServiceCard
          title="VFFS Line Installation & Commissioning"
          providerName="Technopac Field Engineers"
          category="Installation"
          location="Coimbatore"
          priceLabel="₹25,000"
          pricingModel="FIXED"
          rating={4.9}
          verified
          isSponsored
          onOpen={onOpen}
        />
      </MemoryRouter>
    );
    expect(screen.getByText("Apex Automation Works")).toBeInTheDocument();
    expect(screen.getByLabelText("Verified Supplier")).toBeInTheDocument();
    expect(screen.getByText("Sponsored Service")).toBeInTheDocument();
    expect(screen.getByText("₹25,000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Book / Request Quote" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("renders UnifiedCrmHub live connection metrics and 19-panel launcher links cleanly", async () => {
    const getSpy = vi.spyOn(api, "get").mockResolvedValueOnce({
      data: {
        enabled: true,
        secretConfigured: true,
        publicUrl: "http://localhost:5000",
        health: { reachable: true, baseUrl: "http://127.0.0.1:5000", publicUrl: "http://localhost:5000", details: { panels: 19 } },
        counts: { processed: 14, failed: 0 },
        panels: [
          { slug: "superadmin", label: "Super Admin Control Centre", department: "Executive & Admin", tiers: ["super_admin"], description: "Enterprise SLA controls" },
          { slug: "servicemanager", label: "Service Manager Panel", department: "Service & AMC", tiers: ["service_manager"], description: "Breakdowns & SLA" },
        ],
        recentEvents: [
          { id: "e1", eventId: "inq-1234", eventType: "LEAD_INQUIRY", idempotencyKey: "crm:inq:1", status: "PROCESSED", createdAt: "2026-12-15T10:00:00Z" },
        ],
      },
    } as any);

    render(
      <MemoryRouter>
        <UnifiedCrmHub />
      </MemoryRouter>
    );

    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(screen.getByText("Super Admin Control Centre")).toBeInTheDocument();
    expect(screen.getByText("Service Manager Panel")).toBeInTheDocument();
    expect(screen.getByText("LEAD_INQUIRY")).toBeInTheDocument();
    getSpy.mockRestore();
  });
});
