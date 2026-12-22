import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Factory,
  ShoppingBag,
  Wrench,
  FileText,
  Search,
} from "lucide-react";
import { MarketplaceHeroVideo } from "../backgrounds/MarketplaceHeroVideo";
import BharathMartLogo from "../BharathMartLogo";

export default function MotionHero() {
  const navigate = useNavigate();
  const [searchMode, setSearchMode] = useState<"products" | "suppliers" | "services">("products");
  const [searchQuery, setSearchQuery] = useState("");

  function handleHeroSearch(e: FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (searchMode === "suppliers") {
      navigate(q ? `/suppliers?q=${encodeURIComponent(q)}` : "/suppliers");
    } else if (searchMode === "services") {
      navigate("/services");
    } else {
      navigate(q ? `/search?q=${encodeURIComponent(q)}` : "/products");
    }
  }
  const commercialPillars = [
    {
      label: "B2C RETAIL & BULK STORE",
      val: "Verified Catalogs",
      sub: "Direct GST Invoices & Tracking",
    },
    {
      label: "B2B PROCUREMENT ENGINE",
      val: "RFQs & Quotes",
      sub: "Pan-India OEM & Wholesale Hubs",
    },
    {
      label: "COMMERCIAL SERVICES",
      val: "Installation & AMC",
      sub: "SLA-Tracked Technicians",
    },
    {
      label: "QUALITY STANDARDS",
      val: "ISO 9001:2015",
      sub: "& Verified Business KYC",
    },
  ];

  return (
    <section className="relative bg-[#09152B] text-slate-100 overflow-hidden border-b border-slate-800">
      {/* Cinematic Complete Commerce Ecosystem Background Video + Deep Navy Contrast Scrim */}
      <MarketplaceHeroVideo overlayIntensity="medium" />

      {/* Top Ecosystem Identification Bar */}
      <div className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2.5 bg-slate-950/75 border border-white/15 px-3.5 py-1.5 rounded-full text-xs shadow-sm">
          <BharathMartLogo variant="icon" height={20} />
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-200">
            BharathMart{" "}
            <span className="text-[#F97316]">• India Manufactures, Bharat Connects</span>
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 bg-slate-950/70 border border-white/15 px-3.5 py-1.5 rounded-full text-xs text-slate-200">
          <ShieldCheck size={14} className="text-emerald-400" />
          <span className="text-[11px] font-semibold">
            Unified B2C Shopping · B2B Sourcing · Field Services
          </span>
        </div>
      </div>

      {/* Main Hero Foreground Content */}
      <div className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
        <div className="max-w-4xl">
          <div className="inline-flex items-center gap-2 bg-[#F97316]/15 border-l-2 border-[#F97316] px-3.5 py-1.5 mb-5 rounded-r-lg">
            <Factory size={13} className="text-[#F97316]" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-orange-300">
              B2C Retail • B2B Industrial • Certified Services
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-[3.4rem] font-display font-extrabold text-white leading-[1.08] tracking-tight mb-5">
            One Integrated Marketplace for{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#F97316] via-amber-400 to-orange-300">
              Products, Machinery &amp; Services
            </span>
          </h1>

          <p className="text-sm sm:text-lg text-slate-200/95 font-normal leading-relaxed max-w-3xl mb-7 pl-4 border-l-2 border-[#F97316]">
            Buy retail supplies directly, send structured RFQs to verified Indian manufacturers, or book certified technicians for machinery installation, calibration, and annual maintenance — all under one unified commercial account.
          </p>

          {/* Universal Product, Supplier & Service Search */}
          <form
            onSubmit={handleHeroSearch}
            role="search"
            aria-label="Universal marketplace search"
            className="max-w-2xl mb-7 bg-slate-950/80 backdrop-blur-md border border-white/20 ring-1 ring-white/10 rounded-2xl p-1.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 shadow-[0_20px_50px_rgba(2,6,23,0.45)]"
          >
            <select
              aria-label="Search marketplace mode"
              value={searchMode}
              onChange={(e) => setSearchMode(e.target.value as "products" | "suppliers" | "services")}
              className="bg-slate-900 text-slate-100 text-xs font-semibold px-3 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#F97316] shrink-0"
            >
              <option value="products">Products &amp; Bulk</option>
              <option value="suppliers">Verified Suppliers</option>
              <option value="services">Industrial Services</option>
            </select>
            <div className="relative flex-1 flex items-center">
              <Search size={15} className="text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search packaging machinery, wholesale lots, spare parts or services..."
                className="w-full bg-transparent text-sm text-white placeholder:text-slate-400 pl-9 pr-3 py-2.5 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-xs sm:text-sm transition-colors shrink-0"
            >
              Search
            </button>
          </form>

          {/* Distinct Primary CTAs across B2C, B2B & Services */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3.5">
            <Link
              to="/products"
              className="inline-flex items-center justify-center gap-2.5 px-6 sm:px-7 py-3.5 bg-[#F97316] hover:bg-[#EA580C] text-white font-bold text-sm rounded-xl shadow-[0_8px_24px_rgba(249,115,22,0.35)] transition-all duration-200 hover:-translate-y-0.5"
            >
              <ShoppingBag size={17} />
              <span>Shop Products &amp; Machinery</span>
              <ArrowRight size={16} />
            </Link>

            <Link
              to="/post-requirement"
              className="inline-flex items-center justify-center gap-2.5 px-6 sm:px-7 py-3.5 bg-[#1A3FA0] hover:bg-blue-700 text-white font-bold text-sm rounded-xl border border-blue-400/35 shadow-[0_8px_24px_rgba(26,63,160,0.3)] transition-all duration-200 hover:-translate-y-0.5"
            >
              <FileText size={16} />
              <span>Post B2B RFQ</span>
            </Link>

            <Link
              to="/services"
              className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 bg-white/10 hover:bg-white/20 text-white font-semibold text-sm rounded-xl border border-white/25 transition-all duration-200"
            >
              <Wrench size={16} className="text-orange-300" />
              <span>Book Engineering Services</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Commercial Ecosystem Strip */}
      <div className="relative z-20 border-t border-white/15 bg-[#071122]/90 backdrop-blur-md py-4 sm:py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-5">
            {commercialPillars.map((pillar) => (
              <div
                key={pillar.label}
                className="flex flex-col p-3.5 rounded-xl bg-white/[0.04] border border-white/10 border-l-2 border-l-[#F97316]/80"
              >
                <span className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {pillar.label}
                </span>
                <span className="text-base sm:text-xl font-bold text-white tracking-tight mt-0.5">
                  {pillar.val}
                </span>
                <span className="text-[11px] font-medium text-emerald-400 flex items-center gap-1 mt-0.5">
                  <CheckCircle2 size={11} />
                  {pillar.sub}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
