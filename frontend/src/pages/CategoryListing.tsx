import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Search, SlidersHorizontal, RotateCcw, Zap, Shield, Cpu, Sparkles, GitCompare } from "lucide-react";
import { api } from "../api/client";
import { Category, Product } from "../types";
import ProductCard from "../components/ProductCard";
import Breadcrumb from "../components/Breadcrumb";
import MachineWizard from "../components/MachineWizard";
import { useSelectedCity } from "../components/LocationSelector";
import { computeBestsellerThresholds } from "../utils/productBadges";
import { MACHINERY_CATEGORIES, TECHNOPAC_PRODUCTS, MachineryProduct } from "../data/technopacData";
import { useSeo } from "../utils/useSeo";

// Helper to convert Technopac machinery record into full typed Product with rich specs
function mapMachineryToProduct(m: MachineryProduct): Product {
  return {
    id: m.id,
    name: m.name,
    slug: m.id,
    description: `${m.tagline ? m.tagline + " — " : ""}${m.description}`,
    price: 450000,
    priceMin: 350000,
    priceMax: 1200000,
    currency: "INR",
    images: m.images && m.images.length > 0 ? m.images : [m.imageUrl || "/content/product-image.jpeg"],
    stock: 5,
    unit: "Set",
    moq: 1,
    brand: "Technopac Automation",
    specs: {
      "Operating Speed": m.speed || "40 - 80 PPM",
      "Capacity Range": m.capacity || "10g - 1000g",
      "Material Grade": m.materialGrade || "SS304 Food Grade Contact Parts",
      "Power Requirement": m.powerRequirement || "3.5 kW, 415V 3-Phase",
      "Control System": m.controlSystem || "Siemens S7 PLC with Touch HMI",
      "Dimensions": m.dimensions || "1400 x 1200 x 2100 mm",
      "Quality Compliance": "ISO 9001:2015 & CE Certified",
      "Testing Status": "72h Pre-Dispatch FAT Witnessed",
    },
    seller: {
      id: "technopac-seller",
      companyName: "Technopac Automation Coimbatore",
      rating: 4.9,
      city: "Coimbatore",
      state: "Tamil Nadu",
      membershipTier: "PLATINUM" as const,
      trustBadgeTier: "TRUSTSEAL" as const,
      yearsInBusiness: 25,
      accountType: "B2B",
    },
    category: {
      id: m.categorySlug,
      name: m.categoryName,
      slug: m.categorySlug,
    },
  } as unknown as Product;
}

// Parse maximum speed number from string like "40 - 80 PPM" or "Up to 120 PPM"
function parseSpeedNumber(speedStr?: string): number {
  if (!speedStr) return 50;
  const match = speedStr.match(/(\d+)/g);
  if (!match) return 50;
  const nums = match.map(Number);
  return nums[nums.length - 1];
}

