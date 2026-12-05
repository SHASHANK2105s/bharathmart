import { useEffect, useState } from "react";
import { LayoutDashboard, Users, Store, Briefcase, Package, ShoppingBag, FolderTree, Star, Flag, Image, Landmark, BadgeCheck, ShieldAlert, LifeBuoy, Award, Bot, TrendingUp, Tag, RotateCcw, ServerCog, Shield, Activity, Workflow, Scale, UserCheck, DatabaseBackup, BarChart3 } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AdminStats } from "../types";
import AdminLayout from "../components/admin/AdminLayout";
import OverviewTab from "../components/admin/OverviewTab";
import AnalyticsTab from "../components/admin/AnalyticsTab";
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
import SystemOpsTab from "../components/admin/SystemOpsTab";
import GovernanceAndModerationTab from "../components/admin/GovernanceAndModerationTab";
import CommandCenterTab from "../components/admin/CommandCenterTab";
import WorkflowAutomationTab from "../components/admin/WorkflowAutomationTab";
import JobsAndIntegrationsTab from "../components/admin/JobsAndIntegrationsTab";
import ReconciliationTab from "../components/admin/ReconciliationTab";
import TeamAndApprovalsTab from "../components/admin/TeamAndApprovalsTab";
import BusinessIntelligenceTab from "../components/admin/BusinessIntelligenceTab";
import BackupsExportsCostTab from "../components/admin/BackupsExportsCostTab";
import CommercialMarketingV5Tab from "../components/admin/CommercialMarketingV5Tab";
import AccountSecurityTab from "../components/buyer/AccountSecurityTab";

type Tab =
  | "commandCenter"
  | "overview"
  | "commercialV5"
  | "bi"
  | "analytics"
  | "workflows"
  | "jobsIntegrations"
  | "reconciliation"
  | "teamApprovals"
  | "backupsExportsCost"
  | "aiAutoPilot"
  | "governance"
  | "security"
  | "systemOps"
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
  { key: "commandCenter", label: "Command Center", icon: ShieldAlert },
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "commercialV5", label: "Commercial & Growth V5", icon: TrendingUp },
  { key: "bi", label: "Executive BI & Forecast", icon: BarChart3 },
  { key: "analytics", label: "Analytics & Cohorts", icon: TrendingUp },
  { key: "workflows", label: "Workflow Automation", icon: Workflow },
  { key: "jobsIntegrations", label: "Jobs, Outbox & Health", icon: Activity },
  { key: "reconciliation", label: "Reconciliation & Ledger", icon: Scale },
  { key: "teamApprovals", label: "Team & Approvals", icon: UserCheck },
  { key: "backupsExportsCost", label: "DR, Exports, Cost & Sec", icon: DatabaseBackup },
  { key: "governance", label: "Governance & Trust", icon: Shield },
  { key: "security", label: "Account Security & MFA", icon: Shield },
  { key: "aiAutoPilot", label: "AI AutoPilot", icon: Bot },
  { key: "financeSummary", label: "Finance & GST", icon: Landmark },
  { key: "systemOps", label: "System & Audit Logs", icon: ServerCog },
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

const financeTabs: { key: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "financeSummary", label: "Finance Summary", icon: LayoutDashboard },
  { key: "reconciliation", label: "Reconciliation & Ledger", icon: Scale },
  { key: "teamApprovals", label: "Approvals Desk", icon: UserCheck },
  { key: "payoutAccounts", label: "Payout Accounts", icon: Landmark },
  { key: "disputes", label: "Disputes", icon: ShieldAlert },
  { key: "supportTickets", label: "Support Tickets", icon: LifeBuoy },
  { key: "returns", label: "Returns & Refunds", icon: RotateCcw },
];

const marketingTabs: { key: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "commercialV5", label: "Commercial & Growth V5", icon: TrendingUp },
  { key: "bi", label: "Executive BI & Forecast", icon: BarChart3 },
  { key: "banners", label: "Promo Banners", icon: Image },
  { key: "coupons", label: "Coupons", icon: Tag },
  { key: "security", label: "Account Security & MFA", icon: Shield },
];

