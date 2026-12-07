import { ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, LogOut, Menu, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useAuthStore } from "../../store/authStore";

export interface AdminNavItem {
  key: string;
  label: string;
  icon: typeof ShieldCheck;
  badge?: number;
}

interface AdminLayoutProps {
  navItems: AdminNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  title: string;
  subtitle: string;
  lastUpdated: Date | null;
  onRefresh: () => void;
  refreshing?: boolean;
  onNotificationsClick?: () => void;
  children: ReactNode;
}

// Standalone admin console shell — a dark fixed sidebar + light content
// area, deliberately its own chrome rather than the customer-facing
// Header/Footer (App.tsx skips those for any /admin route, same way a
// storefront's admin/seller-console area is normally a distinct app
// shell, not the public site with extra tabs bolted on). Brand colors
// carry over (blue/purple active state, not a borrowed accent color) so
// it still reads as TechnoMart, just in "console" mode rather than
// "storefront" mode.
export default function AdminLayout({
  navItems,
  activeKey,
  onSelect,
  title,
  subtitle,
  lastUpdated,
  onRefresh,
  refreshing,
  onNotificationsClick,
  children,
}: AdminLayoutProps) {
  const { user, logout } = useAuthStore();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const roleLabels: Record<string, string> = {
    SUPER_ADMIN: "Super Admin",
    ADMIN: "Operations Admin",
    FINANCE_ADMIN: "Finance Admin",
    FINANCE_OFFICER: "Finance Officer",
    MARKETING_MANAGER: "Marketing Manager",
    DEVOPS_ENGINEER: "DevOps Engineer",
    SECURITY_OFFICER: "Security Officer",
    COMPLIANCE_OFFICER: "Compliance Officer",
    CATALOGUE_MANAGER: "Catalogue Manager",
    CUSTOMER_SUCCESS_MANAGER: "Customer Success",
    LOGISTICS_MANAGER: "Logistics Manager",
    WAREHOUSE_MANAGER: "Warehouse Manager",
    PROCUREMENT_MANAGER: "Procurement Manager",
    INTEGRATION_MANAGER: "Integration Manager",
    SUPPORT_AGENT: "Support Agent",
  };
  const roleBadge = (user?.role && roleLabels[user.role]) || "Operations Console";

  return (
    <div className="min-h-screen flex bg-gray-100 dark:bg-dark-surface dark:bg-dark-bg">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside
        className={`w-64 shrink-0 bg-[#0B1220] text-white flex flex-col h-screen fixed md:sticky top-0 left-0 z-40 transition-transform duration-200 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex items-center justify-between gap-2.5 px-5 py-5 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-blue to-brand-purple flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-sm leading-tight truncate">BharathMart</p>
              <p className="text-[11px] text-white/50 leading-tight">Admin Console</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="md:hidden text-white/70 hover:text-white p-1"
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <p className="px-5 pt-4 pb-2 text-[10px] font-bold tracking-wider text-white/40 uppercase">
          {roleBadge}
        </p>

        <nav className="flex-1 overflow-y-auto px-3 pb-3 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.key === activeKey;
            return (
              <button
                key={item.key}
                onClick={() => {
                  onSelect(item.key);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active ? "bg-gradient-to-r from-brand-blue to-brand-purple text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon size={16} className="shrink-0" />
                <span className="truncate flex-1 text-left">{item.label}</span>
                {!!item.badge && (
                  <span className="text-[10px] font-bold bg-brand-red text-white rounded-full w-4 h-4 flex items-center justify-center leading-none shrink-0">
                    {item.badge > 9 ? "9+" : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-3 py-3 border-t border-white/10 space-y-0.5">
          <button
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-brand-red/90 hover:bg-brand-red/10"
          >
            <LogOut size={16} /> Log Out
          </button>
          <Link
            to="/"
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-white/50 hover:bg-white/5 hover:text-white"
          >
            ← Back to site
          </Link>
        </div>
      </aside>

      {/* Content area */}
      <div className="flex-1 min-w-0">
        <header className="flex items-center justify-between gap-4 px-4 sm:px-6 md:px-8 py-5 bg-white dark:bg-dark-surface2 border-b border-gray-200 dark:border-dark-border">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden icon-btn-glass text-gray-600 dark:text-gray-200 shrink-0"
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-xl md:text-2xl truncate">{title}</h1>
              <p className="text-sm text-gray-500 dark:text-dark-textMuted truncate">{subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {lastUpdated && (
              <span className="hidden sm:inline text-xs text-gray-400">
                Last updated: {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            <button
              onClick={onRefresh}
              disabled={refreshing}
              className="flex items-center gap-1.5 text-xs font-semibold py-2 px-3.5 rounded-xl bg-gradient-to-r from-brand-blue to-brand-purple text-white disabled:opacity-60"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => (onNotificationsClick ? onNotificationsClick() : onSelect("commandCenter"))}
              className="icon-btn-glass text-gray-500 hover:text-brand-blue"
              title="Open Operational Alerts"
            >
              <Bell size={16} />
            </button>
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-blue to-brand-purple flex items-center justify-center text-white text-sm font-bold shrink-0">
              {(user?.name ?? "A").charAt(0).toUpperCase()}
            </div>
          </div>
        </header>

        <main className="p-4 sm:p-6 md:p-8">{children}</main>
      </div>
    </div>
  );
}
