import { useState, useEffect, useRef, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Flame,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  ArrowRight,
  Sparkles,
  LayoutGrid,
  SlidersHorizontal,
  Boxes,
  Cpu,
  Factory,
  Wrench,
  Car,
  Laptop,
  Building2,
  ShieldCheck,
  Zap,
  Layers,
  HeartPulse,
  Leaf,
  Droplet,
  Sun,
  Shirt,
  Compass,
} from "lucide-react";
import { api } from "../api/client";
import { Category } from "../types";

// Curated metadata for top 24 marketplace & industrial categories
interface CategoryMeta {
  slug: string;
  name: string;
  badge: string;
  subtitle: string;
  icon: any;
  color: string;
  glow: string;
  imageUrl: string;
  productCount: string;
  highlights: string[];
}

const FALLBACK_CATEGORIES_META: CategoryMeta[] = [
  {
    slug: "machinery",
    name: "Industrial Machinery & Automation",
    badge: "🔥 Trending #1",
    subtitle: "VFFS, Auger Fillers, Ribbon Blenders & Conveyors",
    icon: Factory,
    color: "from-cyan-500 to-blue-600",
    glow: "rgba(6,182,212,0.4)",
    imageUrl: "/media/categories/machinery.jpg",
    productCount: "350+ Machines",
    highlights: ["VFFS Form-Fill-Seal", "Continuous Blenders", "Robotic Palletizers"],
  },
  {
    slug: "packaging",
    name: "Packaging Materials & Machinery",
    badge: "⚡ High Demand",
    subtitle: "Multi-layer pouches, thermoforming & tray sealing",
    icon: Boxes,
    color: "from-emerald-500 to-teal-600",
    glow: "rgba(16,185,129,0.4)",
    imageUrl: "/media/categories/packaging.jpg",
    productCount: "420+ Products",
    highlights: ["Vacuum Pouches", "MAP Tray Sealers", "Shrink Sleeves"],
  },
  {
    slug: "electronics",
    name: "Electronics & Electrical Automation",
    badge: "Top Sourced",
    subtitle: "PLC panels, VFD drives, servo motors & cabling",
    icon: Cpu,
    color: "from-blue-500 to-indigo-600",
    glow: "rgba(59,130,246,0.4)",
    imageUrl: "/media/categories/electronics.jpg",
    productCount: "280+ Units",
    highlights: ["Schneider PLC Units", "Siemens VFDs", "Armoured Cables"],
  },
  {
    slug: "mechanical-parts",
    name: "Mechanical Parts & Engineering Spares",
    badge: "Verified OEM",
    subtitle: "Pneumatic pistons, gearboxes, bearings & belts",
    icon: Wrench,
    color: "from-amber-500 to-orange-600",
    glow: "rgba(245,158,11,0.4)",
    imageUrl: "/media/categories/mechanical-parts.jpg",
    productCount: "510+ Spares",
    highlights: ["Helical Gearboxes", "Pneumatic Cylinders", "Timing Belts"],
  },
  {
    slug: "computers-it",
    name: "Computers, Software & Industrial IT",
    badge: "Smart Factory",
    subtitle: "SCADA systems, IoT gateways & rugged PCs",
    icon: Laptop,
    color: "from-violet-500 to-purple-600",
    glow: "rgba(139,92,246,0.4)",
    imageUrl: "/media/categories/computers-it.jpg",
    productCount: "190+ Systems",
    highlights: ["SCADA Software", "IoT Edge Gateways", "Rugged Terminals"],
  },
  {
    slug: "automobiles",
    name: "Automobiles, Spare Parts & Fleet",
    badge: "Pan-India",
    subtitle: "Commercial vehicle spares, batteries & tooling",
    icon: Car,
    color: "from-rose-500 to-red-600",
    glow: "rgba(244,63,94,0.4)",
    imageUrl: "/media/categories/automobiles.jpg",
    productCount: "310+ Components",
    highlights: ["Commercial Spares", "Heavy-Duty Batteries", "Automotive CNC"],
  },
  {
    slug: "construction",
    name: "Construction & Real Estate Hardware",
    badge: "Heavy Grade",
    subtitle: "Structural steel, scaffolding, mix & valves",
    icon: Building2,
    color: "from-amber-600 to-yellow-600",
    glow: "rgba(217,119,6,0.4)",
    imageUrl: "/media/categories/construction.jpg",
    productCount: "260+ Lots",
    highlights: ["TMT Rebars", "Concrete Mixers", "Industrial Valves"],
  },
  {
    slug: "chemicals",
    name: "Chemicals & Industrial Polymers",
    badge: "Bulk Supply",
    subtitle: "Masterbatches, organic solvents & food-grade waxes",
    icon: Zap,
    color: "from-teal-500 to-emerald-600",
    glow: "rgba(20,184,166,0.4)",
    imageUrl: "/media/categories/chemicals.jpg",
    productCount: "175+ Grades",
    highlights: ["Food-Grade Additives", "Polymer Resins", "Industrial Solvents"],
  },
  {
    slug: "food-products",
    name: "Food Processing & Agro Commodities",
    badge: "Export Grade",
    subtitle: "Grain intake, spices grinding & batch roasters",
    icon: Leaf,
    color: "from-emerald-600 to-green-700",
    glow: "rgba(5,150,105,0.4)",
    imageUrl: "/media/categories/agriculture.jpg",
    productCount: "340+ Lines",
    highlights: ["Spice Pulverizers", "Grain Cleaners", "Oil Extractors"],
  },
  {
    slug: "ayurvedic",
    name: "Ayurvedic & Herbal Health Products",
    badge: "GMP Certified",
    subtitle: "Standardized extracts, herbal oils & processing",
    icon: HeartPulse,
    color: "from-green-500 to-emerald-600",
    glow: "rgba(34,197,94,0.4)",
    imageUrl: "/media/categories/ayurvedic.jpg",
    productCount: "140+ Formulations",
    highlights: ["Herbal Extracts", "Capsule Filling", "Liquid Herbal Bottling"],
  },
  {
    slug: "architecture-interiors",
    name: "Architecture & Factory Interiors",
    badge: "Cleanroom Spec",
    subtitle: "Modular partitions, epoxy flooring & cleanrooms",
    icon: Compass,
    color: "from-sky-500 to-blue-600",
    glow: "rgba(14,165,233,0.4)",
    imageUrl: "/media/categories/architecture-interiors.jpg",
    productCount: "115+ Specs",
    highlights: ["Pharma Cleanrooms", "Epoxy Flooring", "Modular Panels"],
  },
  {
    slug: "textiles",
    name: "Textiles, Yarn & Industrial Fabrics",
    badge: "Direct Mill",
    subtitle: "Geotextiles, cotton rolls & filtration media",
    icon: Shirt,
    color: "from-indigo-500 to-violet-600",
    glow: "rgba(99,102,241,0.4)",
    imageUrl: "/media/categories/textiles.jpg",
    productCount: "220+ Varieties",
    highlights: ["Filter Mesh Fabric", "Duck Canvas", "High-Tenacity Yarn"],
  },
  {
    slug: "water-treatment",
    name: "Water Treatment & Pollution Control",
    badge: "Eco Tech",
    subtitle: "Industrial RO, effluent treatment & dosing pumps",
    icon: Droplet,
    color: "from-blue-600 to-cyan-700",
    glow: "rgba(37,99,235,0.4)",
    imageUrl: "/media/categories/water-treatment.jpg",
    productCount: "160+ Plants",
    highlights: ["Reverse Osmosis Plants", "ETP/STP Plants", "Dosing Pumps"],
  },
  {
    slug: "renewable-energy",
    name: "Renewable Energy & Solar Systems",
    badge: "Zero Carbon",
    subtitle: "Commercial rooftop solar, inverters & storage",
    icon: Sun,
    color: "from-yellow-500 to-amber-600",
    glow: "rgba(234,179,8,0.4)",
    imageUrl: "/media/categories/renewable-energy.jpg",
    productCount: "95+ Packages",
    highlights: ["Industrial Solar PV", "String Inverters", "BESS Batteries"],
  },
  {
    slug: "security",
    name: "Security, CCTV & Plant Surveillance",
    badge: "24/7 Safety",
    subtitle: "AI vision cameras, access gates & fire safety",
    icon: ShieldCheck,
    color: "from-red-500 to-rose-600",
    glow: "rgba(239,68,68,0.4)",
    imageUrl: "/media/categories/security.jpg",
    productCount: "130+ Devices",
    highlights: ["Thermal AI CCTV", "Biometric Turnstiles", "Fire Suppression"],
  },
  {
    slug: "lab-instruments",
    name: "Scientific & Laboratory Testing",
    badge: "NABL Ready",
    subtitle: "Spectrophotometers, moisture meters & test rigs",
    icon: Sparkles,
    color: "from-purple-500 to-pink-600",
    glow: "rgba(168,85,247,0.4)",
    imageUrl: "/media/categories/lab-instruments.jpg",
    productCount: "110+ Precision Tools",
    highlights: ["Moisture Analyzers", "Tensile Testers", "Digital Viscometers"],
  },
];

