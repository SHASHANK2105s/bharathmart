import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search, User as UserIcon, LogOut, Heart, ShoppingCart } from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useCartStore } from "../store/cartStore";

export default function Header() {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const cartCount = useCartStore((state) => state.totalItems());

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (query.trim()) navigate(`/search?q=${encodeURIComponent(query.trim())}`);
  }

  return (
    <header className="glass-nav">
      <div className="max-w-7xl mx-auto px-4 py-3 flex items-center gap-6">
        <Link to="/" className="shrink-0 flex items-baseline gap-0.5">
          <span className="font-display font-extrabold text-2xl text-brand-blue">Bharath</span>
          <span className="font-display font-extrabold text-2xl text-brand-red">Mart</span>
        </Link>

        <form onSubmit={handleSearch} className="flex-1 max-w-2xl hidden md:flex">
          <div className="flex w-full rounded-xl overflow-hidden bg-white/60 backdrop-blur-sm border border-white/60 ring-1 ring-white/40 shadow-[inset_0_1px_3px_rgba(31,36,48,0.06)] focus-within:ring-2 focus-within:ring-brand-blue/30 transition">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              type="text"
              placeholder="Search products, suppliers, categories..."
              className="flex-1 px-4 py-2 outline-none text-sm bg-transparent placeholder:text-gray-400"
            />
            <button
              type="submit"
              className="relative bg-hero-gradient text-white px-4 flex items-center gap-1 hover:brightness-110 transition"
            >
              <Search size={18} />
            </button>
          </div>
        </form>

        <Link
          to="/post-requirement"
          className="btn-primary hidden lg:inline-flex text-sm py-2 px-4"
        >
          Post Your Requirement
        </Link>

        {user ? (
          <div className="flex items-center gap-3">
            {user.role === "BUYER" && (
              <Link to="/wishlist" className="icon-btn-glass text-gray-400 hover:text-brand-red" title="Wishlist">
                <Heart size={16} />
              </Link>
            )}
            {user.role === "BUYER" && (
              <Link to="/cart" className="icon-btn-glass relative text-gray-400 hover:text-brand-blue" title="Cart">
                <ShoppingCart size={16} />
                {cartCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-brand-red text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center leading-none">
                    {cartCount > 9 ? "9+" : cartCount}
                  </span>
                )}
              </Link>
            )}
            <Link
              to={
                user.role === "SELLER"
                  ? "/dashboard/seller"
                  : user.role === "AGENT"
                  ? "/dashboard/agent"
                  : user.role === "ADMIN"
                  ? "/admin"
                  : "/dashboard/buyer"
              }
              className="flex items-center gap-1.5 text-sm font-medium text-brand-text hover:text-brand-blue"
            >
              <UserIcon size={18} /> {user.name.split(" ")[0]}
            </Link>
            <button onClick={logout} className="icon-btn-glass text-gray-400 hover:text-brand-red" title="Log out">
              <LogOut size={15} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <Link to="/login" className="text-sm font-semibold text-brand-blue hover:underline">
              Login
            </Link>
            <Link to="/signup" className="btn-blue text-sm py-2 px-4">
              Sign Up
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
