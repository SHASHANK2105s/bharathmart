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
  const [searchMode, setSearchMode] = useState<"products" | "suppliers" | "services" | "spares" | "technicians">("products");
  const [searchQuery, setSearchQuery] = useState("");

  function handleHeroSearch(e: FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (searchMode === "suppliers") {
      navigate(q ? `/suppliers?q=${encodeURIComponent(q)}` : "/suppliers");
    } else if (searchMode === "services") {
      navigate(q ? `/services?q=${encodeURIComponent(q)}` : "/services");
    } else if (searchMode === "spares") {
      navigate(q ? `/search?q=${encodeURIComponent(q)}&scope=spares` : "/search?scope=spares");
    } else if (searchMode === "technicians") {
      navigate(q ? `/search?q=${encodeURIComponent(q)}&scope=technicians` : "/search?scope=technicians");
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
    <section className="relative bg-[#091426] text-slate-100 overflow-hidden border-b border-white/15">
      {/* Cinematic Complete Commerce Ecosystem Background Video + Balanced Scrim */}
      <MarketplaceHeroVideo overlayIntensity="light" />

      {/* Subtle Tricolour & Navy Rim Highlights (without washing out the 1080p film) */}
      <div
        className="absolute inset-0 bg-gradient-to-b from-[#071126]/60 via-[#0E1E4A]/25 to-[#071126]/75 pointer-events-none z-10"
        aria-hidden="true"
      />
      <div className="decor-blob w-96 h-96 bg-brand-yellow/15 -top-24 right-[10%] z-10" aria-hidden="true" />

      {/* Top Ecosystem Identification Bar */}
      <div className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-6 sm:pt-7 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2.5 bg-white/12 backdrop-blur-md border border-white/25 px-3.5 py-1.5 rounded-full text-xs shadow-sm">
          <BharathMartLogo variant="icon" height={20} />
          <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-white">
            BharathMart{" "}
            <span className="text-[#FFC93C]">• India Manufactures. Bharat Connects.</span>
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2 bg-white/12 backdrop-blur-md border border-white/25 px-3.5 py-1.5 rounded-full text-xs text-white">
          <ShieldCheck size={14} className="text-emerald-300" />
          <span className="text-[11px] font-semibold">
            Unified B2C Shopping · B2B Sourcing · Field Services
          </span>
        </div>
      </div>

      {/* Main Centered Classic + Executive Hero Content */}
      <div className="relative z-20 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20 text-center">
        <div className="max-w-4xl mx-auto">
          <div className="inline-flex items-center gap-2 bg-white/14 backdrop-blur-md border border-white/25 px-4 py-1.5 mb-5 rounded-full shadow-sm">
            <Factory size={13} className="text-[#FFC93C]" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-white">
              One Unified Marketplace for Products, Machinery &amp; Services
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-[3.6rem] font-display font-extrabold text-white leading-[1.08] tracking-tight mb-4 drop-shadow-[0_6px_28px_rgba(0,0,0,0.45)]">
            India Manufactures.{" "}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#FF9933] via-[#FFC93C] to-white">
              BharathMart Connects.
            </span>
          </h1>

          <p className="text-sm sm:text-lg text-slate-100/95 font-normal leading-relaxed max-w-2xl mx-auto mb-8">
            Buy retail supplies directly, send structured B2B RFQs to verified Indian manufacturers, or book certified technicians for installation, calibration &amp; AMC.
          </p>

          {/* Frosted Glass Universal Product, Supplier & Service Search */}
          <form
            onSubmit={handleHeroSearch}
            role="search"
            aria-label="Universal marketplace search"
            className="max-w-3xl mx-auto mb-7 bg-white/90 dark:bg-slate-950/85 backdrop-blur-xl border border-white/60 dark:border-white/20 ring-1 ring-white/40 rounded-2xl p-1.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 shadow-[0_24px_60px_rgba(9,20,38,0.45)]"
          >
            <select
              aria-label="Search marketplace mode"
              value={searchMode}
              onChange={(e) => setSearchMode(e.target.value as "products" | "suppliers" | "services" | "spares" | "technicians")}
              className="bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs font-bold px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-brand-blue shrink-0"
            >
              <option value="products">Products &amp; Bulk</option>
              <option value="spares">Spares &amp; Parts</option>
              <option value="suppliers">Verified Suppliers</option>
              <option value="services">Industrial Services</option>
              <option value="technicians">Technicians</option>
            </select>
            <div className="relative flex-1 flex items-center">
              <Search size={16} className="text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search packaging machinery, wholesale lots, spare parts or services..."
                className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 pl-9 pr-3 py-2.5 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="btn-primary text-xs sm:text-sm py-2.5 px-6 shrink-0"
            >
              Search
            </button>
          </form>

          {/* Distinct Primary CTAs across B2C, B2B & Services */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3.5">
            <Link
              to="/products"
              className="btn-primary px-6 sm:px-7 py-3.5 text-sm"
            >
              <ShoppingBag size={17} />
              <span>Explore Products &amp; Machinery</span>
              <ArrowRight size={16} />
            </Link>

            <Link
              to="/post-requirement"
              className="btn-blue px-6 sm:px-7 py-3.5 text-sm"
            >
              <FileText size={16} />
              <span>Post an RFQ</span>
            </Link>

            <Link
              to="/services"
              className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 bg-white/15 hover:bg-white/25 backdrop-blur-md text-white font-semibold text-sm rounded-xl border border-white/30 transition-all duration-200 hover:-translate-y-0.5"
            >
              <Wrench size={16} className="text-[#FFC93C]" />
              <span>Explore Services</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Commercial Ecosystem Glass Strip */}
      <div className="relative z-20 border-t border-white/20 bg-slate-950/55 backdrop-blur-md py-4 sm:py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-5">
            {commercialPillars.map((pillar) => (
              <div
                key={pillar.label}
                className="flex flex-col p-3.5 rounded-xl bg-white/[0.08] border border-white/15 border-l-2 border-l-[#FF9933]"
              >
                <span className="text-[10px] font-bold tracking-wider text-slate-300 uppercase">
                  {pillar.label}
                </span>
                <span className="text-base sm:text-xl font-bold text-white tracking-tight mt-0.5">
                  {pillar.val}
                </span>
                <span className="text-[11px] font-medium text-emerald-300 flex items-center gap-1 mt-0.5">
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
