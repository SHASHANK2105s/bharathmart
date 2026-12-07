import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Users,
  Store,
  Briefcase,
  Package,
  ShoppingBag,
  FolderTree,
  Star,
  Flag,
  Image,
  Landmark,
  BadgeCheck,
  ShieldAlert,
  LifeBuoy,
  Award,
  Bot,
  TrendingUp,
  Tag,
  RotateCcw,
  ServerCog,
  Shield,
  Activity,
  Workflow,
  Scale,
  UserCheck,
  DatabaseBackup,
  BarChart3,
  Rocket,
  Gavel,
  Warehouse,
  Building2,
  Plug,
  HeartHandshake,
  Layers,
} from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { AdminStats, Role } from "../types";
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
import DevOpsV6Panel from "../components/admin/v6/DevOpsV6Panel";
import SecurityRiskV6Panel from "../components/admin/v6/SecurityRiskV6Panel";
import ComplianceV6Panel from "../components/admin/v6/ComplianceV6Panel";
import CatalogueV6Panel from "../components/admin/v6/CatalogueV6Panel";
import CrmGrowthV6Panel from "../components/admin/v6/CrmGrowthV6Panel";
import LogisticsWarehouseV6Panel from "../components/admin/v6/LogisticsWarehouseV6Panel";
import B2BProcurementV6Panel from "../components/admin/v6/B2BProcurementV6Panel";
import IntegrationsV6Panel from "../components/admin/v6/IntegrationsV6Panel";
import WorkforceRolesV6Panel from "../components/admin/v6/WorkforceRolesV6Panel";

type Tab =
  | "commandCenter"
  | "overview"
  | "devopsV6"
  | "securityRiskV6"
  | "complianceV6"
  | "catalogueV6"
  | "crmGrowthV6"
  | "logisticsV6"
  | "procurementV6"
  | "integrationsV6"
  | "workforceV6"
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

const allTabs: { key: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "commandCenter", label: "Control Center", icon: ShieldAlert },
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "devopsV6", label: "DevOps & Releases", icon: Rocket },
  { key: "securityRiskV6", label: "Security & Risk", icon: ShieldAlert },
  { key: "complianceV6", label: "Legal & Compliance", icon: Gavel },
  { key: "catalogueV6", label: "Catalogue & PIM", icon: Layers },
  { key: "crmGrowthV6", label: "CRM & Growth", icon: HeartHandshake },
  { key: "logisticsV6", label: "Logistics & Warehouse", icon: Warehouse },
  { key: "procurementV6", label: "B2B Procurement", icon: Building2 },
  { key: "integrationsV6", label: "Partner Integrations", icon: Plug },
  { key: "workforceV6", label: "Workforce & Roles", icon: Users },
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

const ROLE_ALLOWED_TABS: Partial<Record<Role, Tab[]>> = {
  DEVOPS_ENGINEER: ["devopsV6", "jobsIntegrations", "commandCenter", "security"],
  SECURITY_OFFICER: ["securityRiskV6", "commandCenter", "security"],
  COMPLIANCE_OFFICER: ["complianceV6", "commandCenter", "security"],
  CATALOGUE_MANAGER: ["catalogueV6", "products", "categories", "commandCenter", "security"],
  CUSTOMER_SUCCESS_MANAGER: ["crmGrowthV6", "supportTickets", "sellers", "commandCenter", "security"],
  MARKETING_MANAGER: ["crmGrowthV6", "commercialV5", "bi", "banners", "coupons", "commandCenter", "security"],
  LOGISTICS_MANAGER: ["logisticsV6", "orders", "returns", "commandCenter", "security"],
  WAREHOUSE_MANAGER: ["logisticsV6", "commandCenter", "security"],
  PROCUREMENT_MANAGER: ["procurementV6", "commandCenter", "security"],
  INTEGRATION_MANAGER: ["integrationsV6", "jobsIntegrations", "commandCenter", "security"],
  FINANCE_ADMIN: ["financeSummary", "reconciliation", "teamApprovals", "payoutAccounts", "disputes", "supportTickets", "returns", "commandCenter", "security"],
  FINANCE_OFFICER: ["financeSummary", "reconciliation", "teamApprovals", "payoutAccounts", "disputes", "supportTickets", "returns", "commandCenter", "security"],
  SUPPORT_AGENT: ["supportTickets", "disputes", "complianceV6", "commandCenter", "security"],
};

const OPERATIONAL_ROLES = new Set<Role>([
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE_ADMIN",
  "FINANCE_OFFICER",
  "MARKETING_MANAGER",
  "DEVOPS_ENGINEER",
  "SECURITY_OFFICER",
  "COMPLIANCE_OFFICER",
  "CATALOGUE_MANAGER",
  "CUSTOMER_SUCCESS_MANAGER",
  "LOGISTICS_MANAGER",
  "WAREHOUSE_MANAGER",
  "PROCUREMENT_MANAGER",
  "INTEGRATION_MANAGER",
  "SUPPORT_AGENT",
]);

