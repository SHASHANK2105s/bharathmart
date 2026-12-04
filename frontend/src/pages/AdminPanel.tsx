import { useEffect, useState } from "react";
import { LayoutDashboard, Users, Store, Briefcase, Package, ShoppingBag, FolderTree, Star, Flag, Image, Landmark, BadgeCheck, ShieldAlert, LifeBuoy, Award, Bot, TrendingUp, Tag, RotateCcw, Sparkles } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AdminStats } from "../types";
import AdminLayout from "../components/admin/AdminLayout";
import OverviewTab from "../components/admin/OverviewTab";
import AnalyticsTab from "../components/admin/AnalyticsTab";
import AIPersonalizationDashboard from "../components/admin/AIPersonalizationDashboard";
import UsersTab from "../components/admin/UsersTab";
import SellersTab from "../components/admin/SellersTab";
import AgentsTab from "../components/admin/AgentsTab";
import ProductsTab from "../components/admin/ProductsTab";
import OrdersTab from "../components/admin/OrdersTab";
import CategoriesTab from "../components/admin/CategoriesTab";
import ReviewsTab from "../components/admin/ReviewsTab";
import ReportsTab from "../components/admin/ReportsTab";
import DisputesTab from "../components/admin/DisputesTab";
import PromoBannersTab from "../components/admin/PromoBannersTab";
import PayoutAccountsTab from "../components/admin/PayoutAccountsTab";
import FinanceSummaryTab from "../components/admin/FinanceSummaryTab";
import TrustBadgeRequestsTab from "../components/admin/TrustBadgeRequestsTab";
import SupportTicketsTab from "../components/admin/SupportTicketsTab";
import SellerCertificationsTab from "../components/admin/SellerCertificationsTab";
import AIAutoPilotTab from "../components/admin/AIAutoPilotTab";
import CouponsTab from "../components/admin/CouponsTab";
import ReturnsRefundsTab from "../components/admin/ReturnsRefundsTab";

type Tab =
  | "overview"
  | "analytics"
  | "personalization"
  | "aiAutoPilot"
  | "users"
  | "sellers"
  | "agents"
  | "products"
  | "orders"
  | "categories"
  | "reviews"
  | "reports"
  | "disputes"
  | "banners"
  | "payoutAccounts"
  | "financeSummary"
  | "trustBadgeRequests"
  | "supportTickets"
  | "sellerCertifications"
  | "coupons"
  | "returns";

const tabs: { key: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "personalization", label: "AI Personalization", icon: Sparkles },
  { key: "analytics", label: "Analytics & BI", icon: TrendingUp },
  { key: "aiAutoPilot", label: "AI AutoPilot", icon: Bot },
  { key: "users", label: "Users", icon: Users },
  { key: "sellers", label: "Sellers", icon: Store },
  { key: "agents", label: "Agents", icon: Briefcase },
  { key: "products", label: "Products", icon: Package },
  { key: "orders", label: "Orders", icon: ShoppingBag },
  { key: "categories", label: "Categories", icon: FolderTree },
  { key: "reviews", label: "Reviews", icon: Star },
  { key: "reports", label: "Reports", icon: Flag },
  { key: "disputes", label: "Disputes", icon: ShieldAlert },
  { key: "banners", label: "Promo Banners", icon: Image },
  { key: "payoutAccounts", label: "Payout Accounts", icon: Landmark },
  { key: "trustBadgeRequests", label: "Trust Badges", icon: BadgeCheck },
  { key: "supportTickets", label: "Support Tickets", icon: LifeBuoy },
  { key: "sellerCertifications", label: "Certifications", icon: Award },
  { key: "coupons", label: "Coupons", icon: Tag },
  { key: "returns", label: "Returns & Refunds", icon: RotateCcw },
];

// FINANCE_ADMIN only ever sees these two — everything else above is
// backed by admin.routes.ts endpoints that reject them with a 403. Full
// ADMIN sees the whole `tabs` list, including these (finance work is a
// subset of admin work, not a separate track for them).
const financeTabs: { key: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "financeSummary", label: "Finance Summary", icon: LayoutDashboard },
  { key: "payoutAccounts", label: "Payout Accounts", icon: Landmark },
  { key: "disputes", label: "Disputes", icon: ShieldAlert },
  { key: "supportTickets", label: "Support Tickets", icon: LifeBuoy },
  { key: "returns", label: "Returns & Refunds", icon: RotateCcw },
];

