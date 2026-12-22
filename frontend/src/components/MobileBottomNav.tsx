import { Link, useLocation } from "react-router-dom";
import { Home, Package, Wrench, ShoppingCart, User } from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";

export default function MobileBottomNav() {
  const { pathname } = useLocation();
  const { user } = useAuthStore();
  const cartCount = useCartStore((state) => state.totalItems());

  if (pathname.startsWith("/admin") || pathname.startsWith("/dashboard/seller") || pathname.startsWith("/checkout")) {
    return null;
  }

  const accountPath = !user
    ? "/login"
    : user.role === "SELLER" || user.sellerTeamAccess
    ? "/dashboard/seller"
    : user.role === "BUYER"
    ? "/dashboard/buyer"
    : user.role === "AGENT"
    ? "/dashboard/agent"
    : user.role === "CLIENT"
    ? "/dashboard/client"
    : user.role === "ENGINEER"
    ? "/dashboard/service"
    : user.role === "SUPPLIER"
    ? "/dashboard/supplier"
    : user.role === "DISTRIBUTOR"
    ? "/dashboard/distributor"
    : user.role === "AFFILIATE"
    ? "/dashboard/affiliate"
    : user.role === "DELIVERY_PARTNER"
    ? "/dashboard/delivery"
    : "/admin";

  const navItems = [
    {
      label: "Home",
      to: "/",
      icon: Home,
      active: pathname === "/",
    },
    {
      label: "Catalog",
      to: "/products",
      icon: Package,
      active: pathname.startsWith("/products") || pathname.startsWith("/category") || pathname.startsWith("/search"),
    },
    {
      label: "Services",
      to: "/services",
      icon: Wrench,
      active: pathname.startsWith("/services"),
    },
    {
      label: "Cart",
      to: "/cart",
      icon: ShoppingCart,
      active: pathname.startsWith("/cart"),
      badge: cartCount,
    },
    {
      label: user ? "Account" : "Log In",
      to: accountPath,
      icon: User,
      active: pathname.startsWith("/dashboard") || pathname.startsWith("/login"),
    },
  ];

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 h-14 max-w-lg mx-auto px-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.active;
          return (
            <Link
              key={item.label}
              to={item.to}
              className={`flex flex-col items-center justify-center relative transition-colors ${
                isActive
                  ? "text-[#F97316] font-bold"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {isActive && <div className="absolute top-0 w-8 h-0.5 rounded-full bg-[#F97316]" />}
              <div className="relative mt-1">
                <Icon size={19} />
                {!!item.badge && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 bg-[#F97316] text-white text-[9px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center leading-none">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] tracking-tight mt-1 truncate max-w-[64px] leading-none">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
