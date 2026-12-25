import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Search, SlidersHorizontal, RotateCcw, Zap, Shield, Cpu, Sparkles, GitCompare } from "lucide-react";
import { Category, Product } from "../types";
import ProductCard from "../components/ProductCard";
import Breadcrumb from "../components/Breadcrumb";
import MachineWizard from "../components/MachineWizard";
import { useSelectedCity } from "../components/LocationSelector";
import { computeBestsellerThresholds } from "../utils/productBadges";
import { MACHINERY_CATEGORIES, MachineryProduct } from "../data/technopacCompany";
import { useSeo } from "../utils/useSeo";
import { CommerceBackground } from "../components/backgrounds/MarketplaceBackgrounds";
import { CardGridSkeleton } from "../components/ui";
import { buildSwrKey, coalescedGet, readSwr, writeSwr } from "../utils/swrCache";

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
  const [searchParams, setSearchParams] = useSearchParams();
  const modeParam = searchParams.get("mode");
  const [accountMode, setAccountMode] = useState<"" | "B2C" | "B2B">(
    modeParam === "B2C" || modeParam === "B2B" ? modeParam : "",
  );
  const [showWizard, setShowWizard] = useState(modeParam === "wizard");
  const [loadingProducts, setLoadingProducts] = useState(true);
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
    const localMatch = MACHINERY_CATEGORIES.find((c) => c.slug === slug);
    if (localMatch) {
      setCategory({
        id: localMatch.id,
        name: localMatch.name,
        slug: localMatch.slug,
        imageUrl: localMatch.imageUrl,
      });
    }
    const cachedCat = readSwr<Category>(`/categories/${slug}`);
    if (cachedCat) setCategory(cachedCat);
    coalescedGet<Category>(`/categories/${slug}`, undefined, { timeoutMs: 4500 })
      .then((cat) => setCategory(cat))
      .catch(() => undefined);
  }, [slug]);

  useEffect(() => {
    const nextMode = searchParams.get("mode");
    if (nextMode === "B2C" || nextMode === "B2B") setAccountMode(nextMode);
    else if (!nextMode) setAccountMode("");
    setShowWizard(nextMode === "wizard");
  }, [searchParams]);

  useEffect(() => {
    setPage(1);
  }, [slug, sort, accountMode, selectedCity, minPrice, maxPrice, minMoq, maxMoq, minRating, brandFilter, inStockOnly]);

  useEffect(() => {
    let cancelled = false;
    const isTest = import.meta.env.MODE === "test";
    const params: Record<string, string> = {
      paginated: "1",
      page: String(page),
      limit: "24",
    };
    if (slug && slug !== "all") params.category = slug;
    if (accountMode) params.mode = accountMode;
    if (sort) params.sort = sort;
    if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
    if (minPrice) params.minPrice = minPrice;
    if (maxPrice) params.maxPrice = maxPrice;
    if (minMoq) params.minMoq = minMoq;
    if (maxMoq) params.maxMoq = maxMoq;
    if (minRating) params.minRating = minRating;
    if (brandFilter.trim()) params.brand = brandFilter.trim();
    if (inStockOnly) params.inStock = "1";

    const swrKey = buildSwrKey("/products", params);
    const cached = readSwr<{ items?: Product[]; totalPages?: number; total?: number } | Product[]>(swrKey);
    let settled = false;

    async function loadFallback(forceOnlyIfStillEmpty = false) {
      try {
        const { TECHNOPAC_PRODUCTS } = await import("../data/technopacData");
        if (cancelled || (forceOnlyIfStillEmpty && settled)) return;
        const filtered = TECHNOPAC_PRODUCTS.filter(
          (m) => !slug || slug === "all" || slug === "machinery" || slug === "packaging" || m.categorySlug === slug,
        );
        const pageSize = 24;
        const tp = Math.max(1, Math.ceil(filtered.length / pageSize));
        const safePage = Math.min(page, tp);
        const slice = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
        setTotalPages(tp);
        setTotalItems(filtered.length);
        setProducts(slice.map(mapMachineryToProduct));
        setLoadingProducts(false);
      } catch {
        if (!cancelled) setLoadingProducts(false);
      }
    }

    if (cached) {
      const cList = Array.isArray(cached) ? cached : cached.items || [];
      if (cList.length > 0) {
        setProducts(cList);
        setTotalPages(Array.isArray(cached) ? 1 : cached.totalPages || 1);
        setTotalItems(Array.isArray(cached) ? cList.length : cached.total || cList.length);
        setLoadingProducts(false);
        settled = true;
      }
    } else {
      setLoadingProducts(true);
    }

    // Never freeze the screen on grey skeletons if the upstream API is sleeping/slow on initial cold visit
    const fallbackTimer =
      !isTest && !cached && !minPrice && !maxPrice && !minMoq && !maxMoq && !minRating && !brandFilter.trim() && !inStockOnly
        ? window.setTimeout(() => {
            if (!settled) loadFallback(true);
          }, 700)
        : undefined;

    coalescedGet<{ items?: Product[]; totalPages?: number; total?: number } | Product[]>("/products", params, {
      timeoutMs: 4500,
    })
      .then(async (data) => {
        if (cancelled) return;
        settled = true;
        if (fallbackTimer) window.clearTimeout(fallbackTimer);
        const list: Product[] = Array.isArray(data) ? data : data?.items || [];
        const tp = Array.isArray(data) ? 1 : data?.totalPages || 1;
        const tot = Array.isArray(data) ? list.length : data?.total || list.length;
        setTotalPages(tp);
        setTotalItems(tot);
        if (list.length > 0 || page > 1 || !!accountMode || !!minPrice || !!maxPrice || !!minMoq || !!maxMoq || !!minRating || !!brandFilter.trim() || inStockOnly) {
          const needsEnrich = list.some((p) => !p.specs || Object.keys(p.specs).length === 0);
          let enriched = list;
          if (needsEnrich) {
            const { TECHNOPAC_PRODUCTS } = await import("../data/technopacData").catch(() => ({ TECHNOPAC_PRODUCTS: [] as MachineryProduct[] }));
            enriched = list.map((p: Product) => {
              if (!p.specs || Object.keys(p.specs).length === 0) {
                const rawMatch = TECHNOPAC_PRODUCTS.find((m) => m.id === p.id);
                if (rawMatch) return mapMachineryToProduct(rawMatch);
              }
              return p;
            });
          }
          if (!cancelled) {
            setProducts(enriched);
            writeSwr(swrKey, Array.isArray(data) ? enriched : { ...data, items: enriched });
          }
        } else {
          await loadFallback(false);
        }
      })
      .catch(() => {
        settled = true;
        if (fallbackTimer) window.clearTimeout(fallbackTimer);
        if (!cancelled && products.length === 0) loadFallback(false);
      })
      .finally(() => {
        if (!cancelled) setLoadingProducts(false);
      });

    return () => {
      cancelled = true;
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
    };
  }, [slug, sort, accountMode, selectedCity, minPrice, maxPrice, minMoq, maxMoq, minRating, brandFilter, inStockOnly, page]);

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

  const hasActiveFilters =
    searchTerm !== "" ||
    speedTier !== "all" ||
    materialFilter !== "all" ||
    controlFilter !== "all" ||
    activeSubcat !== "all" ||
    accountMode !== "" ||
    minPrice !== "" ||
    maxPrice !== "" ||
    minMoq !== "" ||
    maxMoq !== "" ||
    minRating !== "" ||
    brandFilter !== "" ||
    inStockOnly ||
    sort !== "";

  const resetFilters = () => {
    setSearchTerm("");
    setSpeedTier("all");
    setMaterialFilter("all");
    setControlFilter("all");
    setActiveSubcat("all");
    setAccountMode("");
    setMinPrice("");
    setMaxPrice("");
    setMinMoq("");
    setMaxMoq("");
    setMinRating("");
    setBrandFilter("");
    setInStockOnly(false);
    setSort("");
    setSearchParams({});
  };

  const breadcrumbItems = [
    { label: "Machinery Portfolio", href: "/category/all" },
    { label: category?.name || "Catalog" },
  ];

  return (
    <CommerceBackground className="overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 py-6">
        <Breadcrumb items={breadcrumbItems} />

        {/* Top Header & Wizard Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mt-2 mb-6 pb-6 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[11px] font-mono uppercase tracking-wider text-brand-blue dark:text-blue-400 bg-blue-50 dark:bg-blue-500/10 px-2.5 py-0.5 rounded-full border border-blue-200 dark:border-blue-500/20 font-semibold">
                Verified Marketplace Catalog
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">• B2C Retail &amp; B2B Industrial Supply</span>
            </div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-slate-900 dark:text-white">
              {category?.name || "Machinery & Product Catalog"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              Showing {filteredProducts.length} of {totalItems || products.length} verified listings ready for ordering or bulk RFQ.
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-semibold">
              {[
                { key: "", label: "All" },
                { key: "B2C", label: "Retail (B2C)" },
                { key: "B2B", label: "Bulk (B2B)" },
              ].map((m) => (
                <button
                  key={m.key || "ALL"}
                  type="button"
                  onClick={() => {
                    setAccountMode(m.key as "" | "B2C" | "B2B");
                    if (m.key) setSearchParams({ mode: m.key }, { replace: true });
                    else setSearchParams({}, { replace: true });
                  }}
                  className={`px-2.5 py-1 rounded-md transition ${
                    accountMode === m.key
                      ? "bg-[#0F172A] text-white"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <Link
              to="/compare"
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800 dark:border-slate-700 dark:text-white transition flex items-center gap-1.5 shadow-sm"
            >
              <GitCompare size={14} className="text-brand-blue dark:text-blue-400" />
              <span>Compare Matrix</span>
            </Link>
            <button
              onClick={() => setShowWizard((w) => !w)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-sm ${
                showWizard
                  ? "bg-[#0F172A] text-white"
                  : "bg-[#F97316] hover:bg-[#EA580C] text-white"
              }`}
            >
              <Sparkles size={14} className="text-white" />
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
        <div className="card p-4 mb-6">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3 justify-between">
            {/* Live Search Input */}
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by model, speed, pack size, substrate (e.g. 'Auger', 'VFFS', '120 PPM', 'Pouch', 'Servo')..."
                className="input-glass w-full !pl-10 pr-4 py-2.5 text-xs"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Sort Selector */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-slate-500 dark:text-slate-400">Sort:</span>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="input-glass px-3 py-2 text-xs"
              >
                <option value="">Relevance &amp; Popularity</option>
                <option value="newest">Newest Engineering Models</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>
          </div>

          {/* Quick Subcategory Pills */}
          <div className="flex items-center gap-2 mt-3 overflow-x-auto pb-1 text-xs">
            <span className="text-slate-500 dark:text-slate-400 text-[11px] uppercase font-semibold shrink-0">Quick Filter:</span>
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
                className={`px-3 py-1.5 rounded-lg shrink-0 transition font-medium ${
                  activeSubcat === pill.id
                    ? "bg-[#0F172A] text-white dark:bg-brand-blue shadow-sm"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:border-white/5"
                }`}
              >
                {pill.name}
              </button>
            ))}
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* Left Facets Sidebar */}
          <aside className="card p-5 space-y-6 lg:sticky lg:top-24">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-brand-blue dark:text-blue-400" />
                <span>Technical Facets</span>
              </h3>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-brand-blue dark:text-blue-400 hover:underline flex items-center gap-1 font-medium"
                >
                  <RotateCcw size={12} /> Reset
                </button>
              )}
            </div>

            {/* Operating Speed Range */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-blue-300 flex items-center gap-1.5 mb-2.5">
                <Zap size={14} className="text-[#F97316]" />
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
                      speedTier === tier.id ? "bg-blue-50 text-brand-blue border border-blue-200 font-semibold dark:bg-blue-600/30 dark:text-white dark:border-blue-500/40" : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="speedTier"
                        checked={speedTier === tier.id}
                        onChange={() => setSpeedTier(tier.id)}
                        className="accent-brand-blue"
                      />
                      <span>{tier.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">({tier.count})</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Material of Construction (MOC) */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-blue-300 flex items-center gap-1.5 mb-2.5">
                <Shield size={14} className="text-emerald-600 dark:text-emerald-400" />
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
                      materialFilter === mat.id ? "bg-blue-50 text-brand-blue border border-blue-200 font-semibold dark:bg-blue-600/30 dark:text-white dark:border-blue-500/40" : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="materialFilter"
                        checked={materialFilter === mat.id}
                        onChange={() => setMaterialFilter(mat.id)}
                        className="accent-brand-blue"
                      />
                      <span>{mat.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">({mat.count})</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Automation Control Platform */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-blue-300 flex items-center gap-1.5 mb-2.5">
                <Cpu size={14} className="text-brand-blue dark:text-indigo-400" />
                <span>Control &amp; PLC Architecture</span>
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
                      controlFilter === ctrl.id ? "bg-blue-50 text-brand-blue border border-blue-200 font-semibold dark:bg-blue-600/30 dark:text-white dark:border-blue-500/40" : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="controlFilter"
                        checked={controlFilter === ctrl.id}
                        onChange={() => setControlFilter(ctrl.id)}
                        className="accent-brand-blue"
                      />
                      <span>{ctrl.label}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">({ctrl.count})</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Commercial Filters (Price, MOQ, Brand, Rating, Stock) */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-blue-300">Commercial Filters</p>
              <div className="flex gap-2">
                <input
                  value={minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  placeholder="Min ₹"
                  type="number"
                  className="input-glass w-1/2 py-1.5 text-xs"
                />
                <input
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Max ₹"
                  type="number"
                  className="input-glass w-1/2 py-1.5 text-xs"
                />
              </div>
              <div className="flex gap-2">
                <input
                  value={minMoq}
                  onChange={(e) => setMinMoq(e.target.value)}
                  placeholder="Min MOQ"
                  type="number"
                  className="input-glass w-1/2 py-1.5 text-xs"
                />
                <input
                  value={maxMoq}
                  onChange={(e) => setMaxMoq(e.target.value)}
                  placeholder="Max MOQ"
                  type="number"
                  className="input-glass w-1/2 py-1.5 text-xs"
                />
              </div>
              <input
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                placeholder="Filter by brand..."
                className="input-glass w-full py-1.5 text-xs"
              />
              <select
                value={minRating}
                onChange={(e) => setMinRating(e.target.value)}
                className="input-glass w-full py-1.5 text-xs"
              >
                <option value="">Any Seller Rating</option>
                <option value="4">4★ &amp; above</option>
                <option value="3">3★ &amp; above</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
                In Stock / Ready Dispatch
              </label>
            </div>

            {/* Marketplace Assurance */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-white/5 p-3 rounded-xl">
              <p className="text-[11px] font-bold text-slate-900 dark:text-white mb-1">BharathMart Marketplace Guarantee</p>
              <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-relaxed">
                Verified suppliers, GST-compliant invoicing, and protected B2B/B2C checkout.
              </p>
            </div>
          </aside>

          {/* Right Machine Grid */}
          <div className="lg:col-span-3">
            {loadingProducts ? (
              <CardGridSkeleton count={6} colsClass="grid-cols-1 sm:grid-cols-2 md:grid-cols-3" />
            ) : filteredProducts.length > 0 ? (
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
                  <div className="flex items-center justify-between mt-8 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                    <span>
                      Page {page} of {totalPages} ({totalItems} items)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 dark:bg-white/10 dark:border-white/10 disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={page >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 dark:bg-white/10 dark:border-white/10 disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="card p-12 text-center max-w-lg mx-auto">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-brand-blue dark:bg-blue-500/10 dark:text-blue-400 flex items-center justify-center mx-auto mb-3">
                  <Search size={20} />
                </div>
                <h4 className="text-base font-bold text-slate-900 dark:text-white">No Products Found</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
                  No catalog items matched your current combination of filters or search keywords.
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-4 py-2 rounded-xl bg-brand-blue hover:bg-blue-700 text-white text-xs font-semibold transition"
                >
                  Clear All Technical Filters
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </CommerceBackground>
  );
}
