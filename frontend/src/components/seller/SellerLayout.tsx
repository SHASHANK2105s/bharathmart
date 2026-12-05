import { ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, LogOut, Menu, RefreshCw, Store, User as UserIcon, X } from "lucide-react";
import { useAuthStore } from "../../store/authStore";
import { api } from "../../api/client";

export interface SellerNavItem {
  key: string;
  label: string;
  icon: typeof Store;
  badge?: number;
}

interface SellerLayoutProps {
  navItems: SellerNavItem[];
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

// Seller console shell — the same dark-sidebar + light-content chrome as
// AdminLayout (components/admin/AdminLayout.tsx), kept as its own
// component rather than a shared one so the seller and admin consoles
// can diverge (nav items, role label) without one console's changes
// risking a regression in the other.
export default function SellerLayout({
  navItems,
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

  return (
    <div className="min-h-screen flex bg-gray-100 dark:bg-dark-surface">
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
              <Store size={18} />
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-sm leading-tight truncate">BharathMart</p>
              <p className="text-[11px] text-white/50 leading-tight">Seller Console</p>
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

        <p className="px-5 pt-4 pb-2 text-[10px] font-bold tracking-wider text-white/40 uppercase truncate">
          {user?.name ?? "Seller"} · {storeTypeLabel}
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
            onClick={handleSwitchToBuyer}
            disabled={switching}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-emerald-400 hover:bg-emerald-950/40 hover:text-emerald-300 transition cursor-pointer"
          >
            <UserIcon size={15} /> Switch to Buyer Mode
          </button>
          <Link
            to="/"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-white/50 hover:bg-white/5 hover:text-white"
          >
            ← Back to Storefront
          </Link>
          <button
            onClick={logout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-brand-red/90 hover:bg-brand-red/10"
          >
            <LogOut size={15} /> Log Out
          </button>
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
              onClick={() => onSelect("notifications")}
              className="icon-btn-glass text-gray-500 hover:text-brand-blue"
              title="Notification Settings & Alerts"
            >
              <Bell size={16} />
            </button>
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-blue to-brand-purple flex items-center justify-center text-white text-sm font-bold shrink-0">
              {(user?.name ?? "S").charAt(0).toUpperCase()}
            </div>
          </div>
        </header>

        <main className="p-6 md:p-8">{children}</main>
      </div>
    </div>
  );
}