export default function AdminPanel() {
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";
  const isFullAdmin = user?.role === "ADMIN" || isSuperAdmin;
  const isStaff = Boolean(user && OPERATIONAL_ROLES.has(user.role));

  const roleDefaultTab: Tab =
    user?.role && ROLE_ALLOWED_TABS[user.role]?.[0]
      ? ROLE_ALLOWED_TABS[user.role]![0]
      : "overview";

  const [tab, setTab] = useState<Tab>(roleDefaultTab);
  const [analyticsDays, setAnalyticsDays] = useState<number>(30);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const visibleTabs = !user
    ? []
    : isFullAdmin
    ? allTabs.filter((t) => isSuperAdmin || (t.key !== "systemOps" && t.key !== "backupsExportsCost" && t.key !== "workforceV6"))
    : allTabs.filter((t) => ROLE_ALLOWED_TABS[user.role]?.includes(t.key));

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
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.key === tab)) {
      setTab(visibleTabs[0].key);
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

  if (!user || !isStaff) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-2">
        <p className="text-lg font-bold text-gray-800 dark:text-dark-text">Access Denied</p>
        <p className="text-sm text-gray-500">
          This workspace is restricted to authorized BharathMart operational staff roles.
        </p>
      </div>
    );
  }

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
        user.role === "SUPER_ADMIN"
          ? "Super Admin Command Console — RBAC, platform config, escrow, compliance, DevOps & audit logs"
          : `Role-scoped operational workspace (${user.role})`
      }
      lastUpdated={lastUpdated}
      onRefresh={handleRefresh}
      refreshing={refreshing}
      onNotificationsClick={() => setTab("commandCenter")}
    >
      {statsError && isFullAdmin && (
        <div className="mb-4 card p-3 border-red-300 bg-red-50 text-red-700 text-xs flex items-center justify-between">
          <span>{statsError}</span>
          <button onClick={() => loadStats(analyticsDays)} className="underline font-semibold">Retry</button>
        </div>
      )}

      {tab === "commandCenter" && <CommandCenterTab onNavigateTab={(k) => setTab(k as Tab)} />}
      {tab === "overview" && isFullAdmin && <OverviewTab stats={stats} />}
      {tab === "devopsV6" && <DevOpsV6Panel />}
      {tab === "securityRiskV6" && <SecurityRiskV6Panel />}
      {tab === "complianceV6" && <ComplianceV6Panel />}
      {tab === "catalogueV6" && <CatalogueV6Panel />}
      {tab === "crmGrowthV6" && <CrmGrowthV6Panel />}
      {tab === "logisticsV6" && <LogisticsWarehouseV6Panel />}
      {tab === "procurementV6" && <B2BProcurementV6Panel />}
      {tab === "integrationsV6" && <IntegrationsV6Panel />}
      {tab === "workforceV6" && isSuperAdmin && <WorkforceRolesV6Panel />}
      {tab === "commercialV5" && <CommercialMarketingV5Tab />}
      {tab === "bi" && <BusinessIntelligenceTab />}
      {tab === "security" && <AccountSecurityTab />}
      {tab === "analytics" && isFullAdmin && <AnalyticsTab stats={stats} days={analyticsDays} onDaysChange={setAnalyticsDays} />}
      {tab === "workflows" && isFullAdmin && <WorkflowAutomationTab />}
      {tab === "jobsIntegrations" && <JobsAndIntegrationsTab />}
      {tab === "reconciliation" && <ReconciliationTab />}
      {tab === "teamApprovals" && <TeamAndApprovalsTab />}
      {tab === "backupsExportsCost" && isSuperAdmin && <BackupsExportsCostTab />}
      {tab === "governance" && isFullAdmin && <GovernanceAndModerationTab />}
      {tab === "systemOps" && isSuperAdmin && <SystemOpsTab />}
      {tab === "aiAutoPilot" && isFullAdmin && <AIAutoPilotTab />}
      {tab === "users" && isFullAdmin && <UsersTab />}
      {tab === "sellers" && <SellersTab />}
      {tab === "agents" && isFullAdmin && <AgentsTab />}
      {tab === "products" && <ProductsTab />}
      {tab === "orders" && <OrdersTab />}
      {tab === "categories" && <CategoriesTab />}
      {tab === "reviews" && isFullAdmin && <ReviewsTab />}
      {tab === "reports" && isFullAdmin && <ReportsTab />}
      {tab === "disputes" && <DisputesTab />}
      {tab === "banners" && <PromoBannersTab />}
      {tab === "payoutAccounts" && <PayoutAccountsTab />}
      {tab === "financeSummary" && <FinanceSummaryTab />}
      {tab === "trustBadgeRequests" && isFullAdmin && <TrustBadgeRequestsTab />}
      {tab === "supportTickets" && <SupportTicketsTab />}
      {tab === "sellerCertifications" && isFullAdmin && <SellerCertificationsTab />}
      {tab === "coupons" && <CouponsTab />}
      {tab === "returns" && <ReturnsRefundsTab />}
    </AdminLayout>
  );
}
