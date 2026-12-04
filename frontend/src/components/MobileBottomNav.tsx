import { Link, useLocation } from "react-router-dom";
import { Home, Factory, Layers, Wrench, Sparkles, ShoppingCart, User } from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";

export default function MobileBottomNav() {
  const { pathname } = useLocation();
  const { user } = useAuthStore();
  const cartCount = useCartStore((state) => state.totalItems());

  // Hide on admin routes or checkout
  if (pathname.startsWith("/admin") || pathname.startsWith("/checkout")) {
    return null;
  }

  const navItems = [
    {
      label: "Home",
      to: "/",
      icon: Home,
      active: pathname === "/",
    },
    {
      label: "Machines",
      to: "/products",
      icon: Factory,
      active: pathname.startsWith("/products") || pathname.startsWith("/category") || pathname.startsWith("/search"),
    },
    {
      label: "Turnkey",
      to: "/turnkey-solutions",
      icon: Layers,
      active: pathname.startsWith("/turnkey"),
    },
    {
      label: "Service",
      to: "/book-service",
      icon: Wrench,
      active: pathname.startsWith("/book-service") || pathname.startsWith("/service"),
      accent: true,
    },
    {
      label: "Get Quote",
      to: "/post-requirement",
      icon: Sparkles,
      active: pathname.startsWith("/post-requirement") || pathname.startsWith("/post-buy-requirement"),
      highlight: true,
    },
  ];

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-950/95 backdrop-blur-2xl border-t border-white/15 shadow-[0_-8px_30px_rgba(0,0,0,0.8)] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 h-14 max-w-lg mx-auto px-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.active;
          return (
            <Link
              key={item.label}
              to={item.to}
              className={`flex flex-col items-center justify-center relative transition-all duration-150 active:scale-90 ${
                isActive
                  ? item.accent
                    ? "text-cyan-400 font-bold"
                    : item.highlight
                    ? "text-amber-400 font-bold"
                    : "text-emerald-400 font-bold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {/* Active Neon Accent Indicator on Top */}
              {isActive && (
                <div
                  className={`absolute top-0 w-8 h-[2.5px] rounded-full shadow-[0_0_10px_currentColor] ${
                    item.accent
                      ? "bg-cyan-400 shadow-cyan-400/80"
                      : item.highlight
                      ? "bg-amber-400 shadow-amber-400/80"
                      : "bg-emerald-400 shadow-emerald-400/80"
                  }`}
                />
              )}

              <div className="relative mt-1">
                <Icon
                  size={19}
                  className={`${isActive ? "scale-110 drop-shadow-[0_0_8px_currentColor]" : ""} transition-transform`}
                />
              </div>
              <span className="text-[10px] tracking-tight mt-1 truncate max-w-[62px] leading-none">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
