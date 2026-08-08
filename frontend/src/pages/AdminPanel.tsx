import { useEffect, useState } from "react";
import { LayoutDashboard, Users, Store, Briefcase, Package, ShoppingBag, FolderTree, Star, Flag } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import OverviewTab from "../components/admin/OverviewTab";
import UsersTab from "../components/admin/UsersTab";
import SellersTab from "../components/admin/SellersTab";
import AgentsTab from "../components/admin/AgentsTab";
import ProductsTab from "../components/admin/ProductsTab";
import OrdersTab from "../components/admin/OrdersTab";
import CategoriesTab from "../components/admin/CategoriesTab";
import ReviewsTab from "../components/admin/ReviewsTab";
import ReportsTab from "../components/admin/ReportsTab";

type Tab = "overview" | "users" | "sellers" | "agents" | "products" | "orders" | "categories" | "reviews" | "reports";

interface Stats {
  totalBuyers: number;
  totalSellers: number;
  totalAgents: number;
  activeSellers: number;
  activeProducts: number;
  totalInquiries: number;
  totalOrders: number;
  pendingSellers: number;
  pendingProducts: number;
  pendingAgents: number;
  openReports: number;
}

const tabs: { key: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "users", label: "Users", icon: Users },
  { key: "sellers", label: "Sellers", icon: Store },
  { key: "agents", label: "Agents", icon: Briefcase },
  { key: "products", label: "Products", icon: Package },
  { key: "orders", label: "Orders", icon: ShoppingBag },
  { key: "categories", label: "Categories", icon: FolderTree },
  { key: "reviews", label: "Reviews", icon: Star },
  { key: "reports", label: "Reports", icon: Flag },
];

export default function AdminPanel() {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (user?.role === "ADMIN") api.get("/admin/stats").then((res) => setStats(res.data));
  }, [user, tab]);

  if (!user || user.role !== "ADMIN") {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-gray-400">Admin access only.</div>;
  }

  const attentionCount =
    (stats?.pendingSellers ?? 0) + (stats?.pendingProducts ?? 0) + (stats?.pendingAgents ?? 0) + (stats?.openReports ?? 0);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display font-bold text-2xl">Admin Panel</h1>
          <p className="text-sm text-gray-500">Full control over BharathMart — users, listings, orders & moderation</p>
        </div>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {tabs.map((t) => {
          const Icon = t.icon;
          const badge =
            t.key === "sellers"
              ? stats?.pendingSellers
              : t.key === "products"
              ? stats?.pendingProducts
              : t.key === "agents"
              ? stats?.pendingAgents
              : t.key === "reports"
              ? stats?.openReports
              : undefined;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 ${tab === t.key ? "tab-glass-active" : "tab-glass"}`}
            >
              <Icon size={14} />
              {t.label}
              {!!badge && (
                <span className="ml-0.5 text-[10px] font-bold bg-brand-red text-white rounded-full w-4 h-4 flex items-center justify-center leading-none">
                  {badge > 9 ? "9+" : badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tab === "overview" && <OverviewTab stats={stats} />}
      {tab === "users" && <UsersTab />}
      {tab === "sellers" && <SellersTab />}
      {tab === "agents" && <AgentsTab />}
      {tab === "products" && <ProductsTab />}
      {tab === "orders" && <OrdersTab />}
      {tab === "categories" && <CategoriesTab />}
      {tab === "reviews" && <ReviewsTab />}
      {tab === "reports" && <ReportsTab />}

      {attentionCount === 0 && tab === "overview" && (
        <p className="text-xs text-gray-400 mt-6 text-center">Everything's caught up — no pending approvals right now.</p>
      )}
    </div>
  );
}
