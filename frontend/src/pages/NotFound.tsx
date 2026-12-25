import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Search, Home, Package, Factory, Wrench, Compass } from "lucide-react";
import { useSeo } from "../utils/useSeo";

export default function NotFound() {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();

  useSeo({
    title: "Page Not Found (404)",
    description: "The requested BharathMart page could not be found. Search products, verified suppliers, or services.",
    robots: "noindex,nofollow",
  });

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate("/products");
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-16 sm:py-24 text-center">
      <div className="bg-white/85 dark:bg-slate-900/90 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-3xl p-8 sm:p-12 shadow-xl">
        <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800 flex items-center justify-center text-brand-blue dark:text-blue-400">
          <Compass size={32} />
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F97316] mb-2">Error 404</p>
        <h1 className="font-display font-extrabold text-2xl sm:text-4xl text-slate-900 dark:text-white mb-3">
          We couldn&apos;t find that page
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto mb-8">
          The link may be outdated or moved during a catalog update. Search across products, verified Indian manufacturers, or installation services below.
        </p>

        <form onSubmit={handleSearch} className="max-w-md mx-auto flex gap-2 mb-8">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search machines, spares, suppliers..."
              aria-label="Search BharathMart catalog"
              className="input-glass w-full pl-10 pr-3 py-2.5 text-sm"
            />
          </div>
          <button type="submit" className="btn-primary text-xs px-5 py-2.5 shrink-0">
            Search
          </button>
        </form>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-semibold">
          <Link
            to="/"
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-brand-blue hover:text-white text-slate-800 dark:text-slate-200 transition"
          >
            <Home size={14} /> Home
          </Link>
          <Link
            to="/products"
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-brand-blue hover:text-white text-slate-800 dark:text-slate-200 transition"
          >
            <Package size={14} /> Catalog
          </Link>
          <Link
            to="/suppliers"
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-brand-blue hover:text-white text-slate-800 dark:text-slate-200 transition"
          >
            <Factory size={14} /> Suppliers
          </Link>
          <Link
            to="/services"
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-brand-blue hover:text-white text-slate-800 dark:text-slate-200 transition"
          >
            <Wrench size={14} /> Services
          </Link>
        </div>
      </div>
    </div>
  );
}