export default function AdminPanel() {
  const { user } = useAuthStore();
  const isFinanceOnly = user?.role === "FINANCE_ADMIN";
  const isMarketingOnly = user?.role === "MARKETING_MANAGER";
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const isFullAdmin = user?.role === "ADMIN" || isSuperAdmin;
  const [tab, setTab] = useState<Tab>(
    isFinanceOnly ? "financeSummary" : isMarketingOnly ? "commercialV5" : "overview"
  );
  const [analyticsDays, setAnalyticsDays] = useState<number>(30);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  function loadStats(days = analyticsDays) {
    if (!isFullAdmin) return Promise.resolve();
    setStatsError(null);
    return api
      .get("/admin/stats", { params: { days } })
      .then((res) => {
        setStats(res.data);
        setLastUpdated(new Date());
      })
      .catch((err: any) => {
        setStatsError(err?.response?.data?.error || "Failed to load admin platform statistics.");
      });
  }

  useEffect(() => {
    if (isFinanceOnly && !financeTabs.some((t) => t.key === tab)) {
      setTab("financeSummary");
    }
    if (isMarketingOnly && !marketingTabs.some((t) => t.key === tab)) {
      setTab("commercialV5");
    }
    loadStats(analyticsDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, tab, analyticsDays]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await loadStats(analyticsDays);
    } finally {
      setRefreshing(false);
    }
  }

  if (!user || (!isFullAdmin && !isFinanceOnly && !isMarketingOnly)) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Admin access only.</div>;
  }

  const visibleTabs = isFinanceOnly
    ? financeTabs
    : isMarketingOnly
    ? marketingTabs
    : tabs.filter((t) => isSuperAdmin || (t.key !== "systemOps" && t.key !== "backupsExportsCost"));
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
          : user.role === "SUPER_ADMIN"
          ? "Super Admin Command Console — RBAC, platform config, escrow, moderation & audit logs"
          : "Full control over BharathMart — users, listings, orders, trust & moderation"
      }
      lastUpdated={lastUpdated}
      onRefresh={handleRefresh}
      refreshing={refreshing}
      onNotificationsClick={() => setTab(isFinanceOnly ? "teamApprovals" : "commandCenter")}
    >
      {statsError && !isFinanceOnly && (
        <div className="mb-4 card p-3 border-red-300 bg-red-50 text-red-700 text-xs flex items-center justify-between">
          <span>{statsError}</span>
          <button onClick={() => loadStats(analyticsDays)} className="underline font-semibold">Retry</button>
        </div>
      )}
      {tab === "commandCenter" && !isFinanceOnly && !isMarketingOnly && <CommandCenterTab onNavigateTab={(k) => setTab(k as Tab)} />}
      {tab === "overview" && !isFinanceOnly && !isMarketingOnly && <OverviewTab stats={stats} />}
      {tab === "commercialV5" && (isFullAdmin || isMarketingOnly) && <CommercialMarketingV5Tab />}
      {tab === "bi" && !isFinanceOnly && <BusinessIntelligenceTab />}
      {tab === "security" && <AccountSecurityTab />}
      {tab === "analytics" && !isFinanceOnly && (
        <AnalyticsTab stats={stats} days={analyticsDays} onDaysChange={setAnalyticsDays} />
      )}
      {tab === "workflows" && !isFinanceOnly && <WorkflowAutomationTab />}
      {tab === "jobsIntegrations" && !isFinanceOnly && <JobsAndIntegrationsTab />}
      {tab === "reconciliation" && <ReconciliationTab />}
      {tab === "teamApprovals" && <TeamAndApprovalsTab />}
      {tab === "backupsExportsCost" && isSuperAdmin && <BackupsExportsCostTab />}
      {tab === "governance" && !isFinanceOnly && <GovernanceAndModerationTab />}
      {tab === "systemOps" && isSuperAdmin && <SystemOpsTab />}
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
      {tab === "sellerCertifications" && !isFinanceOnly && <SellerCertificationsTab />}
      {tab === "coupons" && !isFinanceOnly && <CouponsTab />}
      {tab === "returns" && <ReturnsRefundsTab />}
    </AdminLayout>
  );
}
