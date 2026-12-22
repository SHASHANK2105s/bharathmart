import { ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  RefreshCw,
  Store,
  User as UserIcon,
  X,
} from "lucide-react";
import { useAuthStore } from "../../store/authStore";
import { api } from "../../api/client";
import ThemeToggle from "../ThemeToggle";

export interface SellerNavItem {
  key: string;
  label: string;
  icon: typeof Store;
  badge?: number;
}

export interface SellerNavGroup {
  group: string;
  items: SellerNavItem[];
  defaultOpen?: boolean;
}

interface SellerLayoutProps {
  navItems: SellerNavItem[];
  navGroups?: SellerNavGroup[];
  activeKey: string;
  onSelect: (key: string) => void;
  title: string;
  subtitle: string;
  storeTypeLabel: string;
  lastUpdated: Date | null;
  onRefresh: () => void;
  refreshing?: boolean;
  children: ReactNode;
}

export default function SellerLayout({
  navItems,
  navGroups,
  activeKey,
  onSelect,
  title,
  subtitle,
  storeTypeLabel,
  lastUpdated,
  onRefresh,
  refreshing,
  children,
}: SellerLayoutProps) {
  const { user, login, logout } = useAuthStore();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  function toggleGroup(group: string) {
    setCollapsedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  }

  async function handleSwitchToBuyer() {
    setSwitching(true);
    try {
      const res = await api.post("/auth/switch-role", { role: "BUYER" });
      login(res.data.user, res.data.token, res.data.refreshToken);
      navigate("/dashboard/buyer");
    } catch {
      navigate("/dashboard/buyer");
    } finally {
      setSwitching(false);
    }
  }

  const renderNavItem = (item: SellerNavItem) => {
    const Icon = item.icon;
    const active = item.key === activeKey;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => {
          onSelect(item.key);
          setMobileNavOpen(false);
        }}
        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all ${
          active
            ? "bg-gradient-to-r from-[#F97316] to-orange-500 text-white font-semibold shadow-sm ring-1 ring-white/20"
            : "text-slate-300 hover:bg-white/[0.08] hover:text-white"
        }`}
      >
        <Icon size={15} className="shrink-0" />
        <span className="truncate flex-1 text-left">{item.label}</span>
        {!!item.badge && item.badge > 0 && (
          <span
            className={`text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center leading-none shrink-0 ${
              active ? "bg-white text-[#F97316]" : "bg-blue-600 text-white"
            }`}
          >
            {item.badge > 99 ? "99+" : item.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 bg-slate-950/55 z-30 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside
        className={`w-64 shrink-0 bg-[#0F172A] text-white flex flex-col h-screen fixed md:sticky top-0 left-0 z-40 border-r border-slate-800 transition-transform duration-200 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex items-center justify-between gap-2.5 px-4 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#F97316] flex items-center justify-center shrink-0">
              <Store size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-sm leading-tight truncate">BharathMart</p>
              <p className="text-[11px] text-slate-400 leading-tight">Seller Hub</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="md:hidden text-slate-400 hover:text-white p-1"
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <p className="px-4 pt-3 pb-2 text-[10px] font-bold tracking-wider text-slate-400 uppercase truncate">
          {user?.name ?? "Seller"} · {storeTypeLabel}
        </p>

        <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-3">
          {navGroups && navGroups.length > 0 ? (
            navGroups.map((g) => {
              const containsActive = g.items.some((i) => i.key === activeKey);
              const isCollapsed = collapsedGroups[g.group] && !containsActive;
              return (
                <div key={g.group}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.group)}
                    className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 transition"
                  >
                    <span>{g.group}</span>
                    <ChevronDown
                      size={12}
                      className={`transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                    />
                  </button>
                  {!isCollapsed && <div className="mt-1 space-y-0.5">{g.items.map(renderNavItem)}</div>}
                </div>
              );
            })
          ) : (
            <div className="space-y-0.5">{navItems.map(renderNavItem)}</div>
          )}
        </nav>

        <div className="px-3 py-3 border-t border-slate-800 space-y-1">
          <button
            type="button"
            onClick={handleSwitchToBuyer}
            disabled={switching}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-emerald-400 hover:bg-emerald-950/50 transition"
          >
            <UserIcon size={14} /> Switch to Buyer Mode
          </button>
          <Link
            to="/"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:bg-white/10 hover:text-white transition"
          >
            ← Back to Storefront
          </Link>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-red-400 hover:bg-red-950/40 transition"
          >
            <LogOut size={14} /> Log Out
          </button>
        </div>
      </aside>

      {/* Content area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-3.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-lg sm:text-xl truncate text-slate-900 dark:text-white">
                {title}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {lastUpdated && (
              <span className="hidden lg:inline text-xs text-slate-400">
                Updated {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            <ThemeToggle variant="icon" />
            <button
              type="button"
              onClick={() => onSelect("notifications")}
              className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              title="Notification Settings & Alerts"
              aria-label="Notifications"
            >
              <Bell size={16} />
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 text-xs font-semibold py-2 px-3 rounded-lg bg-[#0F172A] hover:bg-brand-blue dark:bg-brand-blue text-white disabled:opacity-60 transition"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <div className="w-8 h-8 rounded-full bg-[#1A3FA0] flex items-center justify-center text-white text-xs font-bold shrink-0">
              {(user?.name ?? "S").charAt(0).toUpperCase()}
            </div>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8 flex-1">{children}</main>
      </div>
    </div>
  );
}