export default function CategoryListing() {
  const { slug } = useParams();
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const [showWizard, setShowWizard] = useState(searchParams.get("mode") === "wizard");
  const [category, setCategory] = useState<Category | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  
  // Industrial Facets
  const [searchTerm, setSearchTerm] = useState("");
  const [speedTier, setSpeedTier] = useState<string>("all");
  const [materialFilter, setMaterialFilter] = useState<string>("all");
  const [controlFilter, setControlFilter] = useState<string>("all");
  const [activeSubcat, setActiveSubcat] = useState<string>("all");
  const [sort, setSort] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minMoq, setMinMoq] = useState("");
  const [maxMoq, setMaxMoq] = useState("");
  const [minRating, setMinRating] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const selectedCity = useSelectedCity();
  const bestsellerThresholds = useMemo(() => computeBestsellerThresholds(products), [products]);

  useSeo({
    title: category ? `${category.name} — BharathMart` : "Catalog | BharathMart",
    description: `Browse verified B2B & B2C suppliers for ${category?.name || "industrial & retail products"} on BharathMart.`,
  });

  useEffect(() => {
    if (!slug || slug === "all" || slug === "machinery") {
      setCategory({
        id: "all-machinery",
        name: "Complete Industrial Machinery Catalog",
        slug: "all",
        imageUrl: "/content/product-image.jpeg",
      });
      return;
    }
    api
      .get(`/categories/${slug}`)
      .then((res) => setCategory(res.data))
      .catch(() => {
        const match = MACHINERY_CATEGORIES.find((c) => c.slug === slug);
        if (match) {
          setCategory({
            id: match.id,
            name: match.name,
            slug: match.slug,
            imageUrl: match.imageUrl,
          });
        }
      });
  }, [slug]);

  useEffect(() => {
    setPage(1);
  }, [slug, sort, selectedCity, minPrice, maxPrice, minMoq, maxMoq, minRating, brandFilter, inStockOnly]);

  useEffect(() => {
    const params: Record<string, string> = {
      paginated: "1",
      page: String(page),
      limit: "24",
    };
    if (slug && slug !== "all") params.category = slug;
    if (sort) params.sort = sort;
    if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
    if (minPrice) params.minPrice = minPrice;
    if (maxPrice) params.maxPrice = maxPrice;
    if (minMoq) params.minMoq = minMoq;
    if (maxMoq) params.maxMoq = maxMoq;
    if (minRating) params.minRating = minRating;
    if (brandFilter.trim()) params.brand = brandFilter.trim();
    if (inStockOnly) params.inStock = "1";

    api
      .get("/products", { params })
      .then((res) => {
        const list: Product[] = Array.isArray(res.data) ? res.data : res.data?.items || [];
        const tp = Array.isArray(res.data) ? 1 : res.data?.totalPages || 1;
        const tot = Array.isArray(res.data) ? list.length : res.data?.total || list.length;
        setTotalPages(tp);
        setTotalItems(tot);
        if (list.length > 0 || page > 1) {
          const enriched = list.map((p: Product) => {
            const rawMatch = TECHNOPAC_PRODUCTS.find((m) => m.id === p.id);
            if (rawMatch && (!p.specs || Object.keys(p.specs).length === 0)) {
              return mapMachineryToProduct(rawMatch);
            }
            return p;
          });
          setProducts(enriched);
        } else {
          loadFallback();
        }
      })
      .catch(() => {
        loadFallback();
      });

    function loadFallback() {
      const filtered = TECHNOPAC_PRODUCTS.filter(
        (m) => !slug || slug === "all" || slug === "machinery" || slug === "packaging" || m.categorySlug === slug
      );
      setTotalPages(1);
      setTotalItems(filtered.length);
      setProducts(filtered.map(mapMachineryToProduct));
    }
  }, [slug, sort, selectedCity, minPrice, maxPrice, minMoq, maxMoq, minRating, brandFilter, inStockOnly, page]);

  // Facet filtering logic
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      // 1. Text Search
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const inName = p.name.toLowerCase().includes(term);
        const inDesc = p.description?.toLowerCase().includes(term);
        const inSpecs = p.specs ? Object.values(p.specs).some((v) => String(v).toLowerCase().includes(term)) : false;
        if (!inName && !inDesc && !inSpecs) return false;
      }

      // 2. Speed Tier
      if (speedTier !== "all") {
        const speedStr = p.specs?.["Operating Speed"];
        const speedVal = parseSpeedNumber(speedStr);
        if (speedTier === "sub40" && speedVal > 40) return false;
        if (speedTier === "40to80" && (speedVal <= 40 || speedVal > 80)) return false;
        if (speedTier === "80to120" && (speedVal <= 80 || speedVal > 120)) return false;
        if (speedTier === "over120" && speedVal <= 120) return false;
      }

      // 3. Material Grade
      if (materialFilter !== "all") {
        const mat = (p.specs?.["Material Grade"] || "").toLowerCase();
        if (materialFilter === "ss316" && !mat.includes("316")) return false;
        if (materialFilter === "ss304" && !mat.includes("304")) return false;
        if (materialFilter === "mildsteel" && !mat.includes("mild") && !mat.includes("ms")) return false;
      }

      // 4. Control Automation System
      if (controlFilter !== "all") {
        const ctrl = (p.specs?.["Control System"] || "").toLowerCase();
        if (controlFilter === "siemens" && !ctrl.includes("siemens")) return false;
        if (controlFilter === "schneider" && !ctrl.includes("schneider")) return false;
        if (controlFilter === "delta" && !ctrl.includes("delta")) return false;
      }

      // 5. Subcategory quick filter
      if (activeSubcat !== "all") {
        const cat = (p.category?.name || p.category?.slug || "").toLowerCase();
        if (!cat.includes(activeSubcat.toLowerCase())) return false;
      }

      return true;
    });
  }, [products, searchTerm, speedTier, materialFilter, controlFilter, activeSubcat]);

  // Facet Counts
  const counts = useMemo(() => {
    return {
      sub40: products.filter((p) => parseSpeedNumber(p.specs?.["Operating Speed"]) <= 40).length,
      speed40to80: products.filter((p) => {
        const s = parseSpeedNumber(p.specs?.["Operating Speed"]);
        return s > 40 && s <= 80;
      }).length,
      speed80to120: products.filter((p) => {
        const s = parseSpeedNumber(p.specs?.["Operating Speed"]);
        return s > 80 && s <= 120;
      }).length,
      over120: products.filter((p) => parseSpeedNumber(p.specs?.["Operating Speed"]) > 120).length,
      ss304: products.filter((p) => (p.specs?.["Material Grade"] || "").toLowerCase().includes("304")).length,
      ss316: products.filter((p) => (p.specs?.["Material Grade"] || "").toLowerCase().includes("316")).length,
      mildsteel: products.filter((p) => {
        const m = (p.specs?.["Material Grade"] || "").toLowerCase();
        return m.includes("mild") || m.includes("ms");
      }).length,
      siemens: products.filter((p) => (p.specs?.["Control System"] || "").toLowerCase().includes("siemens")).length,
      schneider: products.filter((p) => (p.specs?.["Control System"] || "").toLowerCase().includes("schneider")).length,
      delta: products.filter((p) => (p.specs?.["Control System"] || "").toLowerCase().includes("delta")).length,
    };
  }, [products]);

  const hasActiveFilters = searchTerm !== "" || speedTier !== "all" || materialFilter !== "all" || controlFilter !== "all" || activeSubcat !== "all";

  const resetFilters = () => {
    setSearchTerm("");
    setSpeedTier("all");
    setMaterialFilter("all");
    setControlFilter("all");
    setActiveSubcat("all");
  };

  const breadcrumbItems = [
    { label: "Machinery Portfolio", href: "/category/all" },
    { label: category?.name || "Catalog" },
  ];

  return (
    <div className="relative overflow-hidden min-h-screen bg-slate-950 text-white">
      {/* Background industrial pattern */}
      <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:24px_24px] opacity-40 pointer-events-none" />
      <div className="absolute top-0 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 py-6 relative z-10">
        <Breadcrumb items={breadcrumbItems} />

        {/* Top Header & Wizard Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mt-2 mb-6 pb-6 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-mono uppercase tracking-wider text-blue-400 bg-blue-500/10 px-2.5 py-0.5 rounded-full border border-blue-500/20">
                Coimbatore Factory Direct
              </span>
              <span className="text-xs text-slate-400">• ISO 9001:2015 & CE Certified</span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-white">
              {category?.name || "Machinery Catalog"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Showing {filteredProducts.length} of {products.length} automated machines engineered for 24/7 industrial duty.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/compare"
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 border border-white/15 text-white transition flex items-center gap-1.5"
            >
              <GitCompare size={14} className="text-blue-400" />
              <span>Compare Matrix</span>
            </Link>
            <button
              onClick={() => setShowWizard((w) => !w)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-lg ${
                showWizard
                  ? "bg-white text-slate-900 ring-2 ring-blue-500"
                  : "bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:brightness-110"
              }`}
            >
              <Sparkles size={14} className={showWizard ? "text-blue-600" : "text-yellow-300"} />
              <span>{showWizard ? "Hide Machine Wizard" : "Launch 8-Step Machine Wizard"}</span>
            </button>
          </div>
        </div>

        {/* Machine Wizard Banner */}
        {showWizard && (
          <div className="mb-8">
            <MachineWizard />
          </div>
        )}

        {/* In-Page Instant Search & Category Quick Pills */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-4 mb-6 backdrop-blur-md">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 justify-between">
            {/* Live Search Input */}
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by model, speed, pack size, substrate (e.g. 'Auger', 'VFFS', '120 PPM', 'Pouch', 'Servo')..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900/80 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Sort Selector */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-slate-400">Sort:</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Relevance & Popularity</option>
                <option value="newest">Newest Engineering Models</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          {/* Quick Subcategory Pills */}
          <div className="flex items-center gap-2 mt-3 overflow-x-auto pb-1 text-xs">
            <span className="text-slate-400 text-[11px] uppercase font-semibold shrink-0">Quick Filter:</span>
            {[
              { id: "all", name: "All Machinery" },
              { id: "vffs", name: "VFFS Pouch Fillers" },
              { id: "auger", name: "Auger Powder Fillers" },
              { id: "band", name: "Continuous Band Sealers" },
              { id: "bottle", name: "Bottle & Liquid Lines" },
              { id: "multihead", name: "Multihead Combination" },
              { id: "checkweigher", name: "Checkweighers & QA" },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setActiveSubcat(pill.id)}
                className={`px-3 py-1 rounded-lg shrink-0 transition font-medium ${
                  activeSubcat === pill.id
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-white/5 text-slate-300 hover:bg-white/10 border border-white/5"
                }`}
              >
                {pill.name}
              </button>
            ))}
          </div>
        </div>

        {/* Main 2-Column Industrial Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* Left Industrial Facets Sidebar */}
          <aside className="bg-slate-900/90 border border-white/10 rounded-2xl p-5 space-y-6 lg:sticky lg:top-24 backdrop-blur-md">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="font-bold text-sm text-white flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-blue-400" />
                <span>Technical Facets</span>
              </h3>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  <RotateCcw size={12} /> Reset
                </button>
              )}
            </div>

            {/* Operating Speed Range */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5 mb-2.5">
                <Zap size={14} className="text-yellow-400" />
                <span>Operating Speed (PPM)</span>
              </p>
              <div className="space-y-1.5 text-xs">
                {[
                  { id: "all", label: "All Speed Ratings", count: products.length },
                  { id: "sub40", label: "Up to 40 PPM (Semi-Auto)", count: counts.sub40 },
                  { id: "40to80", label: "40 – 80 PPM (Standard Duty)", count: counts.speed40to80 },
                  { id: "80to120", label: "80 – 120 PPM (High Speed)", count: counts.speed80to120 },
                  { id: "over120", label: "120+ PPM (Continuous Rotary)", count: counts.over120 },
                ].map((tier) => (
                  <label
                    key={tier.id}
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition ${
                      speedTier === tier.id ? "bg-blue-600/30 text-white border border-blue-500/40" : "text-slate-300 hover:bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="speedTier"
                        checked={speedTier === tier.id}
                        onChange={() => setSpeedTier(tier.id)}
                        className="accent-blue-500"
                      />
                      <span>{tier.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">({tier.count})</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Material of Construction (MOC) */}
            <div className="pt-4 border-t border-white/10">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5 mb-2.5">
                <Shield size={14} className="text-emerald-400" />
                <span>Material Grade (MOC)</span>
              </p>
              <div className="space-y-1.5 text-xs">
                {[
                  { id: "all", label: "All Materials", count: products.length },
                  { id: "ss304", label: "SS304 Food Grade Contact", count: counts.ss304 },
                  { id: "ss316", label: "SS316 Sanitary / Pharma Grade", count: counts.ss316 },
                  { id: "mildsteel", label: "Heavy Mild Steel & Clad", count: counts.mildsteel },
                ].map((mat) => (
                  <label
                    key={mat.id}
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition ${
                      materialFilter === mat.id ? "bg-blue-600/30 text-white border border-blue-500/40" : "text-slate-300 hover:bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="materialFilter"
                        checked={materialFilter === mat.id}
                        onChange={() => setMaterialFilter(mat.id)}
                        className="accent-blue-500"
                      />
                      <span>{mat.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">({mat.count})</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Automation Control Platform */}
            <div className="pt-4 border-t border-white/10">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5 mb-2.5">
                <Cpu size={14} className="text-indigo-400" />
                <span>Control & PLC Architecture</span>
              </p>
              <div className="space-y-1.5 text-xs">
                {[
                  { id: "all", label: "All Control Systems", count: products.length },
                  { id: "siemens", label: "Siemens S7 PLC & Touch HMI", count: counts.siemens },
                  { id: "schneider", label: "Schneider Electric Motion", count: counts.schneider },
                  { id: "delta", label: "Delta Electronics Multi-Axis", count: counts.delta },
                ].map((ctrl) => (
                  <label
                    key={ctrl.id}
                    className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition ${
                      controlFilter === ctrl.id ? "bg-blue-600/30 text-white border border-blue-500/40" : "text-slate-300 hover:bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="controlFilter"
                        checked={controlFilter === ctrl.id}
                        onChange={() => setControlFilter(ctrl.id)}
                        className="accent-blue-500"
                      />
                      <span>{ctrl.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">({ctrl.count})</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Commercial Filters (Price, MOQ, Brand, Rating, Stock) */}
            <div className="pt-4 border-t border-white/10 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-300">Commercial Filters</p>
              <div className="flex gap-2">
                <input
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  placeholder="Min ₹"
                  type="number"
                  className="w-1/2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
                />
                <input
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Max ₹"
                  type="number"
                  className="w-1/2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
                />
              </div>
              <div className="flex gap-2">
                <input
                  value={minMoq}
                  onChange={(e) => setMinMoq(e.target.value)}
                  placeholder="Min MOQ"
                  type="number"
                  className="w-1/2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
                />
                <input
                  value={maxMoq}
                  onChange={(e) => setMaxMoq(e.target.value)}
                  placeholder="Max MOQ"
                  type="number"
                  className="w-1/2 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
                />
              </div>
              <input
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                placeholder="Filter by brand..."
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
              />
              <select
                value={minRating}
                onChange={(e) => setMinRating(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white"
              >
                <option value="">Any Seller Rating</option>
                <option value="4">4★ &amp; above</option>
                <option value="3">3★ &amp; above</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
                In Stock / Ready Dispatch
              </label>
            </div>

            {/* Factory Direct Assurance */}
            <div className="pt-4 border-t border-white/10 bg-white/5 p-3 rounded-xl">
              <p className="text-[11px] font-bold text-white mb-1">BharathMart Marketplace Guarantee</p>
              <p className="text-[10px] text-slate-300 leading-relaxed">
                Verified suppliers, GST-compliant invoicing, and protected B2B/B2C checkout.
              </p>
            </div>
          </aside>

          {/* Right Machine Grid */}
          <div className="lg:col-span-3">
            {filteredProducts.length > 0 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                  {filteredProducts.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      bestsellerViewsThreshold={bestsellerThresholds[p.categoryId ?? p.category?.id ?? ""]}
                    />
                  ))}
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center justify-between mt-8 pt-4 border-t border-white/10 text-xs text-slate-300">
                    <span>
                      Page {page} of {totalPages} ({totalItems} items)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white/5 border border-white/10 rounded-2xl p-12 text-center max-w-lg mx-auto">
                <div className="w-12 h-12 rounded-full bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto mb-3">
                  <Search size={20} />
                </div>
                <h4 className="text-base font-bold text-white">No Machinery Found</h4>
                <p className="text-xs text-slate-400 mt-1 mb-4">
                  No automated packaging machines matched your current combination of speed, material grade, or search keywords.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition"
                >
                  Clear All Technical Filters
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