export default function TrendingCategoriesMirrorCarousel() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeSlide, setActiveSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [viewMode, setViewMode] = useState<"carousel" | "grid">("carousel");

  // Touch gesture tracking for mobile swipe
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  // Fetch real categories from backend on mount
  useEffect(() => {
    api
      .get<Category[]>("/categories")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setCategories(res.data);
        }
      })
      .catch(() => undefined);
  }, []);

  // Map categories combining API data with rich visual metadata
  const displayItems = useMemo(() => {
    return FALLBACK_CATEGORIES_META.map((meta) => {
      const match = categories.find(
        (c) => c.slug === meta.slug || c.name.toLowerCase().includes(meta.name.toLowerCase().split(" ")[0])
      );
      return {
        id: match?.id || meta.slug,
        slug: meta.slug,
        name: match?.name || meta.name,
        badge: meta.badge,
        subtitle: meta.subtitle,
        icon: meta.icon,
        color: meta.color,
        glow: meta.glow,
        imageUrl: match?.imageUrl || meta.imageUrl,
        productCount: meta.productCount,
        highlights: meta.highlights,
      };
    });
  }, [categories]);

  // Autoplay loop: advances every 3.8s when not paused and in carousel mode
  useEffect(() => {
    if (isPaused || viewMode !== "carousel") return;
    const interval = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % displayItems.length);
    }, 3800);
    return () => clearInterval(interval);
  }, [isPaused, viewMode, displayItems.length]);

  const handlePrev = () => {
    setActiveSlide((prev) => (prev === 0 ? displayItems.length - 1 : prev - 1));
  };

  const handleNext = () => {
    setActiveSlide((prev) => (prev + 1) % displayItems.length);
  };

  // Touch handlers for fluid mobile swiping
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
  };

  const handleTouchEnd = () => {
    if (!touchStartX.current || !touchEndX.current) return;
    const distance = touchStartX.current - touchEndX.current;
    if (distance > 45) {
      handleNext();
    } else if (distance < -45) {
      handlePrev();
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  return (
    <section
      className="w-full py-20 lg:py-28 bg-[#040814] border-b border-white/10 relative overflow-hidden select-none"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {/* Dynamic Background Glow Atmospheric Layers */}
      <div className="absolute top-0 left-1/3 w-[500px] h-[500px] bg-cyan-600/10 rounded-full blur-[160px] pointer-events-none" />
      <div className="absolute bottom-0 right-1/4 w-[450px] h-[450px] bg-blue-600/10 rounded-full blur-[150px] pointer-events-none" />

      {/* Cyber Grid Substrate Texture */}
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.15) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.15) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Top Header Row with High-Impact Badges and Carousel Controls */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 sm:mb-16">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-bold uppercase tracking-wider shadow-[0_0_15px_rgba(6,182,212,0.2)]">
              <Flame size={14} className="text-amber-400 animate-pulse" />
              <span>Verified Industrial Sourcing Matrix</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-tight">
              Trending{" "}
              <span className="bg-gradient-to-r from-cyan-400 via-blue-200 to-white bg-clip-text text-transparent">
                Marketplace Categories
              </span>
            </h2>
            <p className="text-slate-300 text-sm sm:text-base max-w-2xl leading-relaxed">
              Explore high-performance packaging lines, industrial processing, robotics, and B2B supplies with direct OEM
              factory pricing and verified engineering guarantees.
            </p>
          </div>

          {/* Action & View Mode Toolbar */}
          <div className="flex items-center gap-3 self-start md:self-auto flex-wrap">
            {/* View Switcher: 3D Mirror Carousel vs Directory Grid */}
            <div className="inline-flex p-1 rounded-xl bg-slate-900/90 border border-white/10 text-xs font-semibold">
              <button
                onClick={() => setViewMode("carousel")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                  viewMode === "carousel"
                    ? "bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/25"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <SlidersHorizontal size={14} />
                <span>3D Mirror Slide</span>
              </button>
              <button
                onClick={() => setViewMode("grid")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                  viewMode === "grid"
                    ? "bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/25"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <LayoutGrid size={14} />
                <span>All 24 Grid</span>
              </button>
            </div>

            {/* Carousel Navigation Buttons (only active in carousel mode) */}
            {viewMode === "carousel" && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsPaused((prev) => !prev)}
                  title={isPaused ? "Resume Autoplay" : "Pause Autoplay"}
                  className="w-10 h-10 rounded-xl bg-slate-900/90 border border-white/15 text-slate-300 hover:text-white hover:border-cyan-400/50 flex items-center justify-center transition active:scale-95 shadow-sm"
                >
                  {isPaused ? <Play size={15} /> : <Pause size={15} />}
                </button>
                <button
                  onClick={handlePrev}
                  title="Previous Category"
                  className="w-10 h-10 rounded-xl bg-slate-900/90 border border-white/15 text-slate-300 hover:text-white hover:border-cyan-400/50 flex items-center justify-center transition active:scale-95 shadow-sm"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  onClick={handleNext}
                  title="Next Category"
                  className="w-10 h-10 rounded-xl bg-slate-900/90 border border-white/15 text-slate-300 hover:text-white hover:border-cyan-400/50 flex items-center justify-center transition active:scale-95 shadow-sm"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* =========================================================================
            VIEW MODE 1: 3D MIRROR-BASED CAROUSEL SLIDES
            ========================================================================= */}
        {viewMode === "carousel" ? (
          <div className="relative pt-4 pb-20 overflow-visible">
            {/* Ambient Reflective Light Beam on the Floor */}
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-3/4 h-24 bg-gradient-to-t from-cyan-500/15 via-transparent to-transparent blur-2xl pointer-events-none" />

            {/* Laser Horizon Reflection Line */}
            <div className="absolute bottom-20 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent pointer-events-none" />

            {/* Responsive Sliding Rail */}
            <div
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="relative overflow-visible"
            >
              {/* Slides Track */}
              <div
                className="flex items-center gap-5 transition-transform duration-700 ease-out"
                style={{
                  transform: `translateX(calc(50% - ${activeSlide * 340 + 170}px))`,
                }}
              >
                {displayItems.map((item, index) => {
                  const isActive = index === activeSlide;
                  const Icon = item.icon;

                  return (
                    <div
                      key={item.id}
                      onClick={() => setActiveSlide(index)}
                      className={`relative w-[300px] sm:w-[340px] shrink-0 transition-all duration-500 cursor-pointer ${
                        isActive
                          ? "scale-105 sm:scale-110 z-30 opacity-100"
                          : "scale-90 sm:scale-95 z-10 opacity-60 hover:opacity-85"
                      }`}
                    >
                      {/* Main Mirror-Reflective Card */}
                      <div
                        className={`relative rounded-3xl overflow-hidden bg-slate-900/90 border transition-all duration-300 h-[400px] sm:h-[430px] flex flex-col justify-between p-6 ${
                          isActive
                            ? "border-cyan-400/70 shadow-[0_15px_45px_rgba(6,182,212,0.35)] ring-1 ring-cyan-400/50"
                            : "border-white/10 hover:border-white/20 shadow-xl"
                        }`}
                        style={{
                          WebkitBoxReflect:
                            "below 10px linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 65%, rgba(255,255,255,0.2) 100%)",
                        }}
                      >
                        {/* Background Category Image with Cyber Dark Gradient Overlay */}
                        <div className="absolute inset-0 z-0 overflow-hidden">
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = "/media/categories/machinery.jpg";
                            }}
                            className="w-full h-full object-cover filter brightness-[0.45] contrast-125 group-hover:scale-110 transition-transform duration-700"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#040814] via-[#040814]/70 to-transparent" />
                          <div className={`absolute top-0 right-0 w-36 h-36 bg-gradient-to-br ${item.color} opacity-20 blur-2xl`} />
                        </div>

                        {/* Top Card Bar: Badge + Icon Orb */}
                        <div className="relative z-10 flex items-start justify-between gap-3">
                          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/80 backdrop-blur-md border border-white/20 text-xs font-bold text-cyan-300 shadow-md">
                            <Sparkles size={12} className="text-yellow-400" />
                            <span>{item.badge}</span>
                          </div>

                          <div
                            className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${item.color} flex items-center justify-center text-white shadow-lg ring-2 ring-white/20`}
                          >
                            <Icon size={22} />
                          </div>
                        </div>

                        {/* Middle Content: Category Title, Subtitle, Highlights */}
                        <div className="relative z-10 space-y-2 mt-auto mb-4">
                          <div className="text-xs font-extrabold text-cyan-400 uppercase tracking-wider flex items-center gap-1">
                            <Layers size={13} />
                            <span>{item.productCount}</span>
                          </div>
                          <h3 className="text-xl sm:text-2xl font-black text-white leading-snug drop-shadow-md">
                            {item.name}
                          </h3>
                          <p className="text-xs sm:text-sm text-slate-300 line-clamp-2 leading-relaxed">
                            {item.subtitle}
                          </p>

                          {/* Key Machinery / Spec Tags */}
                          <div className="flex flex-wrap gap-1.5 pt-2">
                            {item.highlights.slice(0, 2).map((tag, tIdx) => (
                              <span
                                key={tIdx}
                                className="px-2.5 py-1 rounded-lg bg-white/10 backdrop-blur-md border border-white/10 text-[11px] font-medium text-slate-200"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Bottom CTA Row */}
                        <div className="relative z-10 pt-3 border-t border-white/10 flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-400">Direct Sourcing</span>
                          <Link
                            to={`/category/${item.slug}`}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-white px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 shadow-md shadow-cyan-500/30 transition-all active:scale-95"
                          >
                            <span>Explore</span>
                            <ArrowRight size={13} />
                          </Link>
                        </div>
                      </div>

                      {/* Explicit Cross-Browser Inverted Mirror Floor Deck (for Browsers without WebkitBoxReflect) */}
                      <div
                        className="hidden md:block absolute -bottom-[96px] left-2 right-2 h-[85px] overflow-hidden pointer-events-none opacity-20 select-none [transform:scaleY(-1)] rounded-b-3xl"
                        style={{
                          maskImage: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0) 80%)",
                          WebkitMaskImage: "linear-gradient(to top, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0) 80%)",
                          filter: "blur(1px)",
                        }}
                      >
                        <div className="w-full h-full bg-slate-900 border border-white/10 p-4">
                          <img
                            src={item.imageUrl}
                            alt=""
                            className="w-full h-full object-cover filter brightness-[0.4] blur-[0.5px]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Slide Pagination Indicator Dots & Counter */}
            <div className="mt-14 flex flex-col sm:flex-row items-center justify-center gap-4">
              <div className="flex items-center gap-1.5 overflow-x-auto max-w-full px-2 py-1">
                {displayItems.map((_, dotIdx) => (
                  <button
                    key={dotIdx}
                    onClick={() => setActiveSlide(dotIdx)}
                    className={`h-2 rounded-full transition-all duration-300 ${
                      dotIdx === activeSlide
                        ? "w-8 bg-gradient-to-r from-cyan-400 to-blue-500 shadow-[0_0_10px_rgba(6,182,212,0.8)]"
                        : "w-2 bg-slate-700 hover:bg-slate-500"
                    }`}
                    aria-label={`Slide ${dotIdx + 1}`}
                  />
                ))}
              </div>

              <div className="text-xs font-semibold text-slate-400 bg-slate-900/80 px-3 py-1 rounded-full border border-white/10">
                <span className="text-cyan-400 font-bold">{activeSlide + 1}</span> / {displayItems.length} Categories
              </div>
            </div>
          </div>
        ) : (
          /* =========================================================================
             VIEW MODE 2: FULL 24-CATEGORY DIRECTORY GRID (HIGH-CONTRAST CYBER GLASS)
             ========================================================================= */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 sm:gap-5">
            {displayItems.map((item, idx) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.id}
                  to={`/category/${item.slug}`}
                  className="group relative rounded-2xl overflow-hidden bg-slate-900/90 border border-white/10 hover:border-cyan-400/60 p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_10px_30px_rgba(6,182,212,0.2)] flex flex-col justify-between"
                >
                  <div className="relative z-10 flex items-center justify-between mb-3">
                    <div
                      className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.color} flex items-center justify-center text-white shadow-md`}
                    >
                      <Icon size={18} />
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-cyan-300 border border-white/10">
                      {item.productCount.split(" ")[0]}
                    </span>
                  </div>

                  <div className="relative z-10 space-y-1">
                    <h4 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-2">
                      {item.name}
                    </h4>
                    <p className="text-[11px] text-slate-400 line-clamp-1">
                      {item.highlights[0] || item.subtitle}
                    </p>
                  </div>

                  <div className="relative z-10 mt-3 pt-2 border-t border-white/10 flex items-center justify-between text-[11px] font-semibold text-cyan-400">
                    <span>Explore</span>
                    <ArrowRight size={12} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Bottom Gateway to Full Machinery and RFQ Desk */}
        <div className="mt-14 p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-slate-950 via-[#071328] to-slate-950 border border-white/15 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-2xl">
          <div className="space-y-1 text-center sm:text-left">
            <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider flex items-center justify-center sm:justify-start gap-1.5">
              <Sparkles size={14} className="text-yellow-400" />
              <span>Looking for Custom Packaging or Automation Lines?</span>
            </div>
            <p className="text-sm sm:text-base font-medium text-slate-200">
              Submit your required capacity, speed, or packaging dimensions to receive complete line blueprints within 24 hours.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0 w-full sm:w-auto">
            <Link
              to="/products"
              className="flex-1 sm:flex-initial text-center px-6 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-semibold text-xs sm:text-sm transition"
            >
              Browse Catalog
            </Link>
            <Link
              to="/post-requirement"
              className="flex-1 sm:flex-initial text-center px-6 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-xs sm:text-sm shadow-lg shadow-cyan-500/25 transition active:scale-95 flex items-center justify-center gap-2"
            >
              <span>Instant RFQ</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