export default function AdminPanel() {
  const { user } = useAuthStore();
  const isFinanceOnly = user?.role === "FINANCE_ADMIN";
  const [tab, setTab] = useState<Tab>(isFinanceOnly ? "financeSummary" : "overview");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  function loadStats() {
    // /admin/stats is ADMIN-only (see admin.routes.ts) — a FINANCE_ADMIN
    // gets its own read-only rollup instead, fetched inside
    // FinanceSummaryTab itself, so skip this call for them entirely
    // rather than eating a 403 on every tab switch.
    if (user?.role !== "ADMIN") return Promise.resolve();
    return api.get("/admin/stats").then((res) => {
      setStats(res.data);
      setLastUpdated(new Date());
    });
  }

  useEffect(() => {
    loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, tab]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadStats();
    } finally {
      setRefreshing(false);
    }
  }

  if (!user || (user.role !== "ADMIN" && user.role !== "FINANCE_ADMIN")) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Admin access only.</div>;
  }

  const visibleTabs = isFinanceOnly ? financeTabs : tabs;
  const navItems = visibleTabs.map((t) => ({
    key: t.key,
    label: t.label,
    icon: t.icon,
    badge:
      t.key === "sellers"
        ? stats?.pendingSellers
        : t.key === "products"
        ? stats?.pendingProducts
        : t.key === "agents"
        ? stats?.pendingAgents
        : t.key === "reports"
        ? stats?.openReports
        : t.key === "payoutAccounts"
        ? stats?.pendingPayoutAccounts
        : t.key === "trustBadgeRequests"
        ? stats?.pendingTrustBadgeRequests
        : undefined,
  }));

  const activeLabel = visibleTabs.find((t) => t.key === tab)?.label ?? "Dashboard";

  return (
    <AdminLayout
      navItems={navItems}
      activeKey={tab}
      onSelect={(key) => setTab(key as Tab)}
      title={tab === "overview" || tab === "financeSummary" ? `Hi, ${user.name.split(" ")[0]} 👋` : activeLabel}
      subtitle={
        isFinanceOnly
          ? "Payout account verification & financial reconciliation"
          : "Full control over TechnoMart — users, listings, orders & moderation"
      }
      lastUpdated={lastUpdated}
      onRefresh={handleRefresh}
      refreshing={refreshing}
    >
      {tab === "overview" && !isFinanceOnly && <OverviewTab stats={stats} />}
      {tab === "personalization" && !isFinanceOnly && <AIPersonalizationDashboard />}
      {tab === "analytics" && !isFinanceOnly && <AnalyticsTab stats={stats} />}
      {tab === "aiAutoPilot" && !isFinanceOnly && <AIAutoPilotTab />}
      {tab === "users" && !isFinanceOnly && <UsersTab />}
      {tab === "sellers" && !isFinanceOnly && <SellersTab />}
      {tab === "agents" && !isFinanceOnly && <AgentsTab />}
      {tab === "products" && !isFinanceOnly && <ProductsTab />}
      {tab === "orders" && !isFinanceOnly && <OrdersTab />}
      {tab === "categories" && !isFinanceOnly && <CategoriesTab />}
      {tab === "reviews" && !isFinanceOnly && <ReviewsTab />}
      {tab === "reports" && !isFinanceOnly && <ReportsTab />}
      {tab === "disputes" && <DisputesTab />}
      {tab === "banners" && !isFinanceOnly && <PromoBannersTab />}
      {tab === "payoutAccounts" && <PayoutAccountsTab />}
      {tab === "financeSummary" && <FinanceSummaryTab />}
      {tab === "trustBadgeRequests" && !isFinanceOnly && <TrustBadgeRequestsTab />}
      {tab === "supportTickets" && <SupportTicketsTab />}
      {tab === "sellerCertifications" && <SellerCertificationsTab />}
      {tab === "coupons" && !isFinanceOnly && <CouponsTab />}
      {tab === "returns" && <ReturnsRefundsTab />}
    </AdminLayout>
  );
}
